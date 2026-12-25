import { describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { POST as evalTokenPost } from "@/app/api/eval/token/route";
import { POST as mcpPost } from "@/app/mcp/route";
import { POST as signupPost } from "@/app/api/auth/signup/route";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { GET as profileGet, PATCH as profilePatch } from "@/app/api/profile/route";
import { GET as reverseLocationGet } from "@/app/api/location/reverse/route";
import { resolveDetectedLocation } from "@/lib/geo";

describe("Required HTTP & MCP endpoint contract", () => {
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
});
