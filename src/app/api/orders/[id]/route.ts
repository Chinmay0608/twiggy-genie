import { NextResponse } from "next/server";
import { cancelOrder, CommerceError, trackOrder } from "@/lib/commerce";
import { getStore } from "@/lib/db";
import { authenticateRequest } from "@/lib/request-auth";
import { advanceOrderStageManually } from "@/lib/simulator";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const store = getStore();
  const user = await authenticateRequest(req, store);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  try {
    const order = await trackOrder(store, user, id);
    return NextResponse.json({ order });
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json({ error: err.message, code: err.code, ...err.details }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load order" }, { status: 500 });
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const store = getStore();
  const user = await authenticateRequest(req, store);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const body = await req.json().catch(() => ({}));
  const action = body?.action;

  try {
    if (action === "cancel") {
      const order = await cancelOrder(store, user, id);
      return NextResponse.json({ order });
    }
    if (action === "advance") {
      const order = await trackOrder(store, user, id);
      const advanced = await advanceOrderStageManually(store, order);
      return NextResponse.json({ order: advanced });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json({ error: err.message, code: err.code, ...err.details }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to update order" }, { status: 500 });
  }
}
