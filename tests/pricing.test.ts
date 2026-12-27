import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { POST as guestPost } from "@/app/api/auth/guest/route";
import { POST as signupPost } from "@/app/api/auth/signup/route";
import { DELETE as cartDelete, GET as cartGet, PATCH as cartPatch, POST as cartPost } from "@/app/api/cart/route";
import { POST as evalTokenPost } from "@/app/api/eval/token/route";
import { POST as orderPreviewPost } from "@/app/api/orders/preview/route";
import { GET as menuGet } from "@/app/api/restaurants/[id]/menu/route";
import { GET as restaurantsGet } from "@/app/api/restaurants/route";
import { POST as mcpPost } from "@/app/mcp/route";
import { calculatePricing, FREE_DELIVERY_MIN_SUBTOTAL, STANDARD_DELIVERY_FEE } from "@/lib/pricing";
import type { Dish } from "@/lib/types";

describe("shared pricing logic", () => {
  it("calculates empty carts and exact ₹398 / ₹399 / ₹400 thresholds consistently", () => {
    expect(FREE_DELIVERY_MIN_SUBTOTAL).toBe(399);
    expect(STANDARD_DELIVERY_FEE).toBe(29);

    expect(calculatePricing(0, 0)).toEqual({ subtotal: 0, delivery_fee: 0, taxes: 0, total: 0 });
    expect(calculatePricing(500, 0)).toEqual({ subtotal: 0, delivery_fee: 0, taxes: 0, total: 0 });

    expect(calculatePricing(398, 1)).toEqual({
      subtotal: 398,
      delivery_fee: 29,
      taxes: 20,
      total: 447,
    });
    expect(calculatePricing(399, 1)).toEqual({
      subtotal: 399,
      delivery_fee: 0,
      taxes: 20,
      total: 419,
    });
    expect(calculatePricing(400, 1)).toEqual({
      subtotal: 400,
      delivery_fee: 0,
      taxes: 20,
      total: 420,
    });
  });

  it("keeps menu estimates, cart totals, and checkout previews identical across quantity changes", async () => {
    const email = `pricing-${Date.now()}@example.test`;
    const signupRes = await signupPost(new Request("http://localhost/api/auth/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: "pricing-password", city: "Bengaluru", diet: "veg" }),
    }));
    expect(signupRes.status).toBe(201);
    const { token } = await signupRes.json() as { token: string };
    const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

    // Empty cart agrees with calculatePricing(0, 0)
    const emptyCartRes = await cartGet(new Request("http://localhost/api/cart", { headers }));
    expect(emptyCartRes.status).toBe(200);
    const emptyCart = await emptyCartRes.json();
    expect(emptyCart.pricing).toEqual(calculatePricing(0, 0));

    // Find an open restaurant with a dish <= ₹398 so qty=1 pays delivery and qty=2 crosses >= ₹399 (or verify both match)
    const catalogRes = await restaurantsGet(new Request("http://localhost/api/restaurants?open_only=true&limit=20", { headers }));
    const catalog = await catalogRes.json() as {
      restaurants: Array<{ id: string; matching_dishes: Dish[] }>;
    };
    const dish = catalog.restaurants
      .flatMap((r) => r.matching_dishes)
      .find((d) => d.price >= 200 && d.price < 399) ?? catalog.restaurants[0].matching_dishes[0];
    expect(dish).toBeDefined();

    // Menu lookup agrees on dish price
    const menuRes = await menuGet(
      new Request(`http://localhost/api/restaurants/${dish.restaurant_id}/menu`, { headers }),
      { params: Promise.resolve({ id: dish.restaurant_id }) },
    );
    expect(menuRes.status).toBe(200);
    const menuJson = await menuRes.json() as { safe_dishes: Dish[] };
    const menuDish = menuJson.safe_dishes.find((d) => d.id === dish.id)!;
    expect(menuDish.price).toBe(dish.price);

    // Qty 1: menu estimate == addToCart pricing == getCart pricing == previewOrder pricing
    const estimate1 = calculatePricing(menuDish.price, 1);
    const addRes = await cartPost(new Request("http://localhost/api/cart", {
      method: "POST",
      headers,
      body: JSON.stringify({ dish_id: menuDish.id, quantity: 1 }),
    }));
    expect(addRes.status).toBe(200);
    const addJson = await addRes.json();
    expect(addJson.pricing).toEqual(estimate1);

    const preview1Res = await orderPreviewPost(new Request("http://localhost/api/orders/preview", {
      method: "POST",
      headers,
    }));
    expect(preview1Res.status).toBe(200);
    const preview1 = await preview1Res.json();
    expect({
      subtotal: preview1.subtotal,
      delivery_fee: preview1.delivery_fee,
      taxes: preview1.taxes,
      total: preview1.total,
    }).toEqual(estimate1);

    // Quantity change -> qty 2: menu estimate == PATCH /api/cart == GET /api/cart == checkout preview
    const estimate2 = calculatePricing(menuDish.price * 2, 1);
    const patchRes = await cartPatch(new Request("http://localhost/api/cart", {
      method: "PATCH",
      headers,
      body: JSON.stringify({ dish_id: menuDish.id, quantity: 2 }),
    }));
    expect(patchRes.status).toBe(200);
    const patchJson = await patchRes.json();
    expect(patchJson.pricing).toEqual(estimate2);

    const view2Res = await cartGet(new Request("http://localhost/api/cart", { headers }));
    expect((await view2Res.json()).pricing).toEqual(estimate2);

    const preview2Res = await orderPreviewPost(new Request("http://localhost/api/orders/preview", {
      method: "POST",
      headers,
    }));
    expect(preview2Res.status).toBe(200);
    const preview2 = await preview2Res.json();
    expect({
      subtotal: preview2.subtotal,
      delivery_fee: preview2.delivery_fee,
      taxes: preview2.taxes,
      total: preview2.total,
    }).toEqual(estimate2);

    // Clearing cart returns zero pricing
    const deleteRes = await cartDelete(new Request("http://localhost/api/cart", {
      method: "DELETE",
      headers,
    }));
    expect(deleteRes.status).toBe(200);
    expect((await deleteRes.json()).pricing).toEqual(calculatePricing(0, 0));
  });
});

describe("release candidate guest & Round 2 MCP access checks", () => {
  it("requires storefront guests to sign in before checkout while allowing Round 2 eval bearer MCP orders", async () => {
    const guestRes = await guestPost(new Request("http://localhost/api/auth/guest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ city: "Bengaluru", diet: "veg", allergens: [] }),
    }));
    expect(guestRes.status).toBe(201);
    const { token: guestToken, user: guestUser } = await guestRes.json() as {
      token: string;
      user: { isGuest: boolean };
    };
    expect(guestUser.isGuest).toBe(true);

    const guestHeaders = { Authorization: `Bearer ${guestToken}`, "Content-Type": "application/json" };
    const guestCatalog = await restaurantsGet(new Request("http://localhost/api/restaurants?open_only=true&limit=10", { headers: guestHeaders }));
    const { restaurants: guestRestaurants } = await guestCatalog.json() as { restaurants: Array<{ matching_dishes: Dish[] }> };
    const guestDish = guestRestaurants[0].matching_dishes[0];

    // Guest can build a cart
    const guestAdd = await cartPost(new Request("http://localhost/api/cart", {
      method: "POST",
      headers: guestHeaders,
      body: JSON.stringify({ dish_id: guestDish.id, quantity: 1 }),
    }));
    expect(guestAdd.status).toBe(200);

    // Guest checkout is blocked until creating/logging into an account
    const guestPreview = await orderPreviewPost(new Request("http://localhost/api/orders/preview", {
      method: "POST",
      headers: guestHeaders,
    }));
    expect(guestPreview.status).toBe(403);
    expect((await guestPreview.json()).code).toBe("ACCOUNT_REQUIRED");

    // Round 2 eval bearer completes a full simulated MCP order
    const evalRes = await evalTokenPost(new Request("http://localhost/api/eval/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 }),
    }));
    expect(evalRes.status).toBe(201);
    const { token: evalToken } = await evalRes.json() as { token: string };

    const client = new Client({ name: "release-eval-check", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL("http://localhost/mcp"), {
      requestInit: { headers: { Authorization: `Bearer ${evalToken}` } },
      fetch: async (url, init) => {
        const req = new Request(url, init);
        return req.method === "POST" ? mcpPost(req) : new Response(null, { status: 405 });
      },
    });
    try {
      await client.connect(transport);
      const catalogue = await client.callTool({ name: "search_restaurants", arguments: { open_only: true } });
      const { restaurants } = catalogue.structuredContent as { restaurants: Array<{ matching_dishes: Dish[] }> };
      const dish = restaurants[0].matching_dishes[0];
      expect((await client.callTool({ name: "add_to_cart", arguments: { dish_id: dish.id, quantity: 1 } })).isError).toBeFalsy();
      const preview = await client.callTool({ name: "preview_order", arguments: {} });
      const confirmationId = (preview.structuredContent as { confirmation_id?: string }).confirmation_id;
      expect(confirmationId).toBeTruthy();
      const placed = await client.callTool({ name: "place_order", arguments: { confirmation_id: confirmationId } });
      expect(placed.structuredContent).toMatchObject({ order: { status: "PLACED" } });
    } finally {
      await client.close();
    }
  });
});
