import crypto from "node:crypto";
import { hashPassword } from "./auth";
import type { TwiggyStore } from "./db";

export const RECOVERY_CODE_COUNT = 3;

// Unambiguous 32-character alphabet (no 0/O/1/I): 28 chars = 140 bits of randomness per code (>= 128 bits).
const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_CHAR_COUNT = 28;
const CODE_GROUP_SIZE = 4;

export const RECOVERY_WINDOW_MS = 15 * 60 * 1000;
export const RECOVERY_MAX_ATTEMPTS_PER_ACCOUNT = 5;
export const RECOVERY_MAX_ATTEMPTS_PER_IP = 15;

export const INVALID_RECOVERY_MESSAGE = "Email or recovery code is incorrect.";
export const RECOVERY_RATE_LIMIT_MESSAGE = "Too many password reset attempts. Please try again later.";

function formatCode(raw: string): string {
  const groups: string[] = [];
  for (let i = 0; i < raw.length; i += CODE_GROUP_SIZE) {
    groups.push(raw.slice(i, i + CODE_GROUP_SIZE));
  }
  return groups.join("-");
}

export function generateSingleRecoveryCode(): string {
  const bytes = crypto.randomBytes(CODE_CHAR_COUNT);
  let raw = "";
  for (let i = 0; i < CODE_CHAR_COUNT; i++) {
    raw += RECOVERY_ALPHABET[bytes[i] & 31];
  }
  return formatCode(raw);
}

export function normalizeRecoveryCode(code: string): string {
  return code.trim().toUpperCase().replace(/[\s-]+/g, "");
}

export function hashRecoveryCode(code: string): string {
  const normalized = normalizeRecoveryCode(code);
  return crypto
    .createHash("sha256")
    .update(`twiggy-recovery-v1:${normalized}`)
    .digest("hex");
}

export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): {
  codes: string[];
  hashes: string[];
} {
  const codes: string[] = [];
  const hashes: string[] = [];
  const seen = new Set<string>();

  while (codes.length < count) {
    const code = generateSingleRecoveryCode();
    const hash = hashRecoveryCode(code);
    if (seen.has(hash)) continue;
    seen.add(hash);
    codes.push(code);
    hashes.push(hash);
  }
  return { codes, hashes };
}

export function extractClientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 128);
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 128);
  const cfIp = req.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp.slice(0, 128);
  return "unknown";
}

export async function attemptPasswordResetWithRecoveryCode(
  store: TwiggyStore,
  input: { email: string; recoveryCode: string; password: string; clientIp: string; now?: number },
): Promise<
  | { ok: true; userId: string }
  | { ok: false; status: 401; error: string }
  | { ok: false; status: 429; error: string; retryAfterSec: number }
> {
  const now = input.now ?? Date.now();
  const normalizedEmail = input.email.trim().toLowerCase();

  const limit = await store.checkAndRecordRecoveryAttempts(
    [
      { key: `ip:${input.clientIp}`, maxAttempts: RECOVERY_MAX_ATTEMPTS_PER_IP },
      { key: `acct:${normalizedEmail}`, maxAttempts: RECOVERY_MAX_ATTEMPTS_PER_ACCOUNT },
    ],
    RECOVERY_WINDOW_MS,
    now,
  );
  if (!limit.allowed) {
    return {
      ok: false,
      status: 429,
      error: RECOVERY_RATE_LIMIT_MESSAGE,
      retryAfterSec: limit.retryAfterSec,
    };
  }

  const normalizedCode = normalizeRecoveryCode(input.recoveryCode);
  if (!normalizedCode) {
    return { ok: false, status: 401, error: INVALID_RECOVERY_MESSAGE };
  }

  const codeHash = hashRecoveryCode(normalizedCode);
  const passwordHash = hashPassword(input.password);
  const result = await store.consumeRecoveryCodeAndResetPassword(
    normalizedEmail,
    codeHash,
    passwordHash,
    now,
  );

  if (!result.ok) {
    return { ok: false, status: 401, error: INVALID_RECOVERY_MESSAGE };
  }

  return result;
}
