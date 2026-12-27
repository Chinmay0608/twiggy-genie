import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveDetectedLocation, type ReverseGeocodedParts } from "@/lib/geo";

const coordinate = z.string().trim().min(1).pipe(z.coerce.number());

const CoordsSchema = z.object({
  lat: coordinate.pipe(z.number().min(-90).max(90)),
  lng: coordinate.pipe(z.number().min(-180).max(180)),
});

interface NominatimResponse {
  display_name?: string;
  address?: ReverseGeocodedParts;
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const parsed = CoordsSchema.safeParse({
    lat: searchParams.get("lat"),
    lng: searchParams.get("lng"),
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Valid lat and lng coordinates are required", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const { lat, lng } = parsed.data;
  let nominatim: NominatimResponse | null = null;

  try {
    const endpoint = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      lat,
    )}&lon=${encodeURIComponent(lng)}&zoom=18&addressdetails=1`;
    const res = await fetch(endpoint, {
      headers: {
        "User-Agent": "TwiggyGenie/1.0 (https://github.com/Chinmay0608/twiggy-genie)",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(4500),
      cache: "no-store",
    });
    if (res.ok) {
      nominatim = (await res.json()) as NominatimResponse;
    }
  } catch {
    // Graceful fallback to coordinate-only nearest hub resolution
  }

  const resolved = resolveDetectedLocation({
    lat,
    lng,
    address: nominatim?.address,
    displayName: nominatim?.display_name,
  });

  return NextResponse.json({
    ...resolved,
    source: nominatim?.address ? "nominatim" : "coordinates-fallback",
  });
}
