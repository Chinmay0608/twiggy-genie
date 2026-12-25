import { createHash, randomBytes } from "node:crypto";
import { hashPassword } from "./auth";
import type { TwiggyStore } from "./db";

const cooldownMs = 60_000;
const resetLifetimeMs = 30 * 60_000;

function digest(secret: string) {
  return createHash("sha256").update(secret).digest("hex");
}

export function recoveryEmailConfig() {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.PASSWORD_RESET_FROM_EMAIL?.trim();
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (!apiKey || !from || !appUrl) return null;
  try {
    const origin = new URL(appUrl);
    if (origin.protocol !== "https:" && !(origin.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(origin.hostname))) return null;
    return { apiKey, from, origin: origin.origin };
  } catch {
    return null;
  }
}

export async function requestPasswordReset(
  store: TwiggyStore,
  email: string,
  config: NonNullable<ReturnType<typeof recoveryEmailConfig>>,
) {
  const user = await store.getUserByEmail(email.trim());
  if (!user?.passwordHash) return;

  const now = Date.now();
  const secret = randomBytes(32).toString("base64url");
  const tokenHash = digest(secret);
  const accepted = await store.setPasswordReset(user.id, {
    tokenHash, requestedAt: now, expiresAt: now + resetLifetimeMs,
  }, now - cooldownMs);
  if (!accepted) return;

  const link = new URL("/reset-password", config.origin);
  link.hash = "token=" + user.id + "." + secret;
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + config.apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: config.from, to: [user.email], subject: "Reset your Twiggy Genie password",
        text: "Open this link to set a new password. It expires in 30 minutes.\n\n" + link.href +
          "\n\nIf you did not request this, you can ignore this email.",
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error("Recovery email could not be delivered");
  } catch (error) {
    await store.clearPasswordReset(user.id, tokenHash);
    throw error;
  }
}

export async function resetPassword(store: TwiggyStore, token: string, password: string) {
  const match = /^(usr_[a-f0-9]{20})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!match) return false;
  const [, id, secret] = match;
  const tokenHash = digest(secret);
  const user = await store.getUserById(id);
  if (user?.passwordReset?.tokenHash !== tokenHash || user.passwordReset.expiresAt <= Date.now()) return false;
  return store.consumePasswordReset(id, tokenHash, hashPassword(password), Date.now());
}
