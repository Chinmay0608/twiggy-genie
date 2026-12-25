import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getStore } from "@/lib/db";
import { authenticateRequest } from "@/lib/request-auth";
import type { GroupOrderSession } from "@/lib/types";

export async function POST(req: Request) {
  const store = getStore();
  const user = await authenticateRequest(req, store);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const cart = await store.getCart(user.id);
  const code = `GRP-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
  const nowIso = new Date().toISOString();

  const group: GroupOrderSession = {
    code,
    host_user_id: user.id,
    host_name: user.name,
    city: user.city,
    restaurant_id: cart.restaurant_id,
    restaurant_name: cart.restaurant_name,
    items: cart.items.map((item) => ({ ...item, added_by: user.name })),
    created_at: nowIso,
    updated_at: nowIso,
  };

  await store.createGroupOrder(group);
  return NextResponse.json({ group }, { status: 201 });
}
