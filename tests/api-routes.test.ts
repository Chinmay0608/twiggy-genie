import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { POST as evalTokenPost } from "@/app/api/eval/token/route";
import { POST as mcpPost } from "@/app/mcp/route";
import { POST as signupPost } from "@/app/api/auth/signup/route";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { GET as profileGet } from "@/app/api/profile/route";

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
});
