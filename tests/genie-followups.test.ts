import { describe, expect, it, vi, afterEach } from "vitest";
import { runGenieTurn, type ChatTurnMessage } from "@/lib/agent";
import { addToCart, getMenu } from "@/lib/commerce";
import { createMemoryStoreForTest } from "@/lib/db";
import { createEvalOrSignupUser } from "@/lib/request-auth";

const complete = vi.hoisted(() => vi.fn());
vi.mock("groq-sdk", () => ({
  default: class {
    static APIError = class extends Error {};
    chat = { completions: { create: complete } };
  },
}));
afterEach(() => {
  complete.mockReset();
  vi.unstubAllEnvs();
});

async function dosaFixture() {
  const store = createMemoryStoreForTest();
  const { user } = await createEvalOrSignupUser(store, { diet: "veg", city: "Bengaluru" });
  const menu = await getMenu(store, user, { restaurant_id: "R001", query: "Masala Dosa" });
  const item = menu.safe_dishes.find((dish) => dish.name === "Masala Dosa (Combo)")!;
  await addToCart(store, user, { dish_id: item.id });
  const before = await store.getCart(user.id);
  const query = (content: string, preferredProvider: "fallback" | "auto" = "fallback") => {
    const messages: ChatTurnMessage[] = [
      { role: "user", content: "Add a masala dosa combo." },
      { role: "assistant", content: "There is one masala dosa combo in your cart from Chaat Hub 1." },
      { role: "user", content },
    ];
    return runGenieTurn({ store, user, messages, preferredProvider });
  };
  return { store, user, item, before, query };
}

describe("Genie conversation follow-ups", () => {
  it("answers the sharing question from the existing cart without editing it", async () => {
    const { store, user, before, query } = await dosaFixture();
    vi.stubEnv("GROQ_API_KEY", "test-key");
    const answer = await query("is this good for 2 people", "auto");
    expect(answer.provider).toBe("cart-info");
    expect(complete).not.toHaveBeenCalled();
    expect(answer.reply).toContain("1 × Masala Dosa (Combo)");
    expect(answer.reply).toContain("2 people");
    expect(answer.reply).toMatch(/serving sizes are unavailable/i);
    expect(answer.traces.map((trace) => trace.tool)).toEqual(["view_cart"]);
    expect(await store.getCart(user.id)).toEqual(before);
  });

  it.each([
    ["how much if we add another?", /current total.*more Masala Dosa/s],
    ["is this spicy?", /spice/],
    ["does this contain peanuts?", /menu allergens/i],
    ["when will this arrive?", /minutes/],
  ])("answers %s without changing the cart", async (message, expected) => {
    const { store, user, before, query } = await dosaFixture();
    const answer = await query(message);
    expect(answer.reply).toMatch(expected);
    expect(answer.traces.map((trace) => trace.tool)).toEqual(["view_cart"]);
    expect(await store.getCart(user.id)).toEqual(before);
  });

  it("routes recommendations and unrelated questions without an add attempt", async () => {
    const { store, user, before, query } = await dosaFixture();
    for (const message of ["What vegetarian dishes do you recommend?", "I want recommendations for vegetarian dinner", "Do we need an umbrella tomorrow?"]) {
      const answer = await query(message);
      expect(answer.traces.some((trace) => trace.tool === "add_to_cart")).toBe(false);
      expect(await store.getCart(user.id)).toEqual(before);
    }
  });

  it("uses prior context with live AI and blocks a proposed write on an informational turn", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    const { store, user, item, before, query } = await dosaFixture();
    complete.mockResolvedValueOnce({ choices: [{ message: { content: null, tool_calls: [{
      id: "test-call", type: "function", function: { name: "add_to_cart", arguments: JSON.stringify({ dish_id: item.id }) },
    }] } }] }).mockResolvedValueOnce({ choices: [{ message: {
      content: "There’s one dosa combo. For two full meals, consider adding another dish.",
    } }] });

    const answer = await query("What light dish would go well with this for lunch?", "auto");
    expect(answer.provider).toBe("groq");
    expect(complete.mock.calls[0][0].messages).toContainEqual({ role: "user", content: "Add a masala dosa combo." });
    expect(complete.mock.calls[0][0].tools.map((tool: { function: { name: string } }) => tool.function.name)).not.toContain("add_to_cart");
    expect(answer.traces[0]?.ok).toBe(false);
    expect(await store.getCart(user.id)).toEqual(before);
  });

  it("keeps a completed cart change when the AI provider disconnects afterward", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    vi.stubEnv("GEMINI_API_KEY", "");
    const { store, user, item, query } = await dosaFixture();
    complete.mockResolvedValueOnce({ choices: [{ message: { content: null, tool_calls: [{
      id: "test-call", type: "function", function: { name: "add_to_cart", arguments: JSON.stringify({ dish_id: item.id }) },
    }] } }] }).mockRejectedValue(new Error("Network unavailable"));

    const answer = await query("Add another masala dosa combo", "auto");
    expect(answer.checkout_id).toBeDefined();
    expect(answer.traces.map((trace) => trace.tool)).toEqual(["add_to_cart", "preview_order"]);
    expect((await store.getCart(user.id)).items[0].quantity).toBe(2);
  });
});

