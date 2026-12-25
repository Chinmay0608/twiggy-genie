import { NextResponse } from "next/server";
import { z } from "zod";
import { CommerceError, placeOrder } from "@/lib/commerce";
import { getStore } from "@/lib/db";
import { authenticateRequest } from "@/lib/request-auth";
import { syncOrderLifecycle } from "@/lib/simulator";

const PlaceOrderSchema = z.object({
  confirmation_id: z.string().min(1),
  confirm_high_value: z.boolean().optional().default(false),
});

export async function GET(req: Request) {
  const store = getStore();
  const user = await authenticateRequest(req, store);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const orders = await store.listOrdersByUser(user.id);
  const synced = await Promise.all(orders.map((o) => syncOrderLifecycle(store, o)));
  return NextResponse.json({ orders: synced });
}

export async function POST(req: Request) {
  const store = getStore();
  const user = await authenticateRequest(req, store);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const raw = await req.json().catch(() => null);
  const parsed = PlaceOrderSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "confirmation_id is required to place an order",
        code: "CONFIRMATION_REQUIRED",
        issues: parsed.error.issues,
      },
      { status: 400 },
    );
  }

  try {
    const order = await placeOrder(store, user, parsed.data);
    return NextResponse.json({ order }, { status: 201 });
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json({ error: err.message, code: err.code, ...err.details }, { status: err.status });
    }
    console.error("[api/orders] error:", err);
    return NextResponse.json({ error: "Failed to place order" }, { status: 500 });
  }
}
