import { NextResponse } from "next/server";
import { z } from "zod";
import { getStore } from "@/lib/db";
import { defaultCoordsForCity, getContextualMealBanner, haversineKm, normalizeCity } from "@/lib/geo";
import { normalizeAllergenList } from "@/lib/guardrails";
import { authenticateRequest, publicUserView } from "@/lib/request-auth";

const UpdateProfileSchema = z
  .object({
    name: z.string().min(1).max(80).optional(),
    diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
    allergens: z.array(z.string()).optional(),
    city: z.string().min(1).optional(),
    street: z.string().min(1).max(200).optional(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    budget: z.number().positive().optional(),
    completeSetup: z.literal(true).optional(),
  })
  .refine((data) => (data.lat === undefined) === (data.lng === undefined), {
    message: "lat and lng must be provided together",
  });

export async function GET(req: Request) {
  const store = getStore();
  const user = await authenticateRequest(req, store);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({
    user: publicUserView(user),
    meal_context: getContextualMealBanner(user.city, new Date(), user),
  });
}

export async function PATCH(req: Request) {
  const store = getStore();
  const user = await authenticateRequest(req, store);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const raw = await req.json().catch(() => null);
  const parsed = UpdateProfileSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid profile update", issues: parsed.error.issues }, { status: 400 });
  }

  const nextCity = parsed.data.city ? normalizeCity(parsed.data.city) : user.city;
  const coords = defaultCoordsForCity(nextCity);
  const hasExplicitCoords =
    parsed.data.lat !== undefined &&
    parsed.data.lng !== undefined &&
    haversineKm(parsed.data.lat, parsed.data.lng, coords.lat, coords.lng) <= 80;

  const nextAddress = {
    ...user.address,
    city: nextCity,
    lat: hasExplicitCoords ? Number(parsed.data.lat!.toFixed(6)) : parsed.data.city ? coords.lat : user.address.lat,
    lng: hasExplicitCoords ? Number(parsed.data.lng!.toFixed(6)) : parsed.data.city ? coords.lng : user.address.lng,
    street: parsed.data.street ?? (parsed.data.city ? coords.defaultStreet : user.address.street),
  };

  const updated = await store.updateUser(user.id, {
    ...(parsed.data.name ? { name: parsed.data.name } : {}),
    ...(parsed.data.diet ? { diet: parsed.data.diet } : {}),
    ...(parsed.data.allergens !== undefined ? { allergens: normalizeAllergenList(parsed.data.allergens) } : {}),
    ...(parsed.data.budget !== undefined ? { budget: Math.round(parsed.data.budget) } : {}),
    city: nextCity,
    address: nextAddress,
    ...(parsed.data.completeSetup && { needsPreferenceSetup: false }),
  });

  return NextResponse.json({
    user: publicUserView(updated!),
    meal_context: getContextualMealBanner(updated!.city, new Date(), updated!),
  });
}
