import crypto from "node:crypto";
import { extractBearerOrCookieToken, hashPassword, signToken, verifyToken } from "./auth";
import type { TwiggyStore } from "./db";
import { defaultCoordsForCity, normalizeCity } from "./geo";
import { normalizeAllergenList, normalizeDiet } from "./guardrails";
import type { DietType, UserAddress, UserProfile } from "./types";

export async function authenticateRequest(
  req: Request,
  store: TwiggyStore,
): Promise<UserProfile | null> {
  const token = extractBearerOrCookieToken(req);
  if (!token) return null;
  const userId = verifyToken(token);
  if (!userId) return null;
  return store.getUserById(userId);
}

export function publicUserView(user: UserProfile) {
  const { passwordHash: _pw, ...rest } = user;
  return rest;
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
  },
): Promise<{ user: UserProfile; token: string }> {
  const id = `usr_${crypto.randomBytes(10).toString("hex")}`;
  const city = normalizeCity(input.city || "Bengaluru");
  const coords = defaultCoordsForCity(city);
  const diet: DietType = normalizeDiet(input.diet);
  const allergens = normalizeAllergenList(Array.isArray(input.allergens) ? input.allergens : []);
  const budget = typeof input.budget === "number" && input.budget > 0 ? Math.round(input.budget) : 500;
  const nowIso = new Date().toISOString();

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
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await store.createUser(user);
  const token = signToken(user.id);
  return { user, token };
}
