const HINGLISH = /\b(?:bhai|yaar|kya|kuch|bhejo|bhej\s+do|dilao|chahiye|batao|dikhao|ke\s+andar|ke\s+liye|rupaye|wala|mat\s+karo|kar\s+do|mirchi|teekha|tikha|bina|kitna)\b/i;
const HINDI_NUMBERS: Record<string, string> = {
  ek: "1", do: "2", teen: "3", tin: "3", char: "4", chaar: "4", paanch: "5", panch: "5", chhe: "6",
};

export function normalizeHinglishRequest(text: string): string {
  if (!HINGLISH.test(text)) return text;
  const asking = /\b(?:kya|kitna|kitni|kitne|kaunsa|kaun\s+sa|batao|dikhao|suggest)\b/i.test(text) ||
    /\b(?:mat\s+(?:bhejo|karo|karna)|order\s+mat|nahi\s+(?:bhejo|chahiye))\b/i.test(text);
  const requesting = /\b(?:bhejo|bhej\s+do|dilao|chahiye|mangwa\s+do)\b/i.test(text);
  const result = text
    .replace(/\b(?:bhai|yaar|genie ji)[,\s]+/gi, "")
    .replace(/(?:₹\s*)?(\d[\d,]*)\s*(?:rupaye|rs\.?|rupees?)?\s*ke\s+andar\b/gi, "under ₹$1")
    .replace(/\b(\d+)\s*(?:minutes?|mins?|minute|min)\s*(?:mein|me|ke andar)\b/gi, "within $1 minutes")
    .replace(/\b(ek|do|teen|tin|cha{1,2}r|paa?nch|chhe|\d+)\s+(?:log(?:on)?|logo)(?:\s+ke\s+liye)?\b/gi,
      (_, count: string) => "for " + (HINDI_NUMBERS[count.toLowerCase()] ?? count) + " people")
    .replace(/\b(ek|do|teen|tin|cha{1,2}r|paa?nch|chhe)\s+(?=(?:masala\s+)?dosa|(?:veg\s+|paneer\s+)?biryani|idli|thali|vada)/gi,
      (_, count: string) => HINDI_NUMBERS[count.toLowerCase()] + " ")
    .replace(/\b(?:kuch|koi)\b/gi, "something")
    .replace(/\bkhana\b/gi, "food")
    .replace(/\b(?:teekha|tikha)\b/gi, "spicy")
    .replace(/\b(?:kam\s+mirchi|mirchi\s+kam)\b/gi, "mild")
    .replace(/\bbina\s+/gi, "without ")
    .replace(/\bkaafi\b/gi, "enough")
    .replace(/\b(?:kya\s+)?(?:yeh|ye)\b/gi, "is this")
    .replace(/\b(?:kitna|kitne|kitni)\b/gi, "how much")
    .replace(/\b(?:bhejo|bhej\s+do|dilao|chahiye|mangwa\s+do|batao|dikhao|wala)\b/gi, "")
    .trim();
  if (/\b(?:mat\s+(?:bhejo|karo|karna)|order\s+mat|nahi\s+(?:bhejo|chahiye))\b/i.test(text)) return "do not order";
  if (asking) return /^(?:is this|how much)\b/i.test(result) ? result : "suggest " + result;
  return requesting ? "order " + result : result;
}
