import { describe, expect, it } from "vitest";
import { parseCartPreview, parseGenieReply, parseOrderPlaced, parseStructuredBlocks } from "@/lib/format-genie-message";

describe("format-genie-message", () => {
  it("parses cart preview replies into structured fields", () => {
    const sample = `Cart preview from Tadka Cafe 73
1× Kadai Paneer (Regular), 2× Garlic Naan
Total ₹415 (₹367 items, ₹29 delivery, ₹19 tax)
ETA 29 min · 12th Main, Indiranagar, Bengaluru
Reply “yes” to confirm.`;

    const parsed = parseCartPreview(sample);
    expect(parsed).toEqual({
      kind: "cart_preview",
      restaurant: "Tadka Cafe 73",
      items: ["1× Kadai Paneer (Regular)", "2× Garlic Naan"],
      total: "₹415",
      subtotal: "₹367",
      deliveryFee: "₹29",
      taxes: "₹19",
      etaMinutes: "29",
      address: "12th Main, Indiranagar, Bengaluru",
      needsSecondConfirm: false,
      warnings: [],
    });
  });

  it("extracts budget and high-value warnings from cart previews", () => {
    const sample = `Cart preview from Grand Spice 12
5× Paneer Dum Biryani (Large)
Total ₹2,180 (₹2,076 items, ₹0 delivery, ₹104 tax)
ETA 35 min · MG Road, Bengaluru
Reply “yes” to confirm. This exceeds your saved budget of ₹500. Orders above ₹2,000 require a second confirmation.`;

    const parsed = parseCartPreview(sample);
    expect(parsed?.needsSecondConfirm).toBe(true);
    expect(parsed?.warnings).toEqual([
      "This exceeds your saved budget of ₹500.",
      "Orders above ₹2,000 require a second confirmation.",
    ]);
  });

  it("parses order placed confirmations cleanly", () => {
    const parsed = parseOrderPlaced("Order ord_abc123 placed at Tadka Cafe 73. Total ₹315. ETA 29 min.");
    expect(parsed).toEqual({
      kind: "order_placed",
      orderId: "ord_abc123",
      restaurant: "Tadka Cafe 73",
      total: "₹315",
      etaMinutes: "29",
    });
  });

  it("groups multi-line replies into paragraphs and lists", () => {
    const reply = parseGenieReply(
      "Here are 2 quick picks:\n\n1. **Masala Dosa** — ₹180\n2. **Idli Sambar** — ₹140\n\nWant me to add one?",
    );
    expect(reply.kind).toBe("structured");
    if (reply.kind === "structured") {
      expect(reply.blocks).toEqual([
        { type: "paragraph", text: "Here are 2 quick picks:" },
        { type: "ordered_list", items: ["**Masala Dosa** — ₹180", "**Idli Sambar** — ₹140"] },
        { type: "paragraph", text: "Want me to add one?" },
      ]);
    }
    expect(parseStructuredBlocks("- Veg Biryani\n- Paneer Roll")).toEqual([
      { type: "bullet_list", items: ["Veg Biryani", "Paneer Roll"] },
    ]);
  });
});
