import { NextResponse } from "next/server";
import { z } from "zod";
import { addToCart, CommerceError } from "@/lib/commerce";
import { getStore } from "@/lib/db";
import { checkDishOrderable, normalizeAllergenList, normalizeDiet } from "@/lib/guardrails";
import { authenticateRequest } from "@/lib/request-auth";

const AddGroupItemSchema = z.object({
  action: z.enum(["add_item", "sync_to_host_cart"]).default("add_item"),
  dish_id: z.string().optional(),
  quantity: z.number().int().min(1).max(20).optional().default(1),
  added_by: z.string().min(1).max(40).optional().default("Friend"),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ code: string }> },
) {
  const { code } = await context.params;
  const store = getStore();
  const group = await store.getGroupOrder(code);
  if (!group) return NextResponse.json({ error: "Group order not found" }, { status: 404 });
  return NextResponse.json({ group });
}

export async function POST(
  req: Request,
  context: { params: Promise<{ code: string }> },
) {
  const { code } = await context.params;
  const store = getStore();
  const group = await store.getGroupOrder(code);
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
      await store.clearCart(user.id);
      for (const item of group.items) {
        await addToCart(store, user, { dish_id: item.dish_id, quantity: item.quantity });
      }
      return NextResponse.json({ ok: true, cart: await store.getCart(user.id) });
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

  if (group.restaurant_id && group.restaurant_id !== restaurant.id) {
    return NextResponse.json(
      { error: `Group cart is locked to ${group.restaurant_name} (${group.restaurant_id}).` },
      { status: 409 },
    );
  }

  const nextItems = [
    ...group.items,
    {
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
    },
  ];

  const updated = await store.updateGroupOrder(group.code, {
    restaurant_id: restaurant.id,
    restaurant_name: restaurant.name,
    items: nextItems,
  });

  return NextResponse.json({ group: updated });
}
