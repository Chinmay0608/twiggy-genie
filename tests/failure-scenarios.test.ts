import { describe, expect, it } from "vitest";
import { GET as viewCart, PATCH as updateCart, POST as addCart } from "@/app/api/cart/route";
import { POST as chat } from "@/app/api/chat/route";
import { POST as issueToken } from "@/app/api/eval/token/route";
import { POST as createGroup } from "@/app/api/group/route";
import { GET as viewGroup, POST as changeGroup } from "@/app/api/group/[code]/route";
import { GET as streamOrder } from "@/app/api/orders/[id]/stream/route";
import { GET as getOrder } from "@/app/api/orders/[id]/route";
import { GET as listOrders, POST as placeOrder } from "@/app/api/orders/route";
import { POST as preview } from "@/app/api/orders/preview/route";
import { GET as profile, PATCH as updateProfile } from "@/app/api/profile/route";
import { POST as mcp } from "@/app/mcp/route";
import { addToCart, cancelOrder, placeOrder as place, previewOrder, searchRestaurants } from "@/lib/commerce";
import { runGenieTurn } from "@/lib/agent";
import { createMemoryStoreForTest, getStore } from "@/lib/db";
import { createEvalOrSignupUser } from "@/lib/request-auth";
import { advanceOrderStageManually, syncOrderLifecycle } from "@/lib/simulator";

function request(path: string, method = "GET", token?: string, body?: unknown) {
  const headers = new Headers();
  if (token) headers.set("Authorization", "Bearer " + token);
  if (body !== undefined) headers.set("Content-Type", "application/json");
  return new Request("http://localhost" + path, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function testUser(diet = "nonveg") {
  const response = await issueToken(request("/api/eval/token", "POST", undefined, {
    diet, allergens: [], city: "Chennai", budget: 500,
  }));
  expect(response.status).toBe(201);
  return response.json() as Promise<{ token: string; user: { id: string } }>;
}

async function testMenu() {
  const store = getStore();
  const restaurants = await store.getAllRestaurants();
  const restaurant = restaurants.find((item) => item.is_open && item.city === "Chennai" && item.cuisine === "Seafood")!;
  const dishes = await store.getDishesByRestaurant(restaurant.id);
  const food = dishes.find((dish) => dish.allergens.includes("shellfish"))!;
  const other = restaurants.find((item) => item.is_open && item.city === "Chennai" && item.id !== restaurant.id)!;
  return { restaurant, food, other: (await store.getDishesByRestaurant(other.id))[0] };
}

describe("API failure and recovery cases", () => {
  it.each([
    ["profile", profile, "/api/profile", "GET"],
    ["cart", viewCart, "/api/cart", "GET"],
    ["add to cart", addCart, "/api/cart", "POST"],
    ["edit cart", updateCart, "/api/cart", "PATCH"],
    ["orders", listOrders, "/api/orders", "GET"],
    ["place order", placeOrder, "/api/orders", "POST"],
    ["checkout preview", preview, "/api/orders/preview", "POST"],
    ["Genie chat", chat, "/api/chat", "POST"],
    ["group creation", createGroup, "/api/group", "POST"],
    ["MCP", mcp, "/mcp", "POST"],
  ] as const)("rejects an unauthenticated %s request", async (_label, route, path, method) => {
    expect((await route(request(path, method))).status).toBe(401);
  });

  it.each([
    ["invalid diet", { diet: "other" }],
    ["negative budget", { budget: -1 }],
    ["invalid allergen value", { allergens: [55] }],
  ])("rejects an eval token request with %s", async (_label, body) => {
    expect((await issueToken(request("/api/eval/token", "POST", undefined, body))).status).toBe(400);
  });

  it("rejects malformed JSON when issuing a demo token", async () => {
    const malformed = new Request("http://localhost/api/eval/token", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: "{",
    });
    expect((await issueToken(malformed)).status).toBe(400);
  });

  it.each([0, -1, 1.5, 51])("rejects invalid add quantity %s", async (quantity) => {
    const { token } = await testUser();
    const response = await addCart(request("/api/cart", "POST", token, { dish_id: "D0001", quantity }));
    expect(response.status).toBe(400);
  });

  it("rejects a dish from another city after a delivery address move", async () => {
    const { token } = await testUser();
    const { food } = await testMenu();
    await updateProfile(request("/api/profile", "PATCH", token, { city: "Bengaluru" }));
    const response = await addCart(request("/api/cart", "POST", token, { dish_id: food.id }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "OUTSIDE_DELIVERY_CITY" });
  });

  it("keeps both items when two add requests arrive together", async () => {
    const { token } = await testUser();
    const { food } = await testMenu();
    const add = () => addCart(request("/api/cart", "POST", token, { dish_id: food.id }));
    const responses = await Promise.all([add(), add()]);
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    expect(await (await viewCart(request("/api/cart", "GET", token))).json()).toMatchObject({
      cart: { items: [{ dish_id: food.id, quantity: 2 }] },
    });
  });

  it("returns an empty-cart error and requires a confirmation ID to place", async () => {
    const { token } = await testUser();
    const result = await preview(request("/api/orders/preview", "POST", token));
    expect(result.status).toBe(400);
    expect(await result.json()).toMatchObject({ code: "EMPTY_CART" });
    const unconfirmed = await placeOrder(request("/api/orders", "POST", token, {}));
    expect(await unconfirmed.json()).toMatchObject({ code: "CONFIRMATION_REQUIRED" });
  });

  it("keeps users' carts, orders and tracking streams isolated", async () => {
    const { token } = await testUser();
    const { token: otherToken } = await testUser();
    const { food } = await testMenu();
    expect((await addCart(request("/api/cart", "POST", token, { dish_id: food.id }))).status).toBe(200);
    expect(await (await viewCart(request("/api/cart", "GET", otherToken))).json()).toMatchObject({ cart: { items: [] } });
    const checkout = await (await preview(request("/api/orders/preview", "POST", token))).json();
    const foreignCheckout = await placeOrder(request("/api/orders", "POST", otherToken, checkout));
    expect(foreignCheckout.status).toBe(403);
    const { order } = await (await placeOrder(request("/api/orders", "POST", token, checkout))).json();
    const ctx = { params: Promise.resolve({ id: order.order_id }) };
    expect((await getOrder(request("/api/orders/" + order.order_id, "GET", otherToken), ctx)).status).toBe(403);
    expect((await streamOrder(request("/api/orders/" + order.order_id + "/stream", "GET", otherToken), ctx)).status).toBe(403);
    expect(await (await listOrders(request("/api/orders", "GET", otherToken))).json()).toEqual({ orders: [] });
  });

  it("rechecks the current allergy profile at checkout", async () => {
    const { token } = await testUser();
    const { food } = await testMenu();
    await addCart(request("/api/cart", "POST", token, { dish_id: food.id }));
    const checkout = await (await preview(request("/api/orders/preview", "POST", token))).json();
    await updateProfile(request("/api/profile", "PATCH", token, { allergens: ["prawns"] }));
    const result = await placeOrder(request("/api/orders", "POST", token, checkout));
    expect(await result.json()).toMatchObject({ code: "ALLERGEN_CONFLICT" });
    expect(await (await listOrders(request("/api/orders", "GET", token))).json()).toEqual({ orders: [] });
  });
});

describe("shared checkout failure cases", () => {
  async function groupFixture() {
    const { token } = await testUser();
    const { group } = await (await createGroup(request("/api/group", "POST", token))).json();
    const path = "/api/group/" + group.code;
    const context = { params: Promise.resolve({ code: group.code }) };
    const post = (body: unknown, identity?: string) => changeGroup(request(path, "POST", identity, body), context);
    return { token, path, context, post };
  }

  it("suggests the host's eligible dishes to a signed-out guest", async () => {
    const { token } = await testUser("veg");
    const { group } = await (await createGroup(request("/api/group", "POST", token))).json();
    const context = { params: Promise.resolve({ code: group.code }) };
    const result = await viewGroup(request("/api/group/" + group.code + "?menu"), context);
    const { dishes } = await result.json();
    expect(result.status).toBe(200);
    expect(dishes.length).toBeGreaterThan(0);
    expect(dishes.every((dish: { veg_type: string }) => dish.veg_type === "veg")).toBe(true);
  });

  it("keeps the host's previous cart when syncing an empty group", async () => {
    const { token, post } = await groupFixture();
    const { food } = await testMenu();
    await addCart(request("/api/cart", "POST", token, { dish_id: food.id }));
    expect((await post({ action: "sync_to_host_cart" }, token)).status).toBe(400);
    expect(await (await viewCart(request("/api/cart", "GET", token))).json()).toMatchObject({
      cart: { items: [{ dish_id: food.id }] },
    });
  });

  it("keeps the host's previous cart if a shared dish no longer meets their profile", async () => {
    const { token, post } = await groupFixture();
    const { food, other } = await testMenu();
    await post({ dish_id: food.id });
    await addCart(request("/api/cart", "POST", token, { dish_id: other.id }));
    await updateProfile(request("/api/profile", "PATCH", token, { allergens: ["shellfish"] }));
    const failed = await post({ action: "sync_to_host_cart" }, token);
    expect(await failed.json()).toMatchObject({ code: "ALLERGEN_CONFLICT" });
    expect(await (await viewCart(request("/api/cart", "GET", token))).json()).toMatchObject({
      cart: { items: [{ dish_id: other.id }] },
    });
  });

  it("accepts both concurrent additions and limits a dish to 50 before checkout", async () => {
    const { token, post, path, context } = await groupFixture();
    const { food } = await testMenu();
    const additions = await Promise.all([
      post({ dish_id: food.id, quantity: 20, added_by: "Aarav" }),
      post({ dish_id: food.id, quantity: 20, added_by: "Anya" }),
    ]);
    expect(additions.map((entry) => entry.status)).toEqual([200, 200]);
    expect((await post({ dish_id: food.id, quantity: 11 })).status).toBe(409);
    const { group } = await (await viewGroup(request(path), context)).json();
    expect(group.items.map((item: { added_by: string }) => item.added_by).sort()).toEqual(["Aarav", "Anya"]);
    expect((await post({ action: "sync_to_host_cart" })).status).toBe(403);
    expect(await (await post({ action: "sync_to_host_cart" }, token)).json()).toMatchObject({
      cart: { items: [{ quantity: 40 }] },
    });
  });
});

describe("simulator recovery and concurrency", () => {
  async function orderFixture() {
    const store = createMemoryStoreForTest();
    const { user } = await createEvalOrSignupUser(store, { city: "Bengaluru", diet: "veg" });
    const search = await searchRestaurants(store, user, { open_only: true });
    await addToCart(store, user, { dish_id: search.restaurants[0].matching_dishes[0].id });
    const order = await place(store, user, await previewOrder(store, user));
    return { store, user, order };
  }

  it("handles tracking and cancellation in fallback chat without adding items", async () => {
    const { store, user, order } = await orderFixture();
    for (const [content, status] of [["track my order", "PLACED"], ["cancel my order", "CANCELLED"]]) {
      const result = await runGenieTurn({
        store, user, messages: [{ role: "user", content }], preferredProvider: "fallback",
      });
      expect(result.reply).toContain(order.order_id);
      expect(result.reply).toContain(status);
      expect((await store.getCart(user.id)).items).toHaveLength(0);
    }
  });

  it("keeps a cancelled order terminal even when a stale poll arrives", async () => {
    const { store, user, order } = await orderFixture();
    await cancelOrder(store, user, order.order_id);
    const polled = await syncOrderLifecycle(store, order, order.simulator_anchor_ms + 90_000);
    expect(polled.status).toBe("CANCELLED");
    expect((await store.getOrder(order.order_id))?.status).toBe("CANCELLED");
  });

  it("keeps manual advance monotonic through delivery", async () => {
    const { store, order } = await orderFixture();
    let current = order;
    for (let index = 0; index < 5; index++) current = await advanceOrderStageManually(store, current);
    expect(current.status).toBe("DELIVERED");
    expect(current.status_history.map((entry) => entry.status)).toEqual([
      "PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED",
    ]);
  });
});

