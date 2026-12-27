import { NextResponse } from "next/server";
import { previewOrder } from "@/lib/commerce";
import { jsonError, withAuth } from "@/lib/request-auth";

export async function POST(req: Request) {
  return withAuth(req, async ({ user, store }) => {
    try {
      return NextResponse.json(await previewOrder(store, user));
    } catch (err) {
      return jsonError(err, "Failed to preview order", "[api/orders/preview]");
    }
  });
}
