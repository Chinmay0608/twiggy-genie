import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { extractBearerOrCookieToken, hashPassword, signToken, verifyToken } from "./auth";
import { CommerceError } from "./commerce";
import { getStore, type TwiggyStore } from "./db";
import { defaultCoordsForCity, normalizeCity } from "./geo";
import { normalizeAllergenList, normalizeDiet } from "./guardrails";
import { generateRecoveryCodes } from "./password-recovery";
import type { DietType, UserAddress, UserProfile } from "./types";

export function jsonError(err: unknown, fallback = "Internal server error", logPrefix = "[api]") {
  if (err instanceof CommerceError) {
    return NextResponse.json({ error: err.message, code: err.code, ...err.details }, { status: err.status });
  }
  console.error(`${logPrefix} error:`, err);
  return NextResponse.json({ error: fallback }, { status: 500 });
}

export async function withAuth(
  req: Request,
  handler: (ctx: { user: UserProfile; store: TwiggyStore }) => Promise<Response>,
): Promise<Response> {
  const store = getStore();
  const user = await authenticateRequest(req, store);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return handler({ user, store });
}

export async function authenticateRequest(
  req: Request,
  store: TwiggyStore,
): Promise<UserProfile | null> {
  const token = extractBearerOrCookieToken(req);
  if (!token) return null;
  const session = verifyToken(token);
  if (!session) return null;
  const user = await store.getUserById(session.sub);
  return user && (user.sessionVersion ?? 0) === (session.version ?? 0) ? user : null;
}

export function publicUserView(user: UserProfile) {
  const { passwordHash, recoveryCodeHashes, ...safe } = user as UserProfile & Record<string, unknown>;
  delete safe.recoveryCodeHash;
  delete safe.passwordReset;
  delete safe.sessionVersion;
  delete safe.isMcpEvaluator;
  return {
    ...safe,
    isGuest: !passwordHash,
    recoveryCodesCount: Array.isArray(recoveryCodeHashes) ? recoveryCodeHashes.length : 0,
  };
}

export async function createEvalOrSignupUser(
  store: TwiggyStore,
  input: {
    email?: string;
    name?: string;
    password?: string;
    diet?: string;
    allergens?: string[];
    city?: string;
    budget?: number;
    street?: string;
    isEvalUser?: boolean;
    isMcpEvaluator?: boolean;
    needsPreferenceSetup?: boolean;
  },
): Promise<{ user: UserProfile; token: string; recoveryCodes: string[] }> {
  const id = `usr_${crypto.randomBytes(10).toString("hex")}`;
  const city = normalizeCity(input.city || "Bengaluru");
  const coords = defaultCoordsForCity(city);
  const diet: DietType = normalizeDiet(input.diet);
  const allergens = normalizeAllergenList(Array.isArray(input.allergens) ? input.allergens : []);
  const budget = typeof input.budget === "number" && input.budget > 0 ? Math.round(input.budget) : 500;
  const nowIso = new Date().toISOString();
  const recovery = input.password && !input.isEvalUser ? generateRecoveryCodes() : { codes: [], hashes: [] };

  const address: UserAddress = {
    label: "Home",
    street: input.street?.trim() || coords.defaultStreet,
    city,
    lat: coords.lat,
    lng: coords.lng,
  };

  const user: UserProfile = {
    id,
    email: (input.email || `${id}@eval.twiggy.local`).trim().toLowerCase(),
    name: input.name?.trim() || (input.isEvalUser ? "Eval User" : "Twiggy Foodie"),
    passwordHash: input.password ? hashPassword(input.password) : undefined,
    ...(recovery.hashes.length > 0 && { recoveryCodeHashes: recovery.hashes }),
    diet,
    allergens,
    city,
    budget,
    address,
    preferences: {
      favorite_cuisines: [],
      favorite_restaurants: [],
      recent_dish_ids: [],
    },
    isEvalUser: Boolean(input.isEvalUser),
    ...(input.isMcpEvaluator && { isMcpEvaluator: true }),
    ...(input.needsPreferenceSetup && { needsPreferenceSetup: true }),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await store.createUser(user);
  const token = signToken(user.id);
  return { user, token, recoveryCodes: recovery.codes };
}
