import { NextResponse } from "next/server";
import { z } from "zod";
import { addToCart, updateCartItemQuantity, viewCart } from "@/lib/commerce";
import { jsonError, withAuth } from "@/lib/request-auth";

const AddSchema = z.object({
  dish_id: z.string().min(1),
  quantity: z.number().int().min(1).max(50).optional().default(1),
  replace_cart: z.boolean().optional().default(false),
});

const PatchSchema = z.object({
  dish_id: z.string().min(1),
  quantity: z.number().int().min(0).max(50),
});

export async function GET(req: Request) {
  return withAuth(req, async ({ user, store }) => NextResponse.json(await viewCart(store, user)));
}

export async function POST(req: Request) {
  return withAuth(req, async ({ user, store }) => {
    const raw = await req.json().catch(() => null);
    const parsed = AddSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid cart request", issues: parsed.error.issues }, { status: 400 });
    }
    try {
      return NextResponse.json(await addToCart(store, user, parsed.data));
    } catch (err) {
      return jsonError(err, "Internal server error", "[api/cart]");
    }
  });
}

export async function PATCH(req: Request) {
  return withAuth(req, async ({ user, store }) => {
    const raw = await req.json().catch(() => null);
    const parsed = PatchSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid quantity update", issues: parsed.error.issues }, { status: 400 });
    }
    try {
      return NextResponse.json(await updateCartItemQuantity(store, user, parsed.data.dish_id, parsed.data.quantity));
    } catch (err) {
      return jsonError(err, "Internal server error", "[api/cart]");
    }
  });
}

export async function DELETE(req: Request) {
  return withAuth(req, async ({ user, store }) => {
    await store.clearCart(user.id);
    return NextResponse.json(await viewCart(store, user));
  });
}
