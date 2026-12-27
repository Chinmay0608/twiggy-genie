import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyPassword } from "@/lib/auth";
import { generateRecoveryCodes } from "@/lib/password-recovery";
import { withAuth } from "@/lib/request-auth";

const RegenerateSchema = z.object({
  currentPassword: z.string().min(1).max(128),
});

export async function POST(req: Request) {
  return withAuth(req, async ({ user, store }) => {
    if (!user.passwordHash) {
      return NextResponse.json(
        { error: "Sign up for an account before generating recovery codes." },
        { status: 403 },
      );
    }

    const body = await req.json().catch(() => null);
    const parsed = RegenerateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Enter your current password to continue." }, { status: 400 });
    }

    if (!verifyPassword(parsed.data.currentPassword, user.passwordHash)) {
      return NextResponse.json({ error: "Current password is incorrect." }, { status: 401 });
    }

    const { codes, hashes } = generateRecoveryCodes();
    const updated = await store.replaceRecoveryCodes(user.id, hashes);
    if (!updated) {
      return NextResponse.json({ error: "Could not update recovery codes." }, { status: 500 });
    }

    return NextResponse.json(
      { recoveryCodes: codes, recoveryCodesCount: hashes.length },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  });
}
