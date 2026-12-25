export interface CityCoordinates {
  lat: number;
  lng: number;
  defaultStreet: string;
}

export const CITY_COORDS: Record<string, CityCoordinates> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946, defaultStreet: "12th Main, Indiranagar, Bengaluru" },
  Mumbai: { lat: 19.076, lng: 72.8777, defaultStreet: "Linking Road, Bandra West, Mumbai" },
  Delhi: { lat: 28.6139, lng: 77.209, defaultStreet: "Connaught Place, New Delhi" },
  Hyderabad: { lat: 17.385, lng: 78.4867, defaultStreet: "Road No. 12, Banjara Hills, Hyderabad" },
  Chennai: { lat: 13.0827, lng: 80.2707, defaultStreet: "Cathedral Road, Gopalapuram, Chennai" },
  Pune: { lat: 18.5204, lng: 73.8567, defaultStreet: "FC Road, Shivajinagar, Pune" },
};

const CITY_ALIASES: Record<string, string> = {
  bangalore: "Bengaluru",
  bengaluru: "Bengaluru",
  mumbai: "Mumbai",
  bombay: "Mumbai",
  delhi: "Delhi",
  "new delhi": "Delhi",
  hyderabad: "Hyderabad",
  chennai: "Chennai",
  madras: "Chennai",
  pune: "Pune",
};

export function normalizeCity(city?: string | null): string {
  if (!city) return "Bengaluru";
  const key = city.trim().toLowerCase();
  return Object.hasOwn(CITY_ALIASES, key) ? CITY_ALIASES[key] : city.trim();
}

export function defaultCoordsForCity(city: string): CityCoordinates {
  const normalized = normalizeCity(city);
  return Object.hasOwn(CITY_COORDS, normalized) ? CITY_COORDS[normalized] : CITY_COORDS.Bengaluru;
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

export function getContextualMealBanner(city: string, now = new Date()): {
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
      cuisines: ["North Indian", "Biryani", "Chinese", "Seafood"],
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
