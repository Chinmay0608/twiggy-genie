import crypto from "node:crypto";

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

function getAuthSecret(): string {
  return (
    process.env.AUTH_SECRET ||
    process.env.MONGODB_URI ||
    "twiggy-genie-local-dev-secret-change-in-prod"
  );
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(":");
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

interface TokenPayload {
  sub: string;
  iat: number;
  exp: number;
  version?: number;
}

function signHmacToken(prefix: string, payload: TokenPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", getAuthSecret()).update(encoded).digest("base64url");
  return `${prefix}${encoded}.${sig}`;
}

function verifyHmacToken(prefix: string, token: string): TokenPayload | null {
  if (!token || !token.startsWith(prefix)) return null;
  const body = token.slice(prefix.length);
  const dotIdx = body.indexOf(".");
  if (dotIdx <= 0) return null;
  const encoded = body.slice(0, dotIdx);
  const providedSig = body.slice(dotIdx + 1);
  const expectedSig = crypto.createHmac("sha256", getAuthSecret()).update(encoded).digest("base64url");
  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as TokenPayload;
    if (!payload.sub || typeof payload.exp !== "number") return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function signToken(userId: string, version = 0, ttlSeconds = SESSION_TTL_SECONDS): string {
  const now = Math.floor(Date.now() / 1000);
  return signHmacToken("tg_", { sub: userId, iat: now, exp: now + ttlSeconds, version });
}

export function verifyToken(token: string): TokenPayload | null {
  return verifyHmacToken("tg_", token);
}

export function extractBearerOrCookieToken(req: Request): string | null {
  const authHeader = req.headers.get("authorization") || req.headers.get("Authorization");
  if (authHeader) {
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (match?.[1]) return match[1].trim();
  }

  const cookieHeader = req.headers.get("cookie") || "";
  for (const part of cookieHeader.split(";")) {
    const [rawKey, ...rest] = part.trim().split("=");
    if (rawKey === "twiggy_token" && rest.length > 0) {
      return decodeURIComponent(rest.join("="));
    }
  }
  return null;
}

export function computeCartHash(
  restaurantId: string | null,
  items: Array<{ dish_id: string; quantity: number }>,
  subtotal: number,
): string {
  const canonical = JSON.stringify({
    restaurantId: restaurantId ?? "",
    subtotal,
    items: [...items]
      .map((i) => ({ dish_id: i.dish_id, quantity: i.quantity }))
      .sort((a, b) => a.dish_id.localeCompare(b.dish_id)),
  });
  return crypto.createHash("sha256").update(canonical).digest("hex").slice(0, 24);
}
