import { NextResponse } from "next/server";
import { CommerceError, previewOrder } from "@/lib/commerce";
import { getStore } from "@/lib/db";
import { authenticateRequest } from "@/lib/request-auth";

export async function POST(req: Request) {
  const store = getStore();
  const user = await authenticateRequest(req, store);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    return NextResponse.json(await previewOrder(store, user));
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json({ error: err.message, code: err.code, ...err.details }, { status: err.status });
    }
    console.error("[api/orders/preview] error:", err);
    return NextResponse.json({ error: "Failed to preview order" }, { status: 500 });
  }
}
