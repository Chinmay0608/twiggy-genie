export interface ParsedCartPreview {
  kind: "cart_preview";
  restaurant: string;
  items: string[];
  total: string;
  subtotal: string;
  deliveryFee: string;
  taxes: string;
  etaMinutes: string;
  address: string;
  needsSecondConfirm: boolean;
  warnings: string[];
}

export interface ParsedOrderPlaced {
  kind: "order_placed";
  orderId: string;
  restaurant: string;
  total: string;
  etaMinutes: string;
}

export type StructuredBlock =
  | { type: "paragraph"; text: string }
  | { type: "ordered_list"; items: string[] }
  | { type: "bullet_list"; items: string[] };

export interface ParsedStructuredReply {
  kind: "structured";
  blocks: StructuredBlock[];
}

export type ParsedGenieReply = ParsedCartPreview | ParsedOrderPlaced | ParsedStructuredReply;

const CART_PREVIEW_RE =
  /^Cart preview from (.+)\r?\n(.+)\r?\nTotal (₹[\d,]+) \((₹[\d,]+) items, (₹[\d,]+) delivery, (₹[\d,]+) tax\)\r?\nETA (\d+) min · (.+)\r?\nReply “yes” to confirm\.(.*)$/s;

const ORDER_PLACED_RE =
  /^Order ([^\s]+) placed at (.+)\. Total (₹[\d,]+)\. ETA (\d+) min\.$/;

/**
 * Parses a structured cart preview reply emitted by the checkout flow.
 */
export function parseCartPreview(content: string): ParsedCartPreview | null {
  const match = content.trim().match(CART_PREVIEW_RE);
  if (!match) return null;

  const [, restaurant, rawItems, total, subtotal, deliveryFee, taxes, etaMinutes, address, tail] = match;
  const items = rawItems
    .split(/,\s*(?=\d+\s*[×x]\s)/)
    .map((item) => item.trim())
    .filter(Boolean);
  const tailText = tail.trim();
  const warnings = tailText
    ? tailText
        .split(/(?<=\.)\s+/)
        .map((line) => line.trim())
        .filter(Boolean)
    : [];

  return {
    kind: "cart_preview",
    restaurant: restaurant.trim(),
    items,
    total,
    subtotal,
    deliveryFee,
    taxes,
    etaMinutes,
    address: address.trim(),
    needsSecondConfirm: /second confirmation/i.test(tailText),
    warnings,
  };
}

/**
 * Parses a confirmed order reply emitted after checkout completion.
 */
export function parseOrderPlaced(content: string): ParsedOrderPlaced | null {
  const match = content.trim().match(ORDER_PLACED_RE);
  if (!match) return null;

  const [, orderId, restaurant, total, etaMinutes] = match;
  return {
    kind: "order_placed",
    orderId,
    restaurant: restaurant.trim(),
    total,
    etaMinutes,
  };
}

/**
 * Splits general multi-line replies into paragraphs and ordered/bulleted lists.
 */
export function parseStructuredBlocks(content: string): StructuredBlock[] {
  const blocks: StructuredBlock[] = [];
  const lines = content.replace(/\r\n/g, "\n").split("\n");

  let paragraphBuffer: string[] = [];
  let listType: "ordered_list" | "bullet_list" | null = null;
  let listItems: string[] = [];

  const flushParagraph = () => {
    if (paragraphBuffer.length > 0) {
      blocks.push({ type: "paragraph", text: paragraphBuffer.join("\n") });
      paragraphBuffer = [];
    }
  };

  const flushList = () => {
    if (listType && listItems.length > 0) {
      blocks.push({ type: listType, items: listItems });
      listType = null;
      listItems = [];
    }
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushParagraph();
      flushList();
      continue;
    }

    const orderedMatch = trimmed.match(/^\d+[.)]\s+(.+)$/);
    if (orderedMatch) {
      flushParagraph();
      if (listType && listType !== "ordered_list") flushList();
      listType = "ordered_list";
      listItems.push(orderedMatch[1].trim());
      continue;
    }

    const bulletMatch = trimmed.match(/^(?:[-*•])\s+(.+)$/);
    if (bulletMatch) {
      flushParagraph();
      if (listType && listType !== "bullet_list") flushList();
      listType = "bullet_list";
      listItems.push(bulletMatch[1].trim());
      continue;
    }

    flushList();
    paragraphBuffer.push(trimmed);
  }

  flushParagraph();
  flushList();
  return blocks;
}

/**
 * Converts a Genie assistant message into a structured view model for rendering.
 */
export function parseGenieReply(content: string): ParsedGenieReply {
  const preview = parseCartPreview(content);
  if (preview) return preview;

  const placed = parseOrderPlaced(content);
  if (placed) return placed;

  return {
    kind: "structured",
    blocks: parseStructuredBlocks(content),
  };
}
