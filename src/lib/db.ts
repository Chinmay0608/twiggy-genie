import { MongoClient, MongoServerError, type Db } from "mongodb";
import restaurantsData from "@/data/restaurants.json";
import dishesData from "@/data/dishes.json";
import type {
  Cart,
  Dish,
  GroupOrderSession,
  OrderConfirmation,
  OrderRecord,
  PasswordReset,
  Restaurant,
  UserProfile,
} from "./types";

type OrderState = Pick<OrderRecord, "status" | "manual_stage_offset">;

export interface TwiggyStore {
  ensureSeeded(): Promise<void>;
  getAllRestaurants(): Promise<Restaurant[]>;
  getRestaurantById(id: string): Promise<Restaurant | null>;
  findRestaurantsByNameOrId(query: string, city?: string): Promise<Restaurant[]>;
  getDishesByRestaurant(restaurantId: string): Promise<Dish[]>;
  getDishById(dishId: string): Promise<Dish | null>;
  getAllDishes(): Promise<Dish[]>;

  createUser(user: UserProfile): Promise<void>;
  getUserById(id: string): Promise<UserProfile | null>;
  getUserByEmail(email: string): Promise<UserProfile | null>;
  updateUser(id: string, patch: Partial<UserProfile>): Promise<UserProfile | null>;

  setPasswordReset(id: string, reset: PasswordReset, cooldownCutoff: number): Promise<boolean>;
  clearPasswordReset(id: string, tokenHash: string): Promise<void>;
  consumePasswordReset(id: string, tokenHash: string, passwordHash: string, now: number): Promise<boolean>;

  getCart(userId: string): Promise<Cart>;
  saveCart(cart: Cart, expectedUpdatedAt: string): Promise<boolean>;
  clearCart(userId: string, expectedUpdatedAt?: string): Promise<void>;

  createConfirmation(conf: OrderConfirmation): Promise<void>;
  getConfirmation(confirmationId: string): Promise<OrderConfirmation | null>;
  markConfirmationUsed(confirmationId: string): Promise<void>;

  createOrder(order: OrderRecord): Promise<boolean>;
  getOrder(orderId: string): Promise<OrderRecord | null>;
  listOrdersByUser(userId: string): Promise<OrderRecord[]>;
  updateOrder(orderId: string, patch: Partial<OrderRecord>, expected?: OrderState): Promise<OrderRecord | null>;

  createGroupOrder(group: GroupOrderSession): Promise<void>;
  getGroupOrder(code: string): Promise<GroupOrderSession | null>;
  updateGroupOrder(code: string, patch: Partial<GroupOrderSession>, expectedSize: number): Promise<GroupOrderSession | null>;
}

const seedRestaurants = restaurantsData as Restaurant[];
const seedDishes = dishesData as Dish[];

const INITIAL_CART_TIMESTAMP = new Date(0).toISOString();

export function nextCartTimestamp(previous: string): string {
  return new Date(Math.max(Date.now(), Date.parse(previous) + 1)).toISOString();
}

function emptyCart(userId: string, updatedAt = INITIAL_CART_TIMESTAMP): Cart {
  return {
    user_id: userId,
    restaurant_id: null,
    restaurant_name: null,
    items: [],
    subtotal: 0,
    updated_at: updatedAt,
  };
}

class MemoryTwiggyStore implements TwiggyStore {
  private restaurants = [...seedRestaurants];
  private dishes = [...seedDishes];
  private users = new Map<string, UserProfile>();
  private emails = new Map<string, string>();
  private carts = new Map<string, Cart>();
  private confirmations = new Map<string, OrderConfirmation>();
  private orders = new Map<string, OrderRecord>();
  private groups = new Map<string, GroupOrderSession>();

  async ensureSeeded(): Promise<void> {}

  async getAllRestaurants(): Promise<Restaurant[]> {
    return this.restaurants;
  }

  async getRestaurantById(id: string): Promise<Restaurant | null> {
    const upper = id.trim().toUpperCase();
    return this.restaurants.find((r) => r.id.toUpperCase() === upper) ?? null;
  }

  async findRestaurantsByNameOrId(query: string, city?: string): Promise<Restaurant[]> {
    const q = query.trim().toLowerCase();
    return this.restaurants.filter((r) => {
      if (city && r.city.toLowerCase() !== city.trim().toLowerCase()) return false;
      return r.id.toLowerCase() === q || r.name.toLowerCase().includes(q);
    });
  }

  async getDishesByRestaurant(restaurantId: string): Promise<Dish[]> {
    const upper = restaurantId.trim().toUpperCase();
    return this.dishes.filter((d) => d.restaurant_id.toUpperCase() === upper);
  }

  async getDishById(dishId: string): Promise<Dish | null> {
    const upper = dishId.trim().toUpperCase();
    return this.dishes.find((d) => d.id.toUpperCase() === upper) ?? null;
  }

  async getAllDishes(): Promise<Dish[]> {
    return this.dishes;
  }

  async createUser(user: UserProfile): Promise<void> {
    this.users.set(user.id, structuredClone(user));
    this.emails.set(user.email.toLowerCase(), user.id);
  }

  async getUserById(id: string): Promise<UserProfile | null> {
    const u = this.users.get(id);
    return u ? structuredClone(u) : null;
  }

  async getUserByEmail(email: string): Promise<UserProfile | null> {
    const id = this.emails.get(email.toLowerCase());
    return id ? this.getUserById(id) : null;
  }

  async updateUser(id: string, patch: Partial<UserProfile>): Promise<UserProfile | null> {
    const existing = this.users.get(id);
    if (!existing) return null;
    const updated: UserProfile = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.users.set(id, updated);
    return structuredClone(updated);
  }

  async setPasswordReset(id: string, reset: PasswordReset, cooldownCutoff: number): Promise<boolean> {
    const user = this.users.get(id);
    if (!user?.passwordHash || (user.passwordReset && user.passwordReset.requestedAt > cooldownCutoff)) return false;
    user.passwordReset = structuredClone(reset);
    return true;
  }

  async clearPasswordReset(id: string, tokenHash: string): Promise<void> {
    const user = this.users.get(id);
    if (user?.passwordReset?.tokenHash === tokenHash) delete user.passwordReset;
  }

  async consumePasswordReset(id: string, tokenHash: string, passwordHash: string, now: number): Promise<boolean> {
    const user = this.users.get(id);
    if (!user?.passwordReset || user.passwordReset.expiresAt <= now || user.passwordReset.tokenHash !== tokenHash) return false;
    delete user.passwordReset;
    user.passwordHash = passwordHash;
    user.sessionVersion = (user.sessionVersion ?? 0) + 1;
    user.updatedAt = new Date(now).toISOString();
    return true;
  }

  async getCart(userId: string): Promise<Cart> {
    return structuredClone(this.carts.get(userId) ?? emptyCart(userId));
  }

  async saveCart(cart: Cart, expectedUpdatedAt: string): Promise<boolean> {
    const current = this.carts.get(cart.user_id)?.updated_at ?? INITIAL_CART_TIMESTAMP;
    if (current !== expectedUpdatedAt) return false;
    this.carts.set(cart.user_id, structuredClone(cart));
    return true;
  }

  async clearCart(userId: string, expectedUpdatedAt?: string): Promise<void> {
    const current = this.carts.get(userId)?.updated_at ?? INITIAL_CART_TIMESTAMP;
    if (expectedUpdatedAt && current !== expectedUpdatedAt) return;
    this.carts.set(userId, emptyCart(userId, nextCartTimestamp(current)));
  }

  async createConfirmation(conf: OrderConfirmation): Promise<void> {
    this.confirmations.set(conf.confirmation_id, structuredClone(conf));
  }

  async getConfirmation(confirmationId: string): Promise<OrderConfirmation | null> {
    const c = this.confirmations.get(confirmationId);
    return c ? structuredClone(c) : null;
  }

  async markConfirmationUsed(confirmationId: string): Promise<void> {
    const c = this.confirmations.get(confirmationId);
    if (c) {
      c.used = true;
      this.confirmations.set(confirmationId, c);
    }
  }

  async createOrder(order: OrderRecord): Promise<boolean> {
    if (this.orders.has(order.order_id)) return false;
    this.orders.set(order.order_id, structuredClone(order));
    return true;
  }

  async getOrder(orderId: string): Promise<OrderRecord | null> {
    const o = this.orders.get(orderId);
    return o ? structuredClone(o) : null;
  }

  async listOrdersByUser(userId: string): Promise<OrderRecord[]> {
    return [...this.orders.values()]
      .filter((o) => o.user_id === userId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((o) => structuredClone(o));
  }

  async updateOrder(orderId: string, patch: Partial<OrderRecord>, expected?: OrderState): Promise<OrderRecord | null> {
    const existing = this.orders.get(orderId);
    if (!existing || (expected && (
      existing.status !== expected.status || existing.manual_stage_offset !== expected.manual_stage_offset
    ))) return null;
    const updated: OrderRecord = {
      ...existing,
      ...patch,
      updated_at: new Date().toISOString(),
    };
    this.orders.set(orderId, updated);
    return structuredClone(updated);
  }

  async createGroupOrder(group: GroupOrderSession): Promise<void> {
    this.groups.set(group.code, structuredClone(group));
  }

  async getGroupOrder(code: string): Promise<GroupOrderSession | null> {
    const g = this.groups.get(code.toUpperCase());
    return g ? structuredClone(g) : null;
  }

  async updateGroupOrder(code: string, patch: Partial<GroupOrderSession>, expectedSize: number): Promise<GroupOrderSession | null> {
    const existing = this.groups.get(code.toUpperCase());
    if (!existing || existing.items.length !== expectedSize) return null;
    const updated: GroupOrderSession = {
      ...existing,
      ...patch,
      updated_at: new Date().toISOString(),
    };
    this.groups.set(code.toUpperCase(), updated);
    return structuredClone(updated);
  }
}

class MongoTwiggyStore implements TwiggyStore {
  private uri: string;
  private seedPromise: Promise<void> | null = null;
  private dbName: string;

  constructor(uri: string, dbName = "twiggy_genie") {
    this.uri = uri;
    this.dbName = dbName;
  }

  private async db(): Promise<Db> {
    const g = globalThis as unknown as {
      __twiggyMongoClientPromise?: Promise<MongoClient>;
    };
    if (!g.__twiggyMongoClientPromise) {
      const client = new MongoClient(this.uri, {
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 8000,
        connectTimeoutMS: 8000,
      });
      g.__twiggyMongoClientPromise = client.connect().catch((err) => {
        g.__twiggyMongoClientPromise = undefined;
        throw err;
      });
    }
    const client = await g.__twiggyMongoClientPromise;
    return client.db(this.dbName);
  }

  async ensureSeeded(): Promise<void> {
    if (!this.seedPromise) {
      this.seedPromise = (async () => {
        const db = await this.db();
        const rCol = db.collection<Restaurant>("restaurants");
        const dCol = db.collection<Dish>("dishes");
        const [rCount, dCount] = await Promise.all([
          rCol.estimatedDocumentCount(),
          dCol.estimatedDocumentCount(),
        ]);
        if (rCount === 0) {
          await rCol.insertMany(seedRestaurants);
        }
        if (dCount === 0) {
          await dCol.insertMany(seedDishes);
        }
        await Promise.all([
          rCol.createIndex({ id: 1 }, { unique: true }),
          rCol.createIndex({ city: 1, cuisine: 1 }),
          dCol.createIndex({ id: 1 }, { unique: true }),
          dCol.createIndex({ restaurant_id: 1 }),
          db.collection("users").createIndex({ id: 1 }, { unique: true }),
          db.collection("users").createIndex({ email: 1 }, { unique: true }),
          db.collection("carts").createIndex({ user_id: 1 }, { unique: true }),
          db.collection("confirmations").createIndex({ confirmation_id: 1 }, { unique: true }),
          db.collection("orders").createIndex({ order_id: 1 }, { unique: true }),
          db.collection("orders").createIndex({ user_id: 1, created_at: -1 }),
          db.collection("group_orders").createIndex({ code: 1 }, { unique: true }),
        ]);
      })().catch((err) => {
        this.seedPromise = null;
        throw err;
      });
    }
    return this.seedPromise;
  }

  async getAllRestaurants(): Promise<Restaurant[]> {
    await this.ensureSeeded();
    const db = await this.db();
    return db.collection<Restaurant>("restaurants").find({}, { projection: { _id: 0 } }).toArray();
  }

  async getRestaurantById(id: string): Promise<Restaurant | null> {
    await this.ensureSeeded();
    const db = await this.db();
    return db
      .collection<Restaurant>("restaurants")
      .findOne({ id: id.trim().toUpperCase() }, { projection: { _id: 0 } });
  }

  async findRestaurantsByNameOrId(query: string, city?: string): Promise<Restaurant[]> {
    await this.ensureSeeded();
    const db = await this.db();
    const escaped = query.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const filter: Record<string, unknown> = {
      $or: [{ id: query.trim().toUpperCase() }, { name: { $regex: escaped, $options: "i" } }],
    };
    if (city) filter.city = { $regex: `^${city.trim()}$`, $options: "i" };
    return db.collection<Restaurant>("restaurants").find(filter, { projection: { _id: 0 } }).toArray();
  }

  async getDishesByRestaurant(restaurantId: string): Promise<Dish[]> {
    await this.ensureSeeded();
    const db = await this.db();
    return db
      .collection<Dish>("dishes")
      .find({ restaurant_id: restaurantId.trim().toUpperCase() }, { projection: { _id: 0 } })
      .toArray();
  }

  async getDishById(dishId: string): Promise<Dish | null> {
    await this.ensureSeeded();
    const db = await this.db();
    return db
      .collection<Dish>("dishes")
      .findOne({ id: dishId.trim().toUpperCase() }, { projection: { _id: 0 } });
  }

  async getAllDishes(): Promise<Dish[]> {
    await this.ensureSeeded();
    const db = await this.db();
    return db.collection<Dish>("dishes").find({}, { projection: { _id: 0 } }).toArray();
  }

  async createUser(user: UserProfile): Promise<void> {
    await this.ensureSeeded();
    const db = await this.db();
    await db.collection<UserProfile>("users").insertOne({
      ...user,
      email: user.email.toLowerCase(),
    });
  }

  async getUserById(id: string): Promise<UserProfile | null> {
    await this.ensureSeeded();
    const db = await this.db();
    return db.collection<UserProfile>("users").findOne({ id }, { projection: { _id: 0 } });
  }

  async getUserByEmail(email: string): Promise<UserProfile | null> {
    await this.ensureSeeded();
    const db = await this.db();
    return db
      .collection<UserProfile>("users")
      .findOne({ email: email.toLowerCase() }, { projection: { _id: 0 } });
  }

  async updateUser(id: string, patch: Partial<UserProfile>): Promise<UserProfile | null> {
    await this.ensureSeeded();
    const db = await this.db();
    const res = await db.collection<UserProfile>("users").findOneAndUpdate(
      { id },
      { $set: { ...patch, updatedAt: new Date().toISOString() } },
      { returnDocument: "after", projection: { _id: 0 } },
    );
    return res ?? null;
  }

  async setPasswordReset(id: string, reset: PasswordReset, cooldownCutoff: number): Promise<boolean> {
    const db = await this.db();
    const result = await db.collection<UserProfile>("users").updateOne({
      id, passwordHash: { $type: "string" },
      $or: [
        { passwordReset: { $exists: false } },
        { "passwordReset.requestedAt": { $lte: cooldownCutoff } },
      ],
    }, { $set: { passwordReset: reset } });
    return result.modifiedCount === 1;
  }

  async clearPasswordReset(id: string, tokenHash: string): Promise<void> {
    const db = await this.db();
    await db.collection<UserProfile>("users").updateOne(
      { id, "passwordReset.tokenHash": tokenHash }, { $unset: { passwordReset: "" } },
    );
  }

  async consumePasswordReset(id: string, tokenHash: string, passwordHash: string, now: number): Promise<boolean> {
    const db = await this.db();
    const result = await db.collection<UserProfile>("users").updateOne({
      id, "passwordReset.tokenHash": tokenHash, "passwordReset.expiresAt": { $gt: now },
    }, {
      $set: { passwordHash, updatedAt: new Date(now).toISOString() },
      $unset: { passwordReset: "" },
      $inc: { sessionVersion: 1 },
    });
    return result.modifiedCount === 1;
  }

  async getCart(userId: string): Promise<Cart> {
    await this.ensureSeeded();
    const db = await this.db();
    const doc = await db.collection<Cart>("carts").findOne({ user_id: userId }, { projection: { _id: 0 } });
    return doc ?? emptyCart(userId);
  }

  async saveCart(cart: Cart, expectedUpdatedAt: string): Promise<boolean> {
    await this.ensureSeeded();
    const db = await this.db();
    try {
      const result = await db.collection<Cart>("carts").updateOne(
        { user_id: cart.user_id, updated_at: expectedUpdatedAt },
        { $set: cart },
        { upsert: expectedUpdatedAt === INITIAL_CART_TIMESTAMP },
      );
      return result.matchedCount > 0 || result.upsertedCount > 0;
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) return false;
      throw error;
    }
  }

  async clearCart(userId: string, expectedUpdatedAt?: string): Promise<void> {
    if (expectedUpdatedAt) {
      await this.saveCart(emptyCart(userId, nextCartTimestamp(expectedUpdatedAt)), expectedUpdatedAt);
      return;
    }
    for (let attempt = 0; attempt < 8; attempt++) {
      const current = await this.getCart(userId);
      if (await this.saveCart(emptyCart(userId, nextCartTimestamp(current.updated_at)), current.updated_at)) return;
    }
    throw new Error("The cart changed while it was being cleared.");
  }

  async createConfirmation(conf: OrderConfirmation): Promise<void> {
    await this.ensureSeeded();
    const db = await this.db();
    await db.collection<OrderConfirmation>("confirmations").insertOne({ ...conf });
  }

  async getConfirmation(confirmationId: string): Promise<OrderConfirmation | null> {
    await this.ensureSeeded();
    const db = await this.db();
    return db
      .collection<OrderConfirmation>("confirmations")
      .findOne({ confirmation_id: confirmationId }, { projection: { _id: 0 } });
  }

  async markConfirmationUsed(confirmationId: string): Promise<void> {
    await this.ensureSeeded();
    const db = await this.db();
    await db
      .collection<OrderConfirmation>("confirmations")
      .updateOne({ confirmation_id: confirmationId }, { $set: { used: true } });
  }

  async createOrder(order: OrderRecord): Promise<boolean> {
    await this.ensureSeeded();
    const db = await this.db();
    try {
      await db.collection<OrderRecord>("orders").insertOne({ ...order });
      return true;
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) return false;
      throw error;
    }
  }

  async getOrder(orderId: string): Promise<OrderRecord | null> {
    await this.ensureSeeded();
    const db = await this.db();
    return db.collection<OrderRecord>("orders").findOne({ order_id: orderId }, { projection: { _id: 0 } });
  }

  async listOrdersByUser(userId: string): Promise<OrderRecord[]> {
    await this.ensureSeeded();
    const db = await this.db();
    return db
      .collection<OrderRecord>("orders")
      .find({ user_id: userId }, { projection: { _id: 0 } })
      .sort({ created_at: -1 })
      .toArray();
  }

  async updateOrder(orderId: string, patch: Partial<OrderRecord>, expected?: OrderState): Promise<OrderRecord | null> {
    await this.ensureSeeded();
    const db = await this.db();
    const res = await db.collection<OrderRecord>("orders").findOneAndUpdate(
      {
        order_id: orderId,
        ...(expected ? { status: expected.status, manual_stage_offset: expected.manual_stage_offset } : {}),
      },
      { $set: { ...patch, updated_at: new Date().toISOString() } },
      { returnDocument: "after", projection: { _id: 0 } },
    );
    return res ?? null;
  }

  async createGroupOrder(group: GroupOrderSession): Promise<void> {
    await this.ensureSeeded();
    const db = await this.db();
    await db.collection<GroupOrderSession>("group_orders").insertOne({ ...group });
  }

  async getGroupOrder(code: string): Promise<GroupOrderSession | null> {
    await this.ensureSeeded();
    const db = await this.db();
    return db
      .collection<GroupOrderSession>("group_orders")
      .findOne({ code: code.toUpperCase() }, { projection: { _id: 0 } });
  }

  async updateGroupOrder(code: string, patch: Partial<GroupOrderSession>, expectedSize: number): Promise<GroupOrderSession | null> {
    await this.ensureSeeded();
    const db = await this.db();
    const res = await db.collection<GroupOrderSession>("group_orders").findOneAndUpdate(
      { code: code.toUpperCase(), items: { $size: expectedSize } },
      { $set: { ...patch, updated_at: new Date().toISOString() } },
      { returnDocument: "after", projection: { _id: 0 } },
    );
    return res ?? null;
  }
}

export function getStore(): TwiggyStore {
  const g = globalThis as unknown as {
    __twiggyMemoryStore?: TwiggyStore;
    __twiggyMongoStore?: TwiggyStore;
  };
  const uri = process.env.MONGODB_URI?.trim();
  if (uri && process.env.TWIGGY_USE_MEMORY_STORE !== "true") {
    if (!g.__twiggyMongoStore) {
      g.__twiggyMongoStore = new MongoTwiggyStore(
        uri,
        process.env.MONGODB_DB_NAME?.trim() ||
          process.env.MONGODB_DATABASE?.trim() ||
          "twiggy_genie",
      );
    }
    return g.__twiggyMongoStore;
  }
  if (!g.__twiggyMemoryStore) {
    g.__twiggyMemoryStore = new MemoryTwiggyStore();
  }
  return g.__twiggyMemoryStore;
}

export function createMemoryStoreForTest(): TwiggyStore {
  return new MemoryTwiggyStore();
}
