import { NextResponse } from "next/server";
import { z } from "zod";
import { signToken, verifyPassword } from "@/lib/auth";
import { getStore } from "@/lib/db";
import { publicUserView } from "@/lib/request-auth";

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(req: Request) {
  try {
    const raw = await req.json().catch(() => null);
    const parsed = LoginSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid email or password format" }, { status: 400 });
    }

    const store = getStore();
    const user = await store.getUserByEmail(parsed.data.email);
    if (!user || !user.passwordHash || !verifyPassword(parsed.data.password, user.passwordHash)) {
      return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
    }

    const token = signToken(user.id, user.sessionVersion);
    const res = NextResponse.json({ token, user: publicUserView(user) });
    res.cookies.set("twiggy_token", token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
    return res;
  } catch (err) {
    console.error("[auth/login] error:", err);
    return NextResponse.json({ error: "Failed to log in" }, { status: 500 });
  }
}
