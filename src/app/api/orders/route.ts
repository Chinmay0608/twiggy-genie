import { NextResponse } from "next/server";
import { z } from "zod";
import { placeOrder } from "@/lib/commerce";
import { jsonError, withAuth } from "@/lib/request-auth";
import { syncOrderLifecycle } from "@/lib/simulator";

const PlaceOrderSchema = z.object({
  confirmation_id: z.string().min(1),
  confirm_high_value: z.boolean().optional().default(false),
});

export async function GET(req: Request) {
  return withAuth(req, async ({ user, store }) => {
    const orders = await store.listOrdersByUser(user.id);
    const synced = await Promise.all(orders.map((o) => syncOrderLifecycle(store, o)));
    return NextResponse.json({ orders: synced });
  });
}

export async function POST(req: Request) {
  return withAuth(req, async ({ user, store }) => {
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
      return jsonError(err, "Failed to place order", "[api/orders]");
    }
  });
}
