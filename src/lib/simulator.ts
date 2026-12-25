import type { TwiggyStore } from "./db";
import type { OrderRecord, OrderStatus } from "./types";

export const LIFECYCLE_STAGES: OrderStatus[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

// Cumulative elapsed seconds after order placement for automatic simulator transitions
const STAGE_THRESHOLDS_SEC = [0, 12, 28, 50, 75];

const STAGE_NOTES: Record<OrderStatus, string> = {
  PLACED: "Order received by Twiggy.",
  ACCEPTED: "Restaurant confirmed and accepted your order.",
  PREPARING: "Kitchen is preparing your dishes fresh.",
  OUT_FOR_DELIVERY: "Delivery partner picked up your order and is en route.",
  DELIVERED: "Order delivered. Enjoy your meal!",
  CANCELLED: "Order cancelled per user request.",
};

export async function syncOrderLifecycle(
  store: TwiggyStore,
  order: OrderRecord,
  nowMs = Date.now(),
): Promise<OrderRecord> {
  if (order.status === "CANCELLED" || order.status === "DELIVERED") {
    return order;
  }

  const elapsedSec =
    Math.max(0, (nowMs - order.simulator_anchor_ms) / 1000) +
    order.manual_stage_offset * 25;

  let targetIdx = 0;
  for (let i = 0; i < STAGE_THRESHOLDS_SEC.length; i++) {
    if (elapsedSec >= STAGE_THRESHOLDS_SEC[i]) {
      targetIdx = i;
    }
  }

  const targetStatus = LIFECYCLE_STAGES[targetIdx];
  if (targetStatus === order.status) {
    return order;
  }

  const currentIdx = Math.max(0, LIFECYCLE_STAGES.indexOf(order.status));
  const newHistory = [...order.status_history];
  for (let i = currentIdx + 1; i <= targetIdx; i++) {
    const st = LIFECYCLE_STAGES[i];
    if (!newHistory.some((h) => h.status === st)) {
      newHistory.push({
        status: st,
        at: new Date(
          Math.min(nowMs, order.simulator_anchor_ms + STAGE_THRESHOLDS_SEC[i] * 1000),
        ).toISOString(),
        note: STAGE_NOTES[st],
      });
    }
  }

  const updated = await store.updateOrder(order.order_id, {
    status: targetStatus,
    status_history: newHistory,
  });
  return updated ?? { ...order, status: targetStatus, status_history: newHistory };
}

export async function advanceOrderStageManually(
  store: TwiggyStore,
  order: OrderRecord,
): Promise<OrderRecord> {
  const current = await syncOrderLifecycle(store, order);
  if (current.status === "CANCELLED" || current.status === "DELIVERED") {
    return current;
  }
  const nextIdx = Math.min(
    LIFECYCLE_STAGES.length - 1,
    LIFECYCLE_STAGES.indexOf(current.status) + 1,
  );
  const nextStatus = LIFECYCLE_STAGES[nextIdx];
  const history = [...current.status_history];
  if (!history.some((h) => h.status === nextStatus)) {
    history.push({
      status: nextStatus,
      at: new Date().toISOString(),
      note: `${STAGE_NOTES[nextStatus]} (Simulated advance)`,
    });
  }
  const updated = await store.updateOrder(current.order_id, {
    status: nextStatus,
    status_history: history,
    manual_stage_offset: current.manual_stage_offset + 1,
  });
  return updated ?? { ...current, status: nextStatus, status_history: history };
}
