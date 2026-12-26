import { NextResponse } from "next/server";
import { CommerceError, searchRestaurants } from "@/lib/commerce";
import { getStore } from "@/lib/db";
import { defaultCoordsForCity, normalizeCity } from "@/lib/geo";
import { authenticateRequest } from "@/lib/request-auth";
import type { UserProfile } from "@/lib/types";

function errorResponse(err: unknown) {
  if (err instanceof CommerceError) {
    return NextResponse.json({ error: err.message, code: err.code, ...err.details }, { status: err.status });
  }
  console.error("[api/restaurants] error:", err);
  return NextResponse.json({ error: "Internal server error" }, { status: 500 });
}

export async function GET(req: Request) {
  try {
    const store = getStore();
    const authUser = await authenticateRequest(req, store);
    const { searchParams } = new URL(req.url);
    const withinBudget = searchParams.get("within_budget") === "true";
    if (!authUser && (withinBudget || req.headers.has("authorization"))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const city = normalizeCity(searchParams.get("city") || authUser?.city || "Bengaluru");
    const coords = defaultCoordsForCity(city);

    const effectiveUser: UserProfile = authUser ?? {
      id: "guest",
      email: "guest@twiggy.local",
      name: "Guest",
      diet: "nonveg",
      allergens: [],
      city,
      budget: 1000,
      address: { label: "Guest", street: coords.defaultStreet, city, lat: coords.lat, lng: coords.lng },
      preferences: { favorite_cuisines: [], favorite_restaurants: [], recent_dish_ids: [] },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const num = (k: string) => {
      const v = searchParams.get(k);
      return v !== null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined;
    };

    const rawSort = searchParams.get("sort_by");
    const sort_by = rawSort === "eta" || rawSort === "distance" || rawSort === "rating" ? rawSort : undefined;

    const data = await searchRestaurants(store, effectiveUser, {
      city,
      cuisine: searchParams.get("cuisine") || undefined,
      query: searchParams.get("query") || undefined,
      max_price: num("max_price"),
      max_total: withinBudget ? authUser?.budget : undefined,
      max_eta_minutes: num("max_eta_minutes"),
      min_rating: num("min_rating"),
      min_spice: num("min_spice"),
      max_spice: num("max_spice"),
      veg_only: searchParams.get("veg_only") === "true",
      jain_only: searchParams.get("jain_only") === "true",
      open_only: searchParams.get("open_only") === "true",
      sort_by,
      limit: num("limit"),
      include_available_dishes: true,
    });

    return NextResponse.json(data);
  } catch (err) {
    return errorResponse(err);
  }
}
