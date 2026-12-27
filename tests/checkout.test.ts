import { describe, expect, it } from "vitest";
import { runGenieTurn } from "@/lib/agent";
import { addToCart, placeOrder, previewOrder, searchRestaurants } from "@/lib/commerce";
import { createMemoryStoreForTest } from "@/lib/db";
import { createEvalOrSignupUser } from "@/lib/request-auth";

async function orderFixture(quantity = 1) {
  const store = createMemoryStoreForTest();
  const { user } = await createEvalOrSignupUser(store, { password: "fixture-password", diet: "veg", city: "Bengaluru" });
  const search = await searchRestaurants(store, user, { open_only: true });
  const dish = search.restaurants[0].matching_dishes[0];
  await addToCart(store, user, { dish_id: dish.id, quantity });
  const say = (content: string, checkoutId?: string) => runGenieTurn({
    store, user, messages: [{ role: "user", content }], checkoutId, preferredProvider: "fallback",
  });
  return { store, user, dish, say };
}

describe("chat checkout", () => {
  it("shows a preview on an isolated yes and places once on an explicit follow-up", async () => {
    const { store, user, say } = await orderFixture();
    const preview = await say("yes");
    expect(preview.reply).toContain("Cart preview");
    expect(preview.checkout_id).toBeDefined();
    expect(await store.listOrdersByUser(user.id)).toHaveLength(0);
    await say("yes", preview.checkout_id);
    expect(await store.listOrdersByUser(user.id)).toHaveLength(1);
  });

  it("preserves the cart's dish when changing the quantity and invalidates the old preview", async () => {
    const { store, user, dish, say } = await orderFixture();
    const preview = await say("yes");
    const edited = await say("make it two");
    expect(edited.checkout_id).toBeDefined();
    expect(edited.checkout_id).not.toBe(preview.checkout_id);
    expect((await store.getCart(user.id)).items).toMatchObject([{ dish_id: dish.id, quantity: 2 }]);
    expect((await say("yes", preview.checkout_id)).reply).toMatch(/cart changed/i);
    expect(await store.listOrdersByUser(user.id)).toHaveLength(0);
  });

  it("swaps an item for a milder option and keeps its quantity", async () => {
    const { store, user, say } = await orderFixture();
    await store.clearCart(user.id);
    const search = await searchRestaurants(store, user, { open_only: true, min_spice: 4 });
    const dish = search.restaurants[0].matching_dishes[0];
    await addToCart(store, user, { dish_id: dish.id, quantity: 2 });
    const result = await say("swap the " + dish.name + " for something less spicy");
    expect(result.checkout_id).toBeDefined();
    const cart = await store.getCart(user.id);
    expect(cart.items).toHaveLength(1);
    expect(cart.items[0].quantity).toBe(2);
    expect(cart.items[0].spice_level).toBeLessThan(dish.spice_level);
  });

  it("requires a second, server-issued checkout ID for high-value orders", async () => {
    const { store, user, say } = await orderFixture(50);
    const preview = await say("yes");
    expect(preview.reply).toContain("₹2,000");
    const second = await say("yes", preview.checkout_id);
    expect(second.checkout_id).toBeDefined();
    expect(second.checkout_id).not.toBe(preview.checkout_id);
    await say("yes", preview.checkout_id);
    expect(await store.listOrdersByUser(user.id)).toHaveLength(0);
    await say("yes", second.checkout_id);
    expect(await store.listOrdersByUser(user.id)).toHaveLength(1);
  });

  it("rejects expired previews and stale delivery addresses", async () => {
    const { store, user } = await orderFixture();
    const preview = await previewOrder(store, user);
    const confirmation = (await store.getConfirmation(preview.confirmation_id))!;
    await store.createConfirmation({
      ...confirmation,
      expires_at: new Date(0).toISOString(),
    });
    await expect(placeOrder(store, user, preview)).rejects.toMatchObject({ code: "CONFIRMATION_EXPIRED" });

    const fresh = await previewOrder(store, user);
    await expect(placeOrder(store, {
      ...user, address: { ...user.address, street: "Another address" },
    }, fresh)).rejects.toMatchObject({ code: "ADDRESS_MODIFIED" });
  });

  it("allows only one order when two valid previews of the same cart are redeemed concurrently", async () => {
    const { store, user } = await orderFixture();
    const previews = await Promise.all([previewOrder(store, user), previewOrder(store, user)]);
    const results = await Promise.allSettled(previews.map((preview) => placeOrder(store, user, preview)));
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(await store.listOrdersByUser(user.id)).toHaveLength(1);
  });
});
