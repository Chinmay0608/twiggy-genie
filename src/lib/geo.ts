export interface CityCoordinates {
  lat: number;
  lng: number;
  defaultStreet: string;
}

export interface NeighborhoodPreset {
  area: string;
  street: string;
  lat: number;
  lng: number;
}

export const CITY_COORDS: Record<string, CityCoordinates> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946, defaultStreet: "12th Main, Indiranagar, Bengaluru" },
  Mumbai: { lat: 19.076, lng: 72.8777, defaultStreet: "Linking Road, Bandra West, Mumbai" },
  Delhi: { lat: 28.6139, lng: 77.209, defaultStreet: "Connaught Place, New Delhi" },
  Hyderabad: { lat: 17.385, lng: 78.4867, defaultStreet: "Road No. 12, Banjara Hills, Hyderabad" },
  Chennai: { lat: 13.0827, lng: 80.2707, defaultStreet: "Cathedral Road, Gopalapuram, Chennai" },
  Pune: { lat: 18.5204, lng: 73.8567, defaultStreet: "FC Road, Shivajinagar, Pune" },
};

export const CITY_NEIGHBORHOODS: Record<string, NeighborhoodPreset[]> = {
  Bengaluru: [
    { area: "Indiranagar", street: "12th Main, Indiranagar, Bengaluru", lat: 12.9716, lng: 77.5946 },
    { area: "Koramangala", street: "80 Feet Road, Koramangala 4th Block, Bengaluru", lat: 12.9352, lng: 77.6245 },
    { area: "Whitefield", street: "ITPL Main Road, Whitefield, Bengaluru", lat: 12.9698, lng: 77.7499 },
    { area: "Jayanagar", street: "11th Main, Jayanagar 4th Block, Bengaluru", lat: 12.9299, lng: 77.5838 },
  ],
  Mumbai: [
    { area: "Bandra West", street: "Linking Road, Bandra West, Mumbai", lat: 19.0596, lng: 72.8295 },
    { area: "Andheri West", street: "Lokhandwala Complex, Andheri West, Mumbai", lat: 19.1364, lng: 72.8296 },
    { area: "Powai", street: "Hiranandani Gardens, Powai, Mumbai", lat: 19.1176, lng: 72.906 },
    { area: "Lower Parel", street: "Senapati Bapat Marg, Lower Parel, Mumbai", lat: 19.0005, lng: 72.8301 },
  ],
  Delhi: [
    { area: "Connaught Place", street: "Connaught Place, New Delhi", lat: 28.6315, lng: 77.2167 },
    { area: "Hauz Khas", street: "Hauz Khas Village, New Delhi", lat: 28.5494, lng: 77.2001 },
    { area: "Saket", street: "Press Enclave Marg, Saket, New Delhi", lat: 28.5245, lng: 77.2066 },
    { area: "Rajouri Garden", street: "Main Market, Rajouri Garden, New Delhi", lat: 28.6421, lng: 77.116 },
  ],
  Hyderabad: [
    { area: "Banjara Hills", street: "Road No. 12, Banjara Hills, Hyderabad", lat: 17.4126, lng: 78.4398 },
    { area: "Jubilee Hills", street: "Road No. 36, Jubilee Hills, Hyderabad", lat: 17.4319, lng: 78.4071 },
    { area: "Madhapur", street: "HITEC City Main Road, Madhapur, Hyderabad", lat: 17.4483, lng: 78.3915 },
    { area: "Gachibowli", street: "Financial District, Gachibowli, Hyderabad", lat: 17.4401, lng: 78.3489 },
  ],
  Chennai: [
    { area: "Gopalapuram", street: "Cathedral Road, Gopalapuram, Chennai", lat: 13.0493, lng: 80.2569 },
    { area: "T. Nagar", street: "Usman Road, T. Nagar, Chennai", lat: 13.0418, lng: 80.2341 },
    { area: "Adyar", street: "Sardar Patel Road, Adyar, Chennai", lat: 13.0012, lng: 80.2565 },
    { area: "Anna Nagar", street: "2nd Avenue, Anna Nagar, Chennai", lat: 13.085, lng: 80.2101 },
  ],
  Pune: [
    { area: "Shivajinagar", street: "FC Road, Shivajinagar, Pune", lat: 18.5226, lng: 73.8414 },
    { area: "Koregaon Park", street: "North Main Road, Koregaon Park, Pune", lat: 18.5362, lng: 73.8939 },
    { area: "Kothrud", street: "Paud Road, Kothrud, Pune", lat: 18.5074, lng: 73.8077 },
    { area: "Viman Nagar", street: "Datta Mandir Chowk, Viman Nagar, Pune", lat: 18.5679, lng: 73.9143 },
  ],
};

const CITY_ALIASES: Record<string, string> = {
  bangalore: "Bengaluru",
  bengaluru: "Bengaluru",
  "bengaluru urban": "Bengaluru",
  mumbai: "Mumbai",
  bombay: "Mumbai",
  "mumbai suburban": "Mumbai",
  "navi mumbai": "Mumbai",
  thane: "Mumbai",
  delhi: "Delhi",
  "new delhi": "Delhi",
  gurugram: "Delhi",
  gurgaon: "Delhi",
  noida: "Delhi",
  faridabad: "Delhi",
  ghaziabad: "Delhi",
  hyderabad: "Hyderabad",
  secunderabad: "Hyderabad",
  rangareddy: "Hyderabad",
  chennai: "Chennai",
  madras: "Chennai",
  pune: "Pune",
  "pimpri-chinchwad": "Pune",
  pcmc: "Pune",
};

export function normalizeCity(city?: string | null): string {
  if (!city) return "Bengaluru";
  const key = city.trim().toLowerCase();
  return Object.hasOwn(CITY_ALIASES, key) ? CITY_ALIASES[key] : city.trim();
}

export function isSupportedCity(city?: string | null): boolean {
  const normalized = normalizeCity(city);
  return Object.hasOwn(CITY_COORDS, normalized);
}

export function defaultCoordsForCity(city: string): CityCoordinates {
  const normalized = normalizeCity(city);
  return Object.hasOwn(CITY_COORDS, normalized) ? CITY_COORDS[normalized] : CITY_COORDS.Bengaluru;
}

export function nearestSupportedCity(
  lat: number,
  lng: number,
): { city: string; distance_km: number; coords: CityCoordinates } {
  let bestCity = "Bengaluru";
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const [city, coords] of Object.entries(CITY_COORDS)) {
    const distance = haversineKm(lat, lng, coords.lat, coords.lng);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestCity = city;
    }
  }
  return {
    city: bestCity,
    distance_km: bestDistance,
    coords: CITY_COORDS[bestCity],
  };
}

export interface ReverseGeocodedParts {
  house_number?: string;
  road?: string;
  neighbourhood?: string;
  suburb?: string;
  city_district?: string;
  city?: string;
  town?: string;
  village?: string;
  county?: string;
  state_district?: string;
  state?: string;
  postcode?: string;
}

export function formatDetectedAddress(parts: ReverseGeocodedParts | undefined, fallbackCity: string): {
  rawCity: string;
  street: string;
} {
  if (!parts) {
    return { rawCity: "", street: "" };
  }
  const rawCity =
    parts.city ||
    parts.town ||
    parts.village ||
    parts.city_district ||
    parts.state_district ||
    parts.county ||
    "";
  const locality = parts.neighbourhood || parts.suburb || parts.city_district || "";
  const roadLine = [parts.house_number, parts.road].filter(Boolean).join(" ").trim();
  const segments = [roadLine, locality, rawCity || fallbackCity]
    .map((item) => item.trim())
    .filter(Boolean);
  const deduped: string[] = [];
  for (const seg of segments) {
    if (!deduped.some((existing) => existing.toLowerCase() === seg.toLowerCase())) {
      deduped.push(seg);
    }
  }
  return {
    rawCity: rawCity.trim(),
    street: deduped.join(", ").slice(0, 200),
  };
}

export function resolveDetectedLocation(input: {
  lat: number;
  lng: number;
  address?: ReverseGeocodedParts;
  displayName?: string;
}): {
  city: string;
  street: string;
  lat: number;
  lng: number;
  detected_area: string;
  snapped_to_nearest: boolean;
  distance_from_hub_km: number;
} {
  const nearest = nearestSupportedCity(input.lat, input.lng);
  const formatted = formatDetectedAddress(input.address, nearest.city);
  const mappedCity = formatted.rawCity ? normalizeCity(formatted.rawCity) : "";
  const matchesHub = Boolean(mappedCity && Object.hasOwn(CITY_COORDS, mappedCity) && nearest.distance_km <= 80);

  if (matchesHub) {
    const hub = CITY_COORDS[mappedCity];
    return {
      city: mappedCity,
      street: formatted.street || hub.defaultStreet,
      lat: Number(input.lat.toFixed(6)),
      lng: Number(input.lng.toFixed(6)),
      detected_area: formatted.street || mappedCity,
      snapped_to_nearest: false,
      distance_from_hub_km: haversineKm(input.lat, input.lng, hub.lat, hub.lng),
    };
  }

  const fallbackArea =
    formatted.street ||
    input.displayName?.split(",").slice(0, 3).join(",").trim() ||
    `${input.lat.toFixed(4)}, ${input.lng.toFixed(4)}`;

  // Within metro outskirts (<= 60 km), preserve actual coordinates and street while binding to nearest service city
  if (nearest.distance_km <= 60) {
    return {
      city: nearest.city,
      street: formatted.street || nearest.coords.defaultStreet,
      lat: Number(input.lat.toFixed(6)),
      lng: Number(input.lng.toFixed(6)),
      detected_area: fallbackArea,
      snapped_to_nearest: true,
      distance_from_hub_km: nearest.distance_km,
    };
  }

  return {
    city: nearest.city,
    street: nearest.coords.defaultStreet,
    lat: nearest.coords.lat,
    lng: nearest.coords.lng,
    detected_area: fallbackArea,
    snapped_to_nearest: true,
    distance_from_hub_km: nearest.distance_km,
  };
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(2));
}

export function computeDeliveryEta(
  prepMinutes: number,
  restLat: number,
  restLng: number,
  userLat: number,
  userLng: number,
): { distance_km: number; travel_minutes: number; eta_minutes: number } {
  const distance_km = haversineKm(restLat, restLng, userLat, userLng);
  // Typical Indian metro scooter speed (~18 km/h effective in traffic) + 4 min pickup/handoff
  const travel_minutes = Math.max(8, Math.min(45, Math.round(distance_km * 2.5 + 4)));
  const eta_minutes = prepMinutes + travel_minutes;
  return { distance_km, travel_minutes, eta_minutes };
}

export function getContextualMealBanner(
  city: string,
  now = new Date(),
  prefs?: { diet?: string; allergens?: string[] },
): {
  slot: string;
  headline: string;
  cuisines: string[];
  weatherNote: string;
} {
  // Compute IST hour cleanly regardless of server timezone
  const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
  const hour = new Date(istMs).getUTCHours();
  const normCity = normalizeCity(city);
  const coastal = normCity === "Mumbai" || normCity === "Chennai";
  const allowSeafood =
    (!prefs?.diet || prefs.diet === "nonveg") &&
    !(prefs?.allergens ?? []).some((item) => /shellfish|seafood|prawn|crab|shrimp/i.test(item));

  if (hour >= 6 && hour < 11) {
    return {
      slot: "Morning Breakfast",
      headline: `Fresh morning picks in ${normCity}`,
      cuisines: ["South Indian", "Healthy"],
      weatherNote: coastal ? "Warm & humid morning — light idli/dosa picks" : "Crisp morning — hot South Indian breakfast",
    };
  }
  if (hour >= 11 && hour < 16) {
    return {
      slot: "Lunch Rush",
      headline: `Quick lunch bowls & biryanis in ${normCity}`,
      cuisines: ["Biryani", "North Indian", "Healthy"],
      weatherNote: "Midday warmth — quick 25–35 min lunch combos",
    };
  }
  if (hour >= 16 && hour < 19) {
    return {
      slot: "Evening Chai Time",
      headline: `Evening snacks & street food in ${normCity}`,
      cuisines: ["Street Food", "South Indian", "Desserts"],
      weatherNote: coastal ? "Breezy evening — crispy chaat & snacks" : "Evening cravings — hot street food & chaat",
    };
  }
  if (hour >= 19 && hour < 23) {
    return {
      slot: "Dinner Time",
      headline: `Comforting dinners in ${normCity}`,
      cuisines: allowSeafood ? ["North Indian", "Biryani", "Chinese", "Seafood"] : ["North Indian", "Biryani", "Chinese"],
      weatherNote: "Cooler evening — rich curries, biryani & Chinese",
    };
  }
  return {
    slot: "Late Night",
    headline: `Midnight desserts & quick bites in ${normCity}`,
    cuisines: ["Desserts", "Biryani", "Street Food"],
    weatherNote: "Late night — sweet cravings & quick prep picks",
  };
}
