import { NextResponse } from "next/server";
import { z } from "zod";
import { getStore } from "@/lib/db";
import { resetPassword } from "@/lib/password-recovery";

const payloadSchema = z.object({ token: z.string().max(100), password: z.string().min(8).max(128) });

export async function POST(request: Request) {
  const payload = payloadSchema.safeParse(await request.json().catch(() => null));
  if (!payload.success) return NextResponse.json({ error: "Enter a new password of 8 to 128 characters." }, { status: 400 });
  const updated = await resetPassword(getStore(), payload.data.token, payload.data.password);
  if (!updated) return NextResponse.json({ error: "This reset link is invalid or expired. Request a new one." }, { status: 400 });

  const response = NextResponse.json({ ok: true });
  response.cookies.set("twiggy_token", "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 0 });
  return response;
}
