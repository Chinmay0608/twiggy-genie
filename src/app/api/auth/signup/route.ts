import { NextResponse } from "next/server";
import { z } from "zod";
import { getStore } from "@/lib/db";
import { createEvalOrSignupUser, publicUserView } from "@/lib/request-auth";

const SignupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().min(1).max(80).default("Twiggy User"),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).default("veg"),
  allergens: z.array(z.string()).default([]),
  city: z.string().min(1).default("Bengaluru"),
  street: z.string().optional(),
  budget: z.number().positive().optional().default(500),
});

export async function POST(req: Request) {
  try {
    const raw = await req.json().catch(() => null);
    const parsed = SignupSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid signup input", issues: parsed.error.issues },
        { status: 400 },
      );
    }

    const store = getStore();
    const existing = await store.getUserByEmail(parsed.data.email);
    if (existing) {
      return NextResponse.json({ error: "Email already registered" }, { status: 409 });
    }

    const { user, token, recoveryCodes } = await createEvalOrSignupUser(store, {
      ...parsed.data,
      needsPreferenceSetup: true,
    });
    const res = NextResponse.json(
      { token, user: publicUserView(user), recoveryCodes },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
    res.cookies.set("twiggy_token", token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
    return res;
  } catch (err) {
    console.error("[auth/signup] error:", err);
    return NextResponse.json({ error: "Failed to register user" }, { status: 500 });
  }
}
