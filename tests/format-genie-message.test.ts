import { describe, expect, it } from "vitest";
import { formatDishRecommendations, genieReplyForSpeech, normalizeGenieReply, parseCartPreview, parseGenieReply, parseOrderPlaced, parseStructuredBlocks } from "@/lib/format-genie-message";

describe("format-genie-message", () => {
  it("renders model tables, headings and continued lists without interpreting HTML", () => {
    const content = [
      "### Dinner picks", "", "Dish | Restaurant | Total | ETA", "--- | --- | ---: | :---:",
      "**Paneer Butter Masala** | Tadka Cafe 73 | ₹429 | 39 min",
      "Kadai Paneer \\| Combo | <b>Chaat House 49</b> | ₹222 | 51 min",
      "", "- Totals include delivery", "  and tax.",
    ].join("\n");
    expect(parseStructuredBlocks(content)).toEqual([
      { type: "heading", text: "Dinner picks" },
      {
        type: "table", headers: ["Dish", "Restaurant", "Total", "ETA"], alignments: ["start", "start", "end", "center"],
        rows: [["**Paneer Butter Masala**", "Tadka Cafe 73", "₹429", "39 min"],
          ["Kadai Paneer | Combo", "<b>Chaat House 49</b>", "₹222", "51 min"]],
      },
      { type: "bullet_list", items: ["Totals include delivery and tax."] },
    ]);
    expect(genieReplyForSpeech(content)).toContain("Restaurant: Tadka Cafe 73, Total: rupees 429");
    expect(genieReplyForSpeech(content)).not.toContain("---");
    expect(parseStructuredBlocks("Dosa | Idli\nAn ordinary paragraph")).toEqual([
      { type: "paragraph", text: "Dosa | Idli\nAn ordinary paragraph" },
    ]);
  });

  it("cleans escaped fee footnotes for display and speech without changing useful details", () => {
    const note = String.raw`\*Totals are the system‑calculated single‑item cost including 5 % tax and ₹29 delivery (if subtotal < ₹399).` +
      " Both fit your ₹400 budget.";
    expect(normalizeGenieReply(note)).toBe("Prices include tax and delivery. Both fit your ₹400 budget.");
    expect(parseGenieReply(note)).toEqual({
      kind: "structured",
      blocks: [{ type: "paragraph", text: "Prices include tax and delivery. Both fit your ₹400 budget." }],
    });
    expect(genieReplyForSpeech(note)).toBe("Prices include tax and delivery. Both fit your rupees 400 budget.");
    expect(normalizeGenieReply(String.raw`\\*Prices include tax and delivery.\*`)).toBe("Prices include tax and delivery.");
    expect(normalizeGenieReply("- **Tax:** ₹18\n- **Delivery:** ₹29")).toBe("- **Tax:** ₹18\n- **Delivery:** ₹29");
  });

  it("labels one recommendation and formats multiple choices as a comparison", () => {
    const pick = { dish: "Masala Dosa", restaurant: "Chaat Hub 1", total: 215, eta: 28 };
    const single = parseStructuredBlocks(formatDishRecommendations("One option", [pick]));
    expect(single.map((block) => block.type)).toEqual(["heading", "paragraph", "bullet_list"]);
    const several = parseStructuredBlocks(formatDishRecommendations("Dinner picks", [pick, { ...pick, dish: "Idli" }]));
    expect(several[1]).toMatchObject({ type: "table", headers: ["Dish", "Restaurant", "Total", "ETA"] });
    expect(parseStructuredBlocks(formatDishRecommendations("Dinner picks", [pick], { table: true }))[1]).toMatchObject({ type: "table" });
  });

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
