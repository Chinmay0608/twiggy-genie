import { NextResponse } from "next/server";
import { z } from "zod";
import { addToCart, CommerceError, updateCartItemQuantity, viewCart } from "@/lib/commerce";
import { getStore } from "@/lib/db";
import { authenticateRequest } from "@/lib/request-auth";

const AddSchema = z.object({
  dish_id: z.string().min(1),
  quantity: z.number().int().min(1).max(50).optional().default(1),
  replace_cart: z.boolean().optional().default(false),
});

const PatchSchema = z.object({
  dish_id: z.string().min(1),
  quantity: z.number().int().min(0).max(50),
});

function handleErr(err: unknown) {
  if (err instanceof CommerceError) {
    return NextResponse.json({ error: err.message, code: err.code, ...err.details }, { status: err.status });
  }
  console.error("[api/cart] error:", err);
  return NextResponse.json({ error: "Internal server error" }, { status: 500 });
}

export async function GET(req: Request) {
  const store = getStore();
  const user = await authenticateRequest(req, store);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await viewCart(store, user));
}

export async function POST(req: Request) {
  const store = getStore();
  const user = await authenticateRequest(req, store);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const raw = await req.json().catch(() => null);
  const parsed = AddSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid cart request", issues: parsed.error.issues }, { status: 400 });
  }

  try {
    return NextResponse.json(await addToCart(store, user, parsed.data));
  } catch (err) {
    return handleErr(err);
  }
}

export async function PATCH(req: Request) {
  const store = getStore();
  const user = await authenticateRequest(req, store);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const raw = await req.json().catch(() => null);
  const parsed = PatchSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid quantity update", issues: parsed.error.issues }, { status: 400 });
  }

  try {
    return NextResponse.json(await updateCartItemQuantity(store, user, parsed.data.dish_id, parsed.data.quantity));
  } catch (err) {
    return handleErr(err);
  }
}

export async function DELETE(req: Request) {
  const store = getStore();
  const user = await authenticateRequest(req, store);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await store.clearCart(user.id);
  return NextResponse.json(await viewCart(store, user));
}
