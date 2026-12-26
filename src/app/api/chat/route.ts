import { z } from "zod";
import { runGenieTurn, type ChatTurnMessage } from "@/lib/agent";
import { getStore } from "@/lib/db";
import { authenticateRequest } from "@/lib/request-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ChatRequestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().min(1).max(4000),
      }),
    )
    .min(1).max(15).refine((messages) => messages.at(-1)?.role === "user"),
  checkout_id: z.string().regex(/^conf_[a-f0-9]{24}$/).optional(),
  provider: z.enum(["auto", "groq", "gemini", "fallback"]).optional().default("auto"),
});

export async function POST(req: Request) {
  const store = getStore();
  let user = null;
  try {
    user = await authenticateRequest(req, store);
  } catch (err) {
    console.error("[api/chat] auth error:", err);
    return new Response(JSON.stringify({ error: "Service temporarily unavailable. Please try again." }), {
      status: 503,
      headers: { "Content-Type": "application/json" },
    });
  }
  if (!user) {
    return new Response(JSON.stringify({ code: "SESSION_EXPIRED", error: "Your session expired. Please sign in again." }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const raw = await req.json().catch(() => null);
  const parsed = ChatRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return new Response(JSON.stringify({ code: "INVALID_CHAT_REQUEST", error: "Genie couldn’t read that request." }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      try {
        await runGenieTurn({
          store,
          user,
          messages: parsed.data.messages as ChatTurnMessage[],
          checkoutId: parsed.data.checkout_id,
          preferredProvider: parsed.data.provider,
          onEvent(ev) {
            controller.enqueue(encoder.encode(JSON.stringify(ev) + "\n"));
          },
        });
      } catch {
        controller.enqueue(
          encoder.encode(
            JSON.stringify({
              type: "error",
              error: "Genie couldn’t finish the request. Check your cart before trying again.",
            }) + "\n",
          ),
        );
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
    },
  });
}
