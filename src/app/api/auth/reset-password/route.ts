import { NextResponse } from "next/server";
import { z } from "zod";
import { getStore } from "@/lib/db";
import { attemptPasswordResetWithRecoveryCode, extractClientIp } from "@/lib/password-recovery";

const ResetPasswordSchema = z.object({
  email: z.string().trim().email().max(254),
  recoveryCode: z.string().trim().min(1).max(128),
  password: z.string().min(8).max(128),
});

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const parsed = ResetPasswordSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Enter your email, a recovery code, and a password with at least 8 characters." },
        { status: 400 },
      );
    }

    const store = await getStore();
    const result = await attemptPasswordResetWithRecoveryCode(store, {
      email: parsed.data.email,
      recoveryCode: parsed.data.recoveryCode,
      password: parsed.data.password,
      clientIp: extractClientIp(req),
    });

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        {
          status: result.status,
          headers: result.status === 429 ? { "Retry-After": String(result.retryAfterSec) } : undefined,
        },
      );
    }

    const res = NextResponse.json({ ok: true });
    res.cookies.set("twiggy_token", "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 0 });
    return res;
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }
}
