import { NextResponse } from "next/server";
import { z } from "zod";
import { CommerceError, getMenu, replaceCartItems, searchRestaurants } from "@/lib/commerce";
import { getStore } from "@/lib/db";
import { checkDishOrderable, normalizeAllergenList, normalizeDiet } from "@/lib/guardrails";
import { authenticateRequest, withAuth } from "@/lib/request-auth";

const AddGroupItemSchema = z.object({
  action: z.enum(["add_item", "sync_to_host_cart"]).default("add_item"),
  dish_id: z.string().optional(),
  quantity: z.number().int().min(1).max(20).optional().default(1),
  added_by: z.string().min(1).max(40).optional().default("Friend"),
});

export async function GET(
  req: Request,
  context: { params: Promise<{ code: string }> },
) {
  const { code } = await context.params;
  const store = getStore();
  const group = await store.getGroupOrder(code);
  if (!group) return NextResponse.json({ error: "Group order not found" }, { status: 404 });
  if (!new URL(req.url).searchParams.has("menu")) return NextResponse.json({ group });

  const host = await store.getUserById(group.host_user_id);
  if (!host) return NextResponse.json({ error: "Group host not found." }, { status: 404 });
  if (group.city !== host.address.city) return NextResponse.json({ group, dishes: [] });
  if (group.restaurant_id) {
    const menu = await getMenu(store, host, { restaurant_id: group.restaurant_id });
    return NextResponse.json({ group, dishes: menu.restaurant.is_open ? menu.safe_dishes.slice(0, 12) : [] });
  }
  const catalog = await searchRestaurants(store, host, { open_only: true, limit: 1 });
  return NextResponse.json({ group, dishes: catalog.restaurants[0]?.matching_dishes ?? [] });
}

export async function POST(
  req: Request,
  context: { params: Promise<{ code: string }> },
) {
  const { code } = await context.params;
  const store = getStore();
  let group = await store.getGroupOrder(code);
  if (!group) return NextResponse.json({ error: "Group order not found" }, { status: 404 });

  const raw = await req.json().catch(() => null);
  const parsed = AddGroupItemSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid group action", issues: parsed.error.issues }, { status: 400 });
  }

  if (parsed.data.action === "sync_to_host_cart") {
    const user = await authenticateRequest(req, store);
    if (!user || user.id !== group.host_user_id) {
      return NextResponse.json({ error: "Only the group host can sync into their checkout cart" }, { status: 403 });
    }
    try {
      const cart = await replaceCartItems(store, user, group.items);
      return NextResponse.json({ ok: true, cart });
    } catch (err) {
      if (err instanceof CommerceError) {
        return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
      }
      return NextResponse.json({ error: "Failed to sync group cart" }, { status: 400 });
    }
  }

  if (!parsed.data.dish_id) {
    return NextResponse.json({ error: "dish_id is required" }, { status: 400 });
  }
  const dish = await store.getDishById(parsed.data.dish_id);
  if (!dish) return NextResponse.json({ error: "Dish not found" }, { status: 404 });
  const restaurant = await store.getRestaurantById(dish.restaurant_id);
  if (!restaurant || !restaurant.is_open) {
    return NextResponse.json({ error: "Restaurant is closed or unavailable" }, { status: 400 });
  }

  // Enforce host dietary/allergen safety guardrails on shared group orders too!
  const host = await store.getUserById(group.host_user_id);
  if (host) {
    const verdict = checkDishOrderable(
      { diet: normalizeDiet(host.diet), allergens: normalizeAllergenList(host.allergens) },
      dish,
      restaurant,
    );
    if (!verdict.allowed) {
      return NextResponse.json({ error: verdict.reason, code: verdict.code }, { status: 400 });
    }
  }

  if (restaurant.city !== group.city || (host && restaurant.city !== host.address.city)) {
    return NextResponse.json({ error: "This restaurant does not deliver to the host’s current city." }, { status: 400 });
  }

  const item = {
    dish_id: dish.id,
    dish_name: dish.name,
    restaurant_id: restaurant.id,
    restaurant_name: restaurant.name,
    quantity: parsed.data.quantity,
    unit_price: dish.price,
    line_total: parsed.data.quantity * dish.price,
    prep_minutes: dish.prep_minutes,
    veg_type: dish.veg_type,
    jain_friendly: dish.jain_friendly,
    spice_level: dish.spice_level,
    allergens: dish.allergens,
    added_by: parsed.data.added_by,
  };

  for (let attempt = 0; group && attempt < 8; attempt++) {
    if (group.restaurant_id && group.restaurant_id !== restaurant.id) {
      return NextResponse.json(
        { error: "Group cart is locked to " + group.restaurant_name + "." }, { status: 409 },
      );
    }
    const quantity = group.items.reduce(
      (total, existing) => total + (existing.dish_id === dish.id ? existing.quantity : 0), item.quantity,
    );
    if (quantity > 50) {
      return NextResponse.json({ error: "A group cart can hold up to 50 of one dish." }, { status: 409 });
    }
    const updated = await store.updateGroupOrder(group.code, {
      restaurant_id: restaurant.id,
      restaurant_name: restaurant.name,
      items: [...group.items, item],
    }, group.items.length);
    if (updated) return NextResponse.json({ group: updated });
    group = await store.getGroupOrder(code);
  }
  return NextResponse.json({ error: "The group cart changed. Try adding your dish again." }, { status: 409 });
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ code: string }> },
) {
  const { code } = await context.params;
  return withAuth(req, async ({ user, store }) => {
    const group = await store.getGroupOrder(code);
    if (!group) return NextResponse.json({ error: "Group order not found" }, { status: 404 });
    if (user.id !== group.host_user_id) {
      return NextResponse.json({ error: "Only the group host can cancel this shared order" }, { status: 403 });
    }
    await store.deleteGroupOrder(group.code, user.id);
    return NextResponse.json({ ok: true });
  });
}
