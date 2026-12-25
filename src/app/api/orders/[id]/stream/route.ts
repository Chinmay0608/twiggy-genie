import { CommerceError, trackOrder } from "@/lib/commerce";
import { getStore } from "@/lib/db";
import { authenticateRequest } from "@/lib/request-auth";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const store = getStore();
  const user = await authenticateRequest(req, store);
  if (!user) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const { id } = await context.params;

  try {
    await trackOrder(store, user, id);
  } catch (err) {
    if (err instanceof CommerceError) {
      return new Response(JSON.stringify({ error: err.message, code: err.code }), {
        status: err.status,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ error: "Order stream error" }), { status: 500 });
  }

  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | null = null;
  let closed = false;

  const stream = new ReadableStream({
    async start(controller) {
      let lastStatus = "";

      const pushUpdate = async () => {
        if (closed) return;
        try {
          const current = await trackOrder(store, user, id);
          const payload = JSON.stringify({ order: current });
          if (current.status !== lastStatus) {
            lastStatus = current.status;
            controller.enqueue(encoder.encode(`event: order_status\ndata: ${payload}\n\n`));
          } else {
            controller.enqueue(encoder.encode(`: heartbeat\n\n`));
          }
          if (current.status === "DELIVERED" || current.status === "CANCELLED") {
            closed = true;
            if (timer) clearInterval(timer);
            controller.close();
          }
        } catch {
          closed = true;
          if (timer) clearInterval(timer);
          controller.close();
        }
      };

      await pushUpdate();
      if (!closed) {
        timer = setInterval(pushUpdate, 3000);
        // Safety cap at 55s for serverless SSE lifetime; client EventSource reconnects automatically
        setTimeout(() => {
          if (!closed) {
            closed = true;
            if (timer) clearInterval(timer);
            controller.close();
          }
        }, 55_000);
      }
    },
    cancel() {
      closed = true;
      if (timer) clearInterval(timer);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
