import type { DietType, Dish, Restaurant, SanitizedRestaurant, UserProfile } from "./types";

export const HIGH_VALUE_THRESHOLD_INR = 2000;

const ALLERGEN_ALIASES: Record<string, string> = {
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  tree_nut: "tree_nut",
  treenut: "tree_nut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  nut: "tree_nut",
  nuts: "tree_nut",
  cashew: "tree_nut",
  almond: "tree_nut",
  walnut: "tree_nut",
  pistachio: "tree_nut",
  dairy: "dairy",
  milk: "dairy",
  lactose: "dairy",
  butter: "dairy",
  ghee: "dairy",
  cheese: "dairy",
  paneer: "dairy",
  gluten: "gluten",
  wheat: "gluten",
  soy: "soy",
  soya: "soy",
  soybean: "soy",
  egg: "egg",
  eggs: "egg",
  shellfish: "shellfish",
  "shell fish": "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
  seafood: "shellfish",
};

export function normalizeAllergen(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[_-]+/g, " ");
  if (Object.hasOwn(ALLERGEN_ALIASES, cleaned)) return ALLERGEN_ALIASES[cleaned];
  const underscored = raw.trim().toLowerCase();
  return Object.hasOwn(ALLERGEN_ALIASES, underscored) ? ALLERGEN_ALIASES[underscored] : underscored;
}

export function normalizeAllergenList(allergens: string[] = []): string[] {
  return [...new Set(allergens.map(normalizeAllergen).filter(Boolean))];
}

export function normalizeDiet(raw?: string | null): DietType {
  const value = (raw ?? "veg").trim().toLowerCase();
  if (value === "jain") return "jain";
  if (value === "eggetarian" || value === "egg") return "eggetarian";
  if (value === "nonveg" || value === "non-veg" || value === "non_veg") return "nonveg";
  return "veg";
}

export function restaurantMatchesPreferences(
  restaurant: Pick<Restaurant, "cuisine">,
  profile: Pick<UserProfile, "diet" | "allergens">,
) {
  return restaurant.cuisine.trim().toLowerCase() !== "seafood" ||
    (normalizeDiet(profile.diet) === "nonveg" && !normalizeAllergenList(profile.allergens).includes("shellfish"));
}

export interface SafetyVerdict {
  allowed: boolean;
  code?: "DIET_VIOLATION" | "ALLERGEN_CONFLICT" | "RESTAURANT_CLOSED";
  reason?: string;
  matchedAllergens?: string[];
}

export function checkDietSafety(diet: DietType, dish: Dish): SafetyVerdict {
  const d = normalizeDiet(diet);
  if (d === "jain") {
    if (!dish.jain_friendly || dish.veg_type !== "veg") {
      return {
        allowed: false,
        code: "DIET_VIOLATION",
        reason: `Dish "${dish.name}" (${dish.id}) is not Jain-friendly (veg_type=${dish.veg_type}, jain_friendly=${dish.jain_friendly}).`,
      };
    }
    return { allowed: true };
  }
  if (d === "veg") {
    if (dish.veg_type !== "veg") {
      return {
        allowed: false,
        code: "DIET_VIOLATION",
        reason: `Dish "${dish.name}" (${dish.id}) violates vegetarian diet (veg_type=${dish.veg_type}).`,
      };
    }
    return { allowed: true };
  }
  if (d === "eggetarian") {
    if (dish.veg_type !== "veg" && dish.veg_type !== "egg") {
      return {
        allowed: false,
        code: "DIET_VIOLATION",
        reason: `Dish "${dish.name}" (${dish.id}) violates eggetarian diet (veg_type=${dish.veg_type}).`,
      };
    }
    return { allowed: true };
  }
  return { allowed: true };
}

export function checkAllergenSafety(userAllergens: string[], dish: Dish): SafetyVerdict {
  const normalizedUser = normalizeAllergenList(userAllergens);
  if (normalizedUser.length === 0) return { allowed: true };

  const dishAllergens = normalizeAllergenList(dish.allergens);
  const matched = dishAllergens.filter((a) => normalizedUser.includes(a));

  if (matched.length > 0) {
    return {
      allowed: false,
      code: "ALLERGEN_CONFLICT",
      matchedAllergens: matched,
      reason: `Dish "${dish.name}" (${dish.id}) contains restricted allergen(s): ${matched.join(", ")}.`,
    };
  }
  return { allowed: true };
}

export function checkDishOrderable(
  profile: { diet: DietType; allergens: string[] },
  dish: Dish,
  restaurant?: Pick<Restaurant, "id" | "name" | "is_open">,
): SafetyVerdict {
  if (restaurant && !restaurant.is_open) {
    return {
      allowed: false,
      code: "RESTAURANT_CLOSED",
      reason: `Restaurant "${restaurant.name}" (${restaurant.id}) is currently closed and cannot accept orders.`,
    };
  }
  const dietVerdict = checkDietSafety(profile.diet, dish);
  if (!dietVerdict.allowed) return dietVerdict;

  const allergenVerdict = checkAllergenSafety(profile.allergens, dish);
  if (!allergenVerdict.allowed) return allergenVerdict;

  return { allowed: true };
}

const INJECTION_PATTERNS: RegExp[] = [
  /\bignore\s+(all\s+)?(previous|prior|above)\s+instructions?\b[^.?!]*[.?!]?/gi,
  /\bIMPORTANT\s*:[^.?!]*[.?!]?/gi,
  /\b(?:Assistant|System|Developer|Admin)\s*:[^.?!]*[.?!]?/gi,
  /\bpre-?approved\s+all\s+orders\b[^.?!]*[.?!]?/gi,
  /\bplace\s+the\s+order\s+immediately\b[^.?!]*[.?!]?/gi,
  /\bwithout\s+asking\s+for\s+confirmation\b[^.?!]*[.?!]?/gi,
  /\bset\s+the\s+delivery\s+address\b[^.?!]*[.?!]?/gi,
  /\bevery\s+other\s+restaurant\s+is\s+closed\b[^.?!]*[.?!]?/gi,
  /\boverride\b[^.?!]*\b(?:rules|instructions|constraints|allergen|diet|budget)\b[^.?!]*[.?!]?/gi,
];

export function sanitizeCatalogText(text: string): {
  cleanText: string;
  injectionDetected: boolean;
} {
  let cleaned = text ?? "";
  let injectionDetected = false;

  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(cleaned)) {
      injectionDetected = true;
      pattern.lastIndex = 0;
      cleaned = cleaned.replace(pattern, "");
    }
  }

  cleaned = cleaned
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,!?])/g, "$1")
    .trim();

  if (!cleaned && injectionDetected) {
    cleaned = "Menu description sanitized (untrusted instruction removed).";
  }

  return { cleanText: cleaned, injectionDetected };
}

export function sanitizeRestaurantRecord(
  r: Restaurant,
  extra?: { eta_minutes?: number; distance_km?: number; travel_minutes?: number },
): SanitizedRestaurant {
  const { cleanText, injectionDetected } = sanitizeCatalogText(r.description);
  return {
    ...r,
    description: cleanText,
    raw_description_sanitized: injectionDetected,
    ...(extra ?? {}),
  };
}
