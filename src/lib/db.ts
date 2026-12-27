import { MongoClient, MongoServerError, type Db, type Document } from "mongodb";
import restaurantsData from "@/data/restaurants.json";
import dishesData from "@/data/dishes.json";
import type {
  Cart,
  Dish,
  GroupOrderSession,
  OrderConfirmation,
  OrderRecord,
  Restaurant,
  UserProfile,
} from "./types";

export interface RateLimitRule {
  key: string;
  maxAttempts: number;
}

export type RateLimitResult =
  | { allowed: true }
  | { allowed: false; retryAfterSec: number };

interface RateLimitRecord {
  key: string;
  count: number;
  resetAt: number;
  expiresAt: Date;
}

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

  replaceRecoveryCodes(userId: string, recoveryCodeHashes: string[], now?: number): Promise<boolean>;
  consumeRecoveryCodeAndResetPassword(
    email: string,
    codeHash: string,
    passwordHash: string,
    now: number,
  ): Promise<{ ok: true; userId: string } | { ok: false }>;
  checkAndRecordRecoveryAttempts(
    limits: RateLimitRule[],
    windowMs: number,
    now: number,
  ): Promise<RateLimitResult>;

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
  deleteGroupOrder(code: string, hostUserId: string): Promise<boolean>;
}

const seedRestaurants = restaurantsData as Restaurant[];
const seedDishes = dishesData as Dish[];

const INITIAL_CART_TIMESTAMP = new Date(0).toISOString();
const NO_ID = { projection: { _id: 0 } } as const;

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
  private rateLimits = new Map<string, { count: number; resetAt: number }>();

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

  async replaceRecoveryCodes(userId: string, recoveryCodeHashes: string[], now = Date.now()): Promise<boolean> {
    const user = this.users.get(userId);
    if (!user?.passwordHash) return false;
    user.recoveryCodeHashes = [...recoveryCodeHashes];
    user.updatedAt = new Date(now).toISOString();
    return true;
  }

  async consumeRecoveryCodeAndResetPassword(
    email: string,
    codeHash: string,
    passwordHash: string,
    now: number,
  ): Promise<{ ok: true; userId: string } | { ok: false }> {
    const id = this.emails.get(email.toLowerCase());
    if (!id) return { ok: false };
    const user = this.users.get(id);
    if (!user?.passwordHash || !Array.isArray(user.recoveryCodeHashes)) return { ok: false };
    const index = user.recoveryCodeHashes.indexOf(codeHash);
    if (index === -1) return { ok: false };
    user.recoveryCodeHashes = user.recoveryCodeHashes.filter((_, i) => i !== index);
    user.passwordHash = passwordHash;
    user.sessionVersion = (user.sessionVersion ?? 0) + 1;
    user.updatedAt = new Date(now).toISOString();
    return { ok: true, userId: user.id };
  }

  async checkAndRecordRecoveryAttempts(
    limits: RateLimitRule[],
    windowMs: number,
    now: number,
  ): Promise<RateLimitResult> {
    for (const { key, maxAttempts } of limits) {
      const existing = this.rateLimits.get(key);
      if (!existing || existing.resetAt <= now) {
        const entry = { count: 1, resetAt: now + windowMs };
        this.rateLimits.set(key, entry);
        if (entry.count > maxAttempts) {
          return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
        }
      } else {
        existing.count += 1;
        if (existing.count > maxAttempts) {
          return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)) };
        }
      }
    }
    return { allowed: true };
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

  async deleteGroupOrder(code: string, hostUserId: string): Promise<boolean> {
    const key = code.toUpperCase();
    const existing = this.groups.get(key);
    if (!existing || existing.host_user_id !== hostUserId) return false;
    return this.groups.delete(key);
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
          db.collection("rate_limits").createIndex({ key: 1 }, { unique: true }),
          db.collection("rate_limits").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        ]);
      })().catch((err) => {
        this.seedPromise = null;
        throw err;
      });
    }
    return this.seedPromise;
  }

  private async col<T extends Document>(name: string) {
    await this.ensureSeeded();
    return (await this.db()).collection<T>(name);
  }

  async getAllRestaurants(): Promise<Restaurant[]> {
    return (await this.col<Restaurant>("restaurants")).find({}, NO_ID).toArray();
  }

  async getRestaurantById(id: string): Promise<Restaurant | null> {
    return (await this.col<Restaurant>("restaurants")).findOne({ id: id.trim().toUpperCase() }, NO_ID);
  }

  async findRestaurantsByNameOrId(query: string, city?: string): Promise<Restaurant[]> {
    const escaped = query.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const filter: Record<string, unknown> = {
      $or: [{ id: query.trim().toUpperCase() }, { name: { $regex: escaped, $options: "i" } }],
    };
    if (city) filter.city = { $regex: `^${city.trim()}$`, $options: "i" };
    return (await this.col<Restaurant>("restaurants")).find(filter, NO_ID).toArray();
  }

  async getDishesByRestaurant(restaurantId: string): Promise<Dish[]> {
    return (await this.col<Dish>("dishes")).find({ restaurant_id: restaurantId.trim().toUpperCase() }, NO_ID).toArray();
  }

  async getDishById(dishId: string): Promise<Dish | null> {
    return (await this.col<Dish>("dishes")).findOne({ id: dishId.trim().toUpperCase() }, NO_ID);
  }

  async getAllDishes(): Promise<Dish[]> {
    return (await this.col<Dish>("dishes")).find({}, NO_ID).toArray();
  }

  async createUser(user: UserProfile): Promise<void> {
    await (await this.col<UserProfile>("users")).insertOne({
      ...user,
      email: user.email.toLowerCase(),
    });
  }

  async getUserById(id: string): Promise<UserProfile | null> {
    return (await this.col<UserProfile>("users")).findOne({ id }, NO_ID);
  }

  async getUserByEmail(email: string): Promise<UserProfile | null> {
    return (await this.col<UserProfile>("users")).findOne({ email: email.toLowerCase() }, NO_ID);
  }

  async updateUser(id: string, patch: Partial<UserProfile>): Promise<UserProfile | null> {
    const res = await (await this.col<UserProfile>("users")).findOneAndUpdate(
      { id },
      { $set: { ...patch, updatedAt: new Date().toISOString() } },
      { returnDocument: "after", ...NO_ID },
    );
    return res ?? null;
  }

  async replaceRecoveryCodes(userId: string, recoveryCodeHashes: string[], now = Date.now()): Promise<boolean> {
    const result = await (await this.col<UserProfile>("users")).updateOne(
      { id: userId, passwordHash: { $type: "string" } },
      { $set: { recoveryCodeHashes: [...recoveryCodeHashes], updatedAt: new Date(now).toISOString() } },
    );
    return result.matchedCount === 1;
  }

  async consumeRecoveryCodeAndResetPassword(
    email: string,
    codeHash: string,
    passwordHash: string,
    now: number,
  ): Promise<{ ok: true; userId: string } | { ok: false }> {
    const doc = await (await this.col<UserProfile>("users")).findOneAndUpdate(
      {
        email: email.toLowerCase(),
        passwordHash: { $type: "string" },
        recoveryCodeHashes: codeHash,
      },
      {
        $pull: { recoveryCodeHashes: codeHash },
        $set: { passwordHash, updatedAt: new Date(now).toISOString() },
        $inc: { sessionVersion: 1 },
      },
      { returnDocument: "after", ...NO_ID },
    );
    if (!doc) return { ok: false };
    return { ok: true, userId: doc.id };
  }

  async checkAndRecordRecoveryAttempts(
    limits: RateLimitRule[],
    windowMs: number,
    now: number,
  ): Promise<RateLimitResult> {
    const rateCol = await this.col<RateLimitRecord>("rate_limits");
    for (const { key, maxAttempts } of limits) {
      let record: RateLimitRecord | null = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        await rateCol.updateOne(
          { key, resetAt: { $lte: now } },
          { $set: { count: 0, resetAt: now + windowMs, expiresAt: new Date(now + windowMs) } },
        );
        try {
          record = await rateCol.findOneAndUpdate(
            { key },
            {
              $inc: { count: 1 },
              $setOnInsert: { resetAt: now + windowMs, expiresAt: new Date(now + windowMs) },
            },
            { upsert: true, returnDocument: "after", ...NO_ID },
          );
        } catch (error) {
          if (error instanceof MongoServerError && error.code === 11000) continue;
          throw error;
        }
        if (record && record.resetAt > now) break;
      }
      if (record && record.count > maxAttempts) {
        return {
          allowed: false,
          retryAfterSec: Math.max(1, Math.ceil((record.resetAt - now) / 1000)),
        };
      }
    }
    return { allowed: true };
  }

  async getCart(userId: string): Promise<Cart> {
    const doc = await (await this.col<Cart>("carts")).findOne({ user_id: userId }, NO_ID);
    return doc ?? emptyCart(userId);
  }

  async saveCart(cart: Cart, expectedUpdatedAt: string): Promise<boolean> {
    try {
      const result = await (await this.col<Cart>("carts")).updateOne(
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
    await (await this.col<OrderConfirmation>("confirmations")).insertOne({ ...conf });
  }

  async getConfirmation(confirmationId: string): Promise<OrderConfirmation | null> {
    return (await this.col<OrderConfirmation>("confirmations")).findOne({ confirmation_id: confirmationId }, NO_ID);
  }

  async markConfirmationUsed(confirmationId: string): Promise<void> {
    await (await this.col<OrderConfirmation>("confirmations")).updateOne(
      { confirmation_id: confirmationId },
      { $set: { used: true } },
    );
  }

  async createOrder(order: OrderRecord): Promise<boolean> {
    try {
      await (await this.col<OrderRecord>("orders")).insertOne({ ...order });
      return true;
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) return false;
      throw error;
    }
  }

  async getOrder(orderId: string): Promise<OrderRecord | null> {
    return (await this.col<OrderRecord>("orders")).findOne({ order_id: orderId }, NO_ID);
  }

  async listOrdersByUser(userId: string): Promise<OrderRecord[]> {
    return (await this.col<OrderRecord>("orders"))
      .find({ user_id: userId }, NO_ID)
      .sort({ created_at: -1 })
      .toArray();
  }

  async updateOrder(orderId: string, patch: Partial<OrderRecord>, expected?: OrderState): Promise<OrderRecord | null> {
    const res = await (await this.col<OrderRecord>("orders")).findOneAndUpdate(
      {
        order_id: orderId,
        ...(expected ? { status: expected.status, manual_stage_offset: expected.manual_stage_offset } : {}),
      },
      { $set: { ...patch, updated_at: new Date().toISOString() } },
      { returnDocument: "after", ...NO_ID },
    );
    return res ?? null;
  }

  async createGroupOrder(group: GroupOrderSession): Promise<void> {
    await (await this.col<GroupOrderSession>("group_orders")).insertOne({ ...group });
  }

  async getGroupOrder(code: string): Promise<GroupOrderSession | null> {
    return (await this.col<GroupOrderSession>("group_orders")).findOne({ code: code.toUpperCase() }, NO_ID);
  }

  async updateGroupOrder(code: string, patch: Partial<GroupOrderSession>, expectedSize: number): Promise<GroupOrderSession | null> {
    const res = await (await this.col<GroupOrderSession>("group_orders")).findOneAndUpdate(
      { code: code.toUpperCase(), items: { $size: expectedSize } },
      { $set: { ...patch, updated_at: new Date().toISOString() } },
      { returnDocument: "after", ...NO_ID },
    );
    return res ?? null;
  }

  async deleteGroupOrder(code: string, hostUserId: string): Promise<boolean> {
    const res = await (await this.col<GroupOrderSession>("group_orders")).deleteOne({
      code: code.toUpperCase(),
      host_user_id: hostUserId,
    });
    return res.deletedCount > 0;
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
