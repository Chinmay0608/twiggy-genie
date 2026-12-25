import { NextResponse } from "next/server";
import { z } from "zod";
import { getStore } from "@/lib/db";
import { createEvalOrSignupUser, publicUserView } from "@/lib/request-auth";

const EvalTokenSchema = z.object({
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).default("veg"),
  allergens: z.array(z.string()).default([]),
  city: z.string().min(1).default("Bengaluru"),
  budget: z.number().positive().optional().default(500),
});

export async function POST(req: Request) {
  try {
    const raw = req.body ? await req.json().catch(() => null) : {};
    const parsed = EvalTokenSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid profile payload", issues: parsed.error.issues },
        { status: 400 },
      );
    }

    const store = getStore();
    const { user, token } = await createEvalOrSignupUser(store, {
      ...parsed.data,
      isEvalUser: true,
    });

    return NextResponse.json(
      {
        token,
        user: publicUserView(user),
      },
      { status: 201 },
    );
  } catch (err) {
    console.error("[eval/token] error:", err);
    return NextResponse.json({ error: "Failed to issue eval token" }, { status: 500 });
  }
}
