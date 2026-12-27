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
  | { type: "heading"; text: string }
  | { type: "paragraph"; text: string }
  | { type: "table"; headers: string[]; rows: string[][]; alignments: ("start" | "center" | "end")[] }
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

export interface DishRecommendation {
  dish: string;
  restaurant: string;
  total: number;
  eta: number;
}

export function formatReplyTable(headers: string[], rows: string[][], numericColumns: number[] = []) {
  const row = (cells: string[]) => "| " + cells.map((cell) => cell.replace(/\s+/g, " ").replaceAll("|", "\\|")).join(" | ") + " |";
  const separators = headers.map((_, index) => numericColumns.includes(index) ? "---:" : "---");
  return [row(headers), row(separators), ...rows.map(row)].join("\n");
}

const INCLUDED_FEES_NOTE = "Prices include tax and delivery.";

export function normalizeGenieReply(content: string): string {
  return content
    // Strip stray escaped emphasis at the start of an assistant note, including a paired closing marker.
    .replace(/^([ \t]*)\\+\*+[ \t]*(.*?)(?:\\+\*+)?(?=\r?$)/gm, "$1$2")
    .replace(
      /^([ \t]*)(?:\*{1,2})?Totals?\s+(?:are|is)\s+(?:the\s+)?system[ \u2010-\u2015-]+calculated\b[^.!?\r\n]*\binclud(?:e|es|ing)\b(?=[^.!?\r\n]*\btax\b)(?=[^.!?\r\n]*\bdelivery\b)[^.!?\r\n]*[.!?]\*{0,2}/gim,
      "$1" + INCLUDED_FEES_NOTE,
    );
}

export function formatDishRecommendations(
  heading: string,
  choices: readonly DishRecommendation[],
  { intro = "", table = false }: { intro?: string; table?: boolean } = {},
) {
  const [first] = choices;
  if (!first) return "";
  const title = "### " + heading;
  if (table || choices.length > 1) {
    const rows = choices.map(({ dish, restaurant, total, eta }) => [dish, restaurant, "₹" + total, eta + " min"]);
    const comparison = formatReplyTable(["Dish", "Restaurant", "Total", "ETA"], rows, [2, 3]);
    return [title, intro, comparison, INCLUDED_FEES_NOTE].filter(Boolean).join("\n\n");
  }
  return [title, intro, "**" + first.dish + "**",
    [
      "- **Restaurant:** " + first.restaurant,
      "- **Total:** ₹" + first.total + " including delivery and tax",
      "- **Delivery:** About " + first.eta + " minutes",
    ].join("\n"),
  ].filter(Boolean).join("\n\n");
}

function tableCells(line: string): string[] {
  const cells = line.trim().split(/(?<!\\)\|/);
  if (cells.length === 1) return [];
  if (cells[0] === "") cells.shift();
  if (cells.at(-1) === "") cells.pop();
  return cells.map((cell) => cell.trim().replaceAll("\\|", "|"));
}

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
 * Parses the chat's text-only formatting without rendering raw HTML.
 */
export function parseStructuredBlocks(content: string): StructuredBlock[] {
  const blocks: StructuredBlock[] = [];
  const lines = normalizeGenieReply(content).trim().replace(/^\`\`\`(?:markdown|md)?\s*\r?\n([\s\S]*)\r?\n\`\`\`$/i, "$1")
    .replace(/\r\n/g, "\n").split("\n");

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

  for (let index = 0; index < lines.length; index++) {
    const rawLine = lines[index];
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushParagraph();
      flushList();
      continue;
    }

    const heading = trimmed.match(/^#{1,6}\s+(.+)$/);
    if (heading) {
      flushParagraph();
      flushList();
      blocks.push({ type: "heading", text: heading[1] });
      continue;
    }

    const headers = tableCells(trimmed);
    if (headers.length > 1 && headers.every(Boolean)) {
      const separators = tableCells(lines[index + 1] ?? "");
      if (separators.length === headers.length && separators.every((cell) => /^:?-{3,}:?$/.test(cell))) {
        const rows: string[][] = [];
        let cursor = index + 2;
        for (; cursor < lines.length; cursor++) {
          const cells = tableCells(lines[cursor]);
          if (cells.length !== headers.length) break;
          rows.push(cells);
        }
        if (rows.length) {
          flushParagraph();
          flushList();
          blocks.push({
            type: "table", headers, rows,
            alignments: separators.map((cell) => cell.endsWith(":") ? (cell.startsWith(":") ? "center" : "end") : "start"),
          });
          index = cursor - 1;
          continue;
        }
      }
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

    if (listType && /^ {2,}\S/.test(rawLine)) {
      listItems[listItems.length - 1] += " " + trimmed;
      continue;
    }
    flushList();
    paragraphBuffer.push(trimmed);
  }

  flushParagraph();
  flushList();
  return blocks;
}

export function genieReplyForSpeech(content: string) {
  const blocks = parseStructuredBlocks(content);
  const text = blocks.flatMap((block) => {
    if ("text" in block) return [block.text];
    if ("items" in block) return block.items;
    return block.rows.map((row) => row.map((cell, index) => block.headers[index] + ": " + cell).join(", ") + ".");
  }).join("\n");
  return text.replace(/[*#`]/g, "").replace(/₹/g, "rupees ");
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
