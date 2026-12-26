import { NextResponse } from "next/server";
import { CommerceError, getMenu } from "@/lib/commerce";
import { getStore } from "@/lib/db";
import { defaultCoordsForCity } from "@/lib/geo";
import { authenticateRequest } from "@/lib/request-auth";
import type { UserProfile } from "@/lib/types";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const store = getStore();
    const authUser = await authenticateRequest(req, store);
    const { searchParams } = new URL(req.url);
    const withinBudget = searchParams.get("within_budget") === "true";
    if (!authUser && (withinBudget || req.headers.has("authorization"))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const city = authUser?.city ?? "Bengaluru";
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

    const menu = await getMenu(store, effectiveUser, {
      restaurant_id: decodeURIComponent(id),
      query: searchParams.get("query") || undefined,
      max_price: num("max_price"),
      max_total: withinBudget ? authUser?.budget : undefined,
      min_spice: num("min_spice"),
      max_spice: num("max_spice"),
      max_eta_minutes: num("max_eta_minutes"),
    });

    return NextResponse.json(menu);
  } catch (err) {
    if (err instanceof CommerceError) {
      return NextResponse.json({ error: err.message, code: err.code, ...err.details }, { status: err.status });
    }
    console.error("[api/restaurants/menu] error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
