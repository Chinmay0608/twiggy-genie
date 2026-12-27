import { describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { POST as evalTokenPost } from "@/app/api/eval/token/route";
import { POST as mcpPost } from "@/app/mcp/route";
import { POST as orderPreview } from "@/app/api/orders/preview/route";
import { POST as signupPost } from "@/app/api/auth/signup/route";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { GET as profileGet, PATCH as profilePatch } from "@/app/api/profile/route";
import { GET as restaurantsGet } from "@/app/api/restaurants/route";
import { GET as menuGet } from "@/app/api/restaurants/[id]/menu/route";
import { calculatePricing } from "@/lib/commerce";
import type { Dish } from "@/lib/types";
import { GET as reverseLocationGet } from "@/app/api/location/reverse/route";
import { getContextualMealBanner, resolveDetectedLocation } from "@/lib/geo";
import { assignRestaurantCovers, restaurantCover } from "@/components/FoodDesign";

describe("Required HTTP & MCP endpoint contract", () => {
  it("uses the completed signup preferences in Explore discovery and menus", async () => {
    const signup = await signupPost(new Request("http://localhost/api/auth/signup", {
      method: "POST", body: JSON.stringify({ email: "explore-preferences@example.com", password: "test-password" }),
    }));
    expect(signup.status).toBe(201);
    const { token } = await signup.json();
    const headers = { Authorization: `Bearer ${token}` };
    const city = "Bengaluru";
    const budget = 250;
    const profile = await profilePatch(new Request("http://localhost/api/profile", {
      method: "PATCH", headers, body: JSON.stringify({ city, diet: "jain", allergens: ["dairy"], budget, completeSetup: true }),
    }));
    expect(profile.ok).toBe(true);
    const within = await restaurantsGet(new Request("http://localhost/api/restaurants?within_budget=true&limit=40", { headers }));
    const { restaurants } = await within.json() as { restaurants: { id: string; matching_dishes: Dish[] }[] };
    expect(restaurants.length).toBeGreaterThan(0);
    function expectCompatible(dishes: Dish[]) {
      expect(dishes.length).toBeGreaterThan(0);
      for (const dish of dishes) {
        expect(dish.veg_type).toBe("veg");
        expect(dish.jain_friendly).toBe(true);
        expect(dish.allergens).not.toContain("dairy");
      }
    }
    const dishes = restaurants.flatMap((restaurant) => restaurant.matching_dishes);
    expectCompatible(dishes);
    expect(dishes.every((dish) => calculatePricing(dish.price, 1).total <= budget)).toBe(true);
    const menus = await Promise.all(restaurants.map(async ({ id }) => {
      const params = Promise.resolve({ id });
      const fetchMenu = async (query = "") => (await menuGet(new Request("http://localhost/api/restaurants/menu" + query, { headers }), { params })).json();
      const filtered = await fetchMenu("?within_budget=true");
      const all = await fetchMenu();
      expectCompatible(filtered.safe_dishes);
      expect(filtered.safe_dishes).toEqual(all.safe_dishes.filter((dish: Dish) => calculatePricing(dish.price, 1).total <= budget));
      return all;
    }));
    const allDishes = menus.flatMap((menu) => menu.safe_dishes) as Dish[];
    expectCompatible(allDishes);
    expect(allDishes.some((dish) => calculatePricing(dish.price, 1).total > budget)).toBe(true);
    expect(menus.flatMap((menu) => menu.blocked_matches).map((dish) => dish.code)).toEqual(expect.arrayContaining(["ALLERGEN_CONFLICT", "DIET_VIOLATION"]));
  });

  it("POST /api/eval/token issues bearer token usable on /mcp and /api/profile", async () => {
    const tokenRes = await evalTokenPost(
      new Request("http://localhost:3000/api/eval/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          diet: "jain",
          allergens: ["peanut", "dairy"],
          city: "Mumbai",
          budget: 500,
        }),
      }),
    );
    expect(tokenRes.status).toBe(201);
    const tokenJson = await tokenRes.json();
    expect(tokenJson.token).toMatch(/^tg_/);
    expect(tokenJson.user.diet).toBe("jain");

    // Unauthorized MCP request must return 401
    const unauthMcp = await mcpPost(
      new Request("http://localhost:3000/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
      }),
    );
    expect(unauthMcp.status).toBe(401);

    const client = new Client({ name: "twiggy-http-test", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL("http://localhost:3000/mcp"), {
      requestInit: { headers: { Authorization: "Bearer " + tokenJson.token } },
      fetch: async (url, init) => {
        const request = new Request(url, init);
        // A stateless server may decline the optional standalone SSE stream.
        return request.method === "POST" ? mcpPost(request) : new Response(null, { status: 405 });
      },
    });
    try {
      await client.connect(transport);
      const { tools } = await client.listTools();
      expect(tools.map((tool) => tool.name).sort()).toEqual([
        "add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order",
        "search_restaurants", "track_order", "view_cart",
      ]);
      for (const tool of tools) {
        expect(tool.inputSchema.type).toBe("object");
        expect(tool.outputSchema?.type).toBe("object");
        expect(Object.keys(tool.outputSchema?.properties ?? {})).not.toHaveLength(0);
      }
      const cart = await client.callTool({ name: "view_cart", arguments: {} });
      expect(cart.structuredContent).toMatchObject({ pricing: { total: 0 }, cart: { items: [] } });
      const catalogue = await client.callTool({ name: "search_restaurants", arguments: { open_only: true } });
      const { restaurants } = catalogue.structuredContent as { restaurants: { matching_dishes: Dish[] }[] };
      const dish = restaurants[0].matching_dishes[0];
      expect((await client.callTool({ name: "add_to_cart", arguments: { dish_id: dish.id } })).isError).toBeFalsy();
      const mcpPreview = await client.callTool({ name: "preview_order", arguments: {} });
      const confirmation = (mcpPreview.structuredContent as { confirmation_id?: string } | undefined)?.confirmation_id;
      expect(confirmation).toEqual(expect.any(String));
      const placed = await client.callTool({ name: "place_order", arguments: { confirmation_id: confirmation } });
      expect(placed.structuredContent).toMatchObject({ order: { status: "PLACED" } });
      const storefront = await orderPreview(new Request("http://localhost/api/orders/preview", {
        method: "POST", headers: { Authorization: "Bearer " + tokenJson.token },
      }));
      expect(storefront.status).toBe(403);

    } finally {
      await client.close();
    }

    // Profile endpoint echoes authenticated user
    const profRes = await profileGet(
      new Request("http://localhost:3000/api/profile", {
        headers: { Authorization: `Bearer ${tokenJson.token}` },
      }),
    );
    expect(profRes.status).toBe(200);
    const profJson = await profRes.json();
    expect(profJson.user.city).toBe("Mumbai");
  });

  it.each(["", "?lat=12.9", "?lat=&lng=0"])("rejects missing or blank GPS coordinates %s", async (query) => {
    const response = await reverseLocationGet(new Request("http://localhost/api/location/reverse" + query));
    expect(response.status).toBe(400);
  });

  it("supports signup and login with scrypt-hashed passwords", async () => {
    const email = `user_${Date.now()}@example.com`;
    const signupRes = await signupPost(
      new Request("http://localhost:3000/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password: "password123",
          name: "Chinmay",
          diet: "veg",
          allergens: ["peanut"],
          city: "Pune",
          budget: 600,
        }),
      }),
    );
    expect(signupRes.status).toBe(201);

    const loginRes = await loginPost(
      new Request("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password: "password123" }),
      }),
    );
    expect(loginRes.status).toBe(200);
    const loginJson = await loginRes.json();
    expect(loginJson.token).toMatch(/^tg_/);
  });

  it("resolves live GPS locations via /api/location/reverse and persists coordinates via PATCH /api/profile", async () => {
    const inMetro = resolveDetectedLocation({
      lat: 12.9352,
      lng: 77.6245,
      address: {
        road: "80 Feet Road",
        neighbourhood: "Koramangala 4th Block",
        city: "Bangalore",
      },
    });
    expect(inMetro).toMatchObject({
      city: "Bengaluru",
      street: "80 Feet Road, Koramangala 4th Block, Bangalore",
      lat: 12.9352,
      lng: 77.6245,
      snapped_to_nearest: false,
    });

    const outOfHub = resolveDetectedLocation({
      lat: 26.9124,
      lng: 75.7873,
      address: { road: "MI Road", city: "Jaipur" },
    });
    expect(outOfHub.city).toBe("Delhi");
    expect(outOfHub.snapped_to_nearest).toBe(true);

    const badReq = await reverseLocationGet(new Request("http://localhost:3000/api/location/reverse?lat=999&lng=77"));
    expect(badReq.status).toBe(400);

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          address: {
            road: "80 Feet Road",
            suburb: "Koramangala",
            city: "Bengaluru",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    try {
      const okRes = await reverseLocationGet(
        new Request("http://localhost:3000/api/location/reverse?lat=12.9352&lng=77.6245"),
      );
      expect(okRes.status).toBe(200);
      const rev = await okRes.json();
      expect(rev).toMatchObject({
        city: "Bengaluru",
        street: "80 Feet Road, Koramangala, Bengaluru",
        lat: 12.9352,
        lng: 77.6245,
        source: "nominatim",
        snapped_to_nearest: false,
      });
    } finally {
      fetchSpy.mockRestore();
    }

    const tokenRes = await evalTokenPost(
      new Request("http://localhost:3000/api/eval/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ city: "Mumbai" }),
      }),
    );
    const { token } = await tokenRes.json();

    const patchBad = await profilePatch(
      new Request("http://localhost:3000/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ city: "Bengaluru", lat: 12.9352 }),
      }),
    );
    expect(patchBad.status).toBe(400);

    const patchOk = await profilePatch(
      new Request("http://localhost:3000/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          city: "Bengaluru",
          street: "80 Feet Road, Koramangala 4th Block, Bengaluru",
          lat: 12.9352,
          lng: 77.6245,
        }),
      }),
    );
    expect(patchOk.status).toBe(200);
    const patched = await patchOk.json();
    expect(patched.user.city).toBe("Bengaluru");
    expect(patched.user.address).toMatchObject({
      city: "Bengaluru",
      street: "80 Feet Road, Koramangala 4th Block, Bengaluru",
      lat: 12.9352,
      lng: 77.6245,
    });
  });

  it("supports sort_by (eta, distance, rating) and veg_only / jain_only filtering on GET /api/restaurants", async () => {
    const tokenRes = await evalTokenPost(
      new Request("http://localhost:3000/api/eval/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ diet: "nonveg", allergens: [], city: "Bengaluru" }),
      }),
    );
    const { token } = await tokenRes.json();

    const byEtaRes = await restaurantsGet(
      new Request("http://localhost:3000/api/restaurants?city=Bengaluru&sort_by=eta&limit=24", {
        headers: { Authorization: `Bearer ${token}` },
      }),
    );
    expect(byEtaRes.status).toBe(200);
    const byEta = await byEtaRes.json();
    const openEta = byEta.restaurants.filter((r: { is_open: boolean }) => r.is_open);
    expect(openEta.length).toBeGreaterThan(2);
    for (let i = 1; i < openEta.length; i++) {
      expect(openEta[i].eta_minutes).toBeGreaterThanOrEqual(openEta[i - 1].eta_minutes);
    }

    const byDistRes = await restaurantsGet(
      new Request("http://localhost:3000/api/restaurants?city=Bengaluru&sort_by=distance&limit=24", {
        headers: { Authorization: `Bearer ${token}` },
      }),
    );
    expect(byDistRes.status).toBe(200);
    const byDist = await byDistRes.json();
    const openDist = byDist.restaurants.filter((r: { is_open: boolean }) => r.is_open);
    for (let i = 1; i < openDist.length; i++) {
      expect(openDist[i].distance_km).toBeGreaterThanOrEqual(openDist[i - 1].distance_km);
    }

    const jainRes = await restaurantsGet(
      new Request("http://localhost:3000/api/restaurants?city=Bengaluru&jain_only=true&limit=24", {
        headers: { Authorization: `Bearer ${token}` },
      }),
    );
    expect(jainRes.status).toBe(200);
    const jainData = await jainRes.json();
    expect(jainData.restaurants.length).toBeGreaterThan(0);
    for (const r of jainData.restaurants) {
      for (const dish of r.matching_dishes) {
        expect(dish.jain_friendly).toBe(true);
      }
    }
  });

  it("filters Seafood restaurants, covers and Genie meal context for vegetarian users across all cities", async () => {
    const tokenRes = await evalTokenPost(
      new Request("http://localhost:3000/api/eval/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ diet: "veg", allergens: [], city: "Delhi" }),
      }),
    );
    const { token } = await tokenRes.json();

    for (const city of ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"]) {
      const res = await restaurantsGet(
        new Request(`http://localhost:3000/api/restaurants?city=${encodeURIComponent(city)}&limit=24`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.restaurants.length).toBeGreaterThan(0);
      for (const restaurant of body.restaurants as Array<{
        id: string;
        cuisine: string;
        matching_dishes: Array<{ name: string; veg_type: string }>;
      }>) {
        expect(restaurant.cuisine).not.toBe("Seafood");
        for (const dish of restaurant.matching_dishes) {
          expect(dish.veg_type).toBe("veg");
        }
        const cover = restaurantCover(restaurant.id, restaurant.matching_dishes, "veg");
        expect(cover?.dish ?? "").not.toMatch(/fish|crab|prawn|chicken|egg|chocolate brownie/i);
      }
    }

    // Direct cover fallback verification for Egg Biryani, Chicken Biryani, Chocolate Brownie, and uniqueness across Hyderabad Veg Dum Biryani
    const vegBiryaniCover = restaurantCover("R020", [{ name: "Veg Dum Biryani (Regular)" }], "veg");
    expect(vegBiryaniCover?.dish).toBe("Veg Dum Biryani");
    expect(vegBiryaniCover?.src).toMatch(/^\/food\/restaurants\/R\d+\.webp$/);

    const vegDessertCover = restaurantCover("R055", [{ name: "Fruit Custard (Large)" }], "veg");
    expect(vegDessertCover?.dish).toBe("Fruit Custard");
    expect(vegDessertCover?.src).toMatch(/^\/food\/restaurants\/R\d+\.webp$/);
    expect(restaurantCover("R015", [{ name: "Veg Thali" }], "veg")?.dish).toBe("Veg Thali");
    expect(restaurantCover("R015", [{ name: "Veg Thali" }], "veg", ["dairy"])).toBeUndefined();
    expect(restaurantCover("R015", [{ name: "Fish Fry (Combo)" }], "nonveg")?.dish).toBe("Fish Fry");

    const hydBiryaniCovers = assignRestaurantCovers(
      [
        { id: "R076", cuisine: "Biryani", matching_dishes: [{ name: "Veg Dum Biryani", veg_type: "veg" }] },
        { id: "R004", cuisine: "Biryani", matching_dishes: [{ name: "Veg Dum Biryani (Large)", veg_type: "veg" }] },
        { id: "R100", cuisine: "Biryani", matching_dishes: [{ name: "Veg Dum Biryani (Regular)", veg_type: "veg" }] },
        { id: "R028", cuisine: "Biryani", matching_dishes: [{ name: "Veg Dum Biryani", veg_type: "veg" }] },
        { id: "R052", cuisine: "Biryani", matching_dishes: [{ name: "Veg Dum Biryani (Combo)", veg_type: "veg" }] },
      ],
      "veg",
      [],
    );
    const uniqueSrcs = new Set([...hydBiryaniCovers.values()].map((c) => c.src));
    expect(uniqueSrcs.size).toBe(5);

    const custardSearchCovers = assignRestaurantCovers(
      [
        { id: "R111", cuisine: "Desserts", matching_dishes: [{ name: "Fruit Custard", veg_type: "veg" }] },
        { id: "R087", cuisine: "Desserts", matching_dishes: [{ name: "Fruit Custard (Large)", veg_type: "veg" }] },
        { id: "R063", cuisine: "Desserts", matching_dishes: [{ name: "Fruit Custard", veg_type: "veg" }] },
        { id: "R039", cuisine: "Desserts", matching_dishes: [{ name: "Fruit Custard", veg_type: "veg" }] },
      ],
      "veg",
      [],
      "Fruit Custard",
    );
    expect([...custardSearchCovers.values()].every((c) => c.dish === "Fruit Custard")).toBe(true);
    expect([...custardSearchCovers.values()].every((c) => ["/food/restaurants/R023.webp", "/food/restaurants/R039.webp", "/food/restaurants/R119.webp"].includes(c.src))).toBe(true);
    expect(hydBiryaniCovers.get("R004")?.src).toBe("/food/restaurants/R004.webp");
    expect(hydBiryaniCovers.get("R052")?.src).toBe("/food/restaurants/R052.webp");

    // 20:30 IST = 15:00 UTC (Dinner Time)
    const dinnerVeg = getContextualMealBanner("Delhi", new Date("2026-12-26T15:00:00Z"), { diet: "veg", allergens: [] });
    expect(dinnerVeg.cuisines).not.toContain("Seafood");

    // available_dishes reflects real city & allergen availability even when filtering by query
    const delhiVegRes = await restaurantsGet(
      new Request("http://localhost:3000/api/restaurants?city=Delhi&query=Aloo+Paratha&limit=24", {
        headers: { Authorization: `Bearer ${token}` },
      }),
    );
    expect(delhiVegRes.status).toBe(200);
    const delhiVegData = await delhiVegRes.json();
    expect(delhiVegData.available_dishes).toContain("Aloo Paratha");
    expect(delhiVegData.available_dishes).toContain("Paneer Butter Masala");
    expect(delhiVegData.available_dishes).not.toContain("Masala Dosa");
    expect(delhiVegData.available_dishes).not.toContain("Veg Dum Biryani");
    expect(delhiVegData.available_dishes).not.toContain("Veg Thali (Coastal)");

    const dairyFreeTokenRes = await evalTokenPost(
      new Request("http://localhost:3000/api/eval/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ diet: "veg", allergens: ["dairy"], city: "Bengaluru" }),
      }),
    );
    const { token: dairyFreeToken } = await dairyFreeTokenRes.json();
    const blrDairyFreeRes = await restaurantsGet(
      new Request("http://localhost:3000/api/restaurants?city=Bengaluru&limit=24", {
        headers: { Authorization: `Bearer ${dairyFreeToken}` },
      }),
    );
    const blrDairyFree = await blrDairyFreeRes.json();
    expect(blrDairyFree.available_dishes).not.toContain("Paneer Butter Masala");
    expect(blrDairyFree.available_dishes).toContain("Masala Dosa");
  });
});
