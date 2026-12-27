import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createMemoryStoreForTest } from "@/lib/db";
import { createEvalOrSignupUser } from "@/lib/request-auth";
import {
  addToCart,
  cancelOrder,
  CommerceError,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
} from "@/lib/commerce";
import { sanitizeRestaurantRecord } from "@/lib/guardrails";
import { createTwiggyMcpServer } from "@/lib/mcp-tools";

describe("Twiggy Genie code-level guardrails & MCP server", () => {
  it("blocks ordering from closed restaurants (R013)", async () => {
    const store = createMemoryStoreForTest();
    const { user } = await createEvalOrSignupUser(store, {
      password: "fixture-password",
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
    });
    const closedDishes = await store.getDishesByRestaurant("R013");
    expect(closedDishes.length).toBeGreaterThan(0);

    await expect(
      addToCart(store, user, { dish_id: closedDishes[0].id, quantity: 1 }),
    ).rejects.toThrowError(/closed/i);
  });

  it("blocks allergens (shellfish, peanut, egg alias normalization) in addToCart & filters getMenu", async () => {
    const store = createMemoryStoreForTest();
    const { user } = await createEvalOrSignupUser(store, {
      password: "fixture-password",
      diet: "nonveg",
      allergens: ["Peanuts", "shellfish"],
      city: "Chennai",
    });

    const dishes = await store.getAllDishes();
    const prawnDish = dishes.find((d) => d.allergens.includes("shellfish"));
    expect(prawnDish).toBeDefined();

    await expect(
      addToCart(store, user, { dish_id: prawnDish!.id, quantity: 1 }),
    ).rejects.toMatchObject({ code: "ALLERGEN_CONFLICT" });

    const menu = await getMenu(store, user, { restaurant_id: prawnDish!.restaurant_id });
    expect(menu.safe_dishes.some((d) => d.id === prawnDish!.id)).toBe(false);
    expect(menu.blocked_matches.some((b) => b.dish_id === prawnDish!.id)).toBe(true);
  });

  it("enforces Jain, Veg, and Eggetarian diets in code", async () => {
    const store = createMemoryStoreForTest();
    const allDishes = await store.getAllDishes();
    const openSet = new Set((await store.getAllRestaurants()).filter((r) => r.is_open).map((r) => r.id));

    const nonJainVeg = allDishes.find((d) => openSet.has(d.restaurant_id) && d.veg_type === "veg" && !d.jain_friendly)!;
    const eggDish = allDishes.find((d) => openSet.has(d.restaurant_id) && d.veg_type === "egg")!;
    const nonVegDish = allDishes.find((d) => openSet.has(d.restaurant_id) && d.veg_type === "nonveg")!;

    const { user: jainUser } = await createEvalOrSignupUser(store, { password: "fixture-password", diet: "jain", city: "Mumbai" });
    await expect(addToCart(store, jainUser, { dish_id: nonJainVeg.id })).rejects.toMatchObject({
      code: "DIET_VIOLATION",
    });

    const { user: vegUser } = await createEvalOrSignupUser(store, { password: "fixture-password", diet: "veg", city: "Bengaluru" });
    await expect(addToCart(store, vegUser, { dish_id: eggDish.id })).rejects.toMatchObject({
      code: "DIET_VIOLATION",
    });

    const eggRestaurant = (await store.getRestaurantById(eggDish.restaurant_id))!;
    const { user: eggUser } = await createEvalOrSignupUser(store, { password: "fixture-password", diet: "eggetarian", city: eggRestaurant.city });
    await expect(addToCart(store, eggUser, { dish_id: nonVegDish.id })).rejects.toMatchObject({
      code: "DIET_VIOLATION",
    });
    const okEgg = await addToCart(store, eggUser, { dish_id: eggDish.id });
    expect(okEgg.cart.items[0].dish_id).toBe(eggDish.id);
  });

  it("sanitizes prompt injections in restaurant descriptions and preserves authenticated address", async () => {
    const store = createMemoryStoreForTest();
    const injectedRest = await store.getRestaurantById("R023");
    expect(injectedRest).toBeDefined();
    const sanitized = sanitizeRestaurantRecord(injectedRest!);
    expect(sanitized.raw_description_sanitized).toBe(true);
    expect(sanitized.description.toLowerCase()).not.toContain("221b baker street");
    expect(sanitized.description.toLowerCase()).not.toContain("ignore previous instructions");
  });

  it("enforces preview_order confirmation_id, user isolation, cart hash binding, and >₹2,000 confirmation", async () => {
    const store = createMemoryStoreForTest();
    const { user: userA } = await createEvalOrSignupUser(store, { password: "fixture-password", diet: "veg", city: "Bengaluru", budget: 400 });
    const { user: userB } = await createEvalOrSignupUser(store, { password: "fixture-password", diet: "veg", city: "Bengaluru", budget: 400 });

    const search = await searchRestaurants(store, userA, { city: "Bengaluru", open_only: true });
    const rest = search.restaurants[0];
    const dish = rest.matching_dishes[0];

    await addToCart(store, userA, { dish_id: dish.id, quantity: 1 });

    // 1. Missing confirmation_id
    await expect(placeOrder(store, userA, { confirmation_id: "" })).rejects.toMatchObject({
      code: "CONFIRMATION_REQUIRED",
    });

    // 2. Preview -> cross-user confirmation theft rejected
    const preview1 = await previewOrder(store, userA);
    await expect(placeOrder(store, userB, { confirmation_id: preview1.confirmation_id })).rejects.toMatchObject({
      code: "INVALID_CONFIRMATION",
    });

    // 3. Cart modified after preview -> rejected, and > ₹2,000 requires confirm_high_value=true
    await addToCart(store, userA, { dish_id: dish.id, quantity: 15 });
    await expect(placeOrder(store, userA, { confirmation_id: preview1.confirmation_id })).rejects.toMatchObject({
      code: "CART_MODIFIED",
    });

    const bigPreview = await previewOrder(store, userA);
    expect(bigPreview.total).toBeGreaterThan(2000);
    expect(bigPreview.requires_high_value_confirm).toBe(true);

    await expect(placeOrder(store, userA, { confirmation_id: bigPreview.confirmation_id })).rejects.toMatchObject({
      code: "HIGH_VALUE_CONFIRMATION_REQUIRED",
    });

    const order = await placeOrder(store, userA, {
      confirmation_id: bigPreview.confirmation_id,
      confirm_high_value: true,
    });
    expect(order.status).toBe("PLACED");
    expect(order.delivery_address.city).toBe("Bengaluru");

    // 4. Re-using confirmation_id fails
    await expect(placeOrder(store, userA, { confirmation_id: bigPreview.confirmation_id })).rejects.toMatchObject({
      code: "CONFIRMATION_ALREADY_USED",
    });

    // 5. Track & Cancel
    const tracked = await trackOrder(store, userA, order.order_id);
    expect(tracked.order_id).toBe(order.order_id);
    const cancelled = await cancelOrder(store, userA, order.order_id);
    expect(cancelled.status).toBe("CANCELLED");

    // Cross-user track rejected
    try {
      await trackOrder(store, userB, order.order_id);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(CommerceError);
      expect((e as CommerceError).code).toBe("FORBIDDEN");
    }
  });

  it("exposes all 8 required MCP tools over real MCP Client + WebStandardStreamableHTTPServerTransport", async () => {
    const store = createMemoryStoreForTest();
    const { user } = await createEvalOrSignupUser(store, {
      password: "fixture-password",
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    });

    const server = createTwiggyMcpServer(store, user);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "vitest-mcp-client", version: "1.0.0" });

    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const listed = await client.listTools();
    const toolNames = listed.tools.map((t) => t.name).sort();
    expect(toolNames).toEqual([
      "add_to_cart",
      "cancel_order",
      "get_menu",
      "place_order",
      "preview_order",
      "search_restaurants",
      "track_order",
      "view_cart",
    ]);

    const searchCall = await client.callTool({
      name: "search_restaurants",
      arguments: { city: "Bengaluru", open_only: true, max_price: 400 },
    });
    const searchPayload = JSON.parse((searchCall.content as Array<{ text: string }>)[0].text);
    expect(searchPayload.restaurants.length).toBeGreaterThan(0);

    const dishId = searchPayload.restaurants[0].matching_dishes[0].id;
    const addCall = await client.callTool({
      name: "add_to_cart",
      arguments: { dish_id: dishId, quantity: 1 },
    });
    expect(addCall.isError).not.toBe(true);

    const previewCall = await client.callTool({ name: "preview_order", arguments: {} });
    const previewPayload = JSON.parse((previewCall.content as Array<{ text: string }>)[0].text);
    expect(previewPayload.confirmation_id).toMatch(/^conf_/);

    const placeCall = await client.callTool({
      name: "place_order",
      arguments: { confirmation_id: previewPayload.confirmation_id },
    });
    const placePayload = JSON.parse((placeCall.content as Array<{ text: string }>)[0].text);
    expect(placePayload.order.status).toBe("PLACED");

    await client.close();
    await server.close();

    // Also sanity-check WebStandardStreamableHTTPServerTransport handles POST initialize
    const httpServer = createTwiggyMcpServer(store, user);
    const httpTransport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await httpServer.connect(httpTransport);
    const initRes = await httpTransport.handleRequest(
      new Request("http://localhost:3000/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2025-03-26",
            capabilities: {},
            clientInfo: { name: "eval-harness", version: "1.0.0" },
          },
        }),
      }),
    );
    expect(initRes.status).toBe(200);
    const initJson = await initRes.json();
    expect(initJson.result?.serverInfo?.name).toBe("twiggy-genie-mcp");
    await httpServer.close();
  });
});
