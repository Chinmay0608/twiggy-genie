import { after, NextResponse } from "next/server";
import { z } from "zod";
import { getStore } from "@/lib/db";
import { recoveryEmailConfig, requestPasswordReset } from "@/lib/password-recovery";

const payloadSchema = z.object({ email: z.string().trim().max(254).email() });

export async function POST(request: Request) {
  const payload = payloadSchema.safeParse(await request.json().catch(() => null));
  if (!payload.success) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  const config = recoveryEmailConfig();
  if (!config) return NextResponse.json({ error: "Password reset email is not configured for this deployment." }, { status: 503 });

  after(async () => {
    try {
      await requestPasswordReset(getStore(), payload.data.email, config);
    } catch {
      console.error("[auth] Unable to send password recovery email");
    }
  });
  return NextResponse.json({ message: "If an account matches that email, a reset link will arrive shortly." }, { status: 202 });
}
