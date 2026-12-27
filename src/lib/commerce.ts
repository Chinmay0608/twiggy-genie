import crypto from "node:crypto";
import { computeCartHash } from "./auth";
import { nextCartTimestamp, type TwiggyStore } from "./db";
import { computeDeliveryEta, normalizeCity } from "./geo";
import {
  HIGH_VALUE_THRESHOLD_INR,
  checkDishOrderable,
  normalizeAllergenList,
  normalizeDiet,
  restaurantMatchesPreferences,
  sanitizeRestaurantRecord,
} from "./guardrails";
import { syncOrderLifecycle } from "./simulator";
import type {
  Cart,
  Dish,
  OrderConfirmation,
  OrderRecord,
  Restaurant,
  SanitizedRestaurant,
  UserProfile,
} from "./types";

export class CommerceError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
    public details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "CommerceError";
  }
}

export interface SearchRestaurantsParams {
  city?: string;
  cuisine?: string;
  query?: string;
  max_price?: number;
  max_total?: number;
  quantity?: number;
  max_eta_minutes?: number;
  min_rating?: number;
  min_spice?: number;
  max_spice?: number;
  veg_only?: boolean;
  jain_only?: boolean;
  open_only?: boolean;
  sort_by?: "rating" | "eta" | "distance";
  limit?: number;
  include_available_dishes?: boolean;
}

export interface MenuDishView extends Dish {
  eta_minutes: number;
}

export function calculatePricing(subtotal: number, itemCount: number) {
  if (itemCount === 0) {
    return { subtotal: 0, delivery_fee: 0, taxes: 0, total: 0 };
  }
  const delivery_fee = subtotal >= 399 ? 0 : 29;
  const taxes = Math.round(subtotal * 0.05);
  return {
    subtotal,
    delivery_fee,
    taxes,
    total: subtotal + delivery_fee + taxes,
  };
}

export async function searchRestaurants(
  store: TwiggyStore,
  user: UserProfile,
  params: SearchRestaurantsParams,
): Promise<{
  city: string;
  count: number;
  restaurants: Array<SanitizedRestaurant & { safe_dish_count: number; matching_dishes: MenuDishView[] }>;
  available_dishes?: string[];
}> {
  const targetCity = normalizeCity(params.city || user.city);
  const allRestaurants = await store.getAllRestaurants();
  const allDishes = await store.getAllDishes();

  const dishesByRest = new Map<string, Dish[]>();
  for (const d of allDishes) {
    const arr = dishesByRest.get(d.restaurant_id);
    if (arr) arr.push(d);
    else dishesByRest.set(d.restaurant_id, [d]);
  }


  const rawQ = params.query?.trim().toLowerCase() ?? "";
  const stopWords = new Set(["veg", "vegetarian", "jain", "nonveg", "spicy", "mild", "hot", "food", "dish", "meal", "lunch", "dinner", "breakfast", "snack", "something", "quick", "fast"]);
  const qTokens = rawQ.split(/\s+/).filter((t) => t && !stopWords.has(t));
  const inferredMinSpice = params.min_spice ?? (/\bspicy\b/.test(rawQ) ? 3 : undefined);
  const inferredMaxSpice = params.max_spice ?? (/\bmild\b/.test(rawQ) ? 2 : undefined);
  const effectiveParams = {
    ...params,
    veg_only: params.veg_only || /\bveg(etarian)?\b/.test(rawQ),
    jain_only: params.jain_only || /\bjain\b/.test(rawQ),
  };
  const cuisineFilter = params.cuisine?.trim().toLowerCase();
  const effectiveDiet = effectiveParams.jain_only
    ? "jain"
    : effectiveParams.veg_only
      ? "veg"
      : normalizeDiet(user.diet);
  const discoveryPreferences = { diet: effectiveDiet, allergens: user.allergens };

  const results: Array<SanitizedRestaurant & { safe_dish_count: number; matching_dishes: MenuDishView[] }> = [];
  const availableDishSet = params.include_available_dishes ? new Set<string>() : null;

  for (const rest of allRestaurants) {
    if (rest.city.toLowerCase() !== targetCity.toLowerCase()) continue;
    if (params.open_only && !rest.is_open) continue;
    if (params.min_rating !== undefined && rest.rating < params.min_rating) continue;
    if (!restaurantMatchesPreferences(rest, discoveryPreferences)) continue;

    const restDishes = dishesByRest.get(rest.id) ?? [];
    const safeDishes = restDishes.filter((dish) =>
      matchesDietFilters(user, effectiveParams, dish).allowed,
    );

    const eligible = safeDishes.filter((d) => {
      if (params.max_price !== undefined && d.price > params.max_price) return false;
      if (params.max_total !== undefined && calculatePricing(d.price * (params.quantity ?? 1), 1).total > params.max_total) return false;
      if (inferredMinSpice !== undefined && d.spice_level < inferredMinSpice) return false;
      if (inferredMaxSpice !== undefined && d.spice_level > inferredMaxSpice) return false;
      if (params.max_eta_minutes !== undefined) {
        const { eta_minutes } = computeDeliveryEta(d.prep_minutes, rest.lat, rest.lng, user.address.lat, user.address.lng);
        if (eta_minutes > params.max_eta_minutes) return false;
      }
      return true;
    });

    if (availableDishSet) {
      for (const dish of eligible) {
        availableDishSet.add(dish.name.replace(/\s*\((?:Regular|Large|Special|Combo)\)\s*$/i, "").trim());
      }
    }

    if (cuisineFilter && !rest.cuisine.toLowerCase().includes(cuisineFilter)) continue;

    const matching = eligible.filter((d) => {
      if (qTokens.length > 0) {
        const hay = `${d.name} ${rest.name} ${rest.cuisine}`.toLowerCase();
        if (!qTokens.every((t) => hay.includes(t))) return false;
      }
      return true;
    });

    if (matching.length === 0) continue;

    const minPrep = Math.min(...matching.map((d) => d.prep_minutes));
    const etaInfo = computeDeliveryEta(minPrep, rest.lat, rest.lng, user.address.lat, user.address.lng);
    const sanitized = sanitizeRestaurantRecord(rest, etaInfo);

    const dishViews: MenuDishView[] = matching
      .sort((a, b) => b.rating - a.rating || a.price - b.price)
      .slice(0, 6)
      .map((d) => ({
        ...d,
        eta_minutes: computeDeliveryEta(d.prep_minutes, rest.lat, rest.lng, user.address.lat, user.address.lng).eta_minutes,
      }));

    results.push({
      ...sanitized,
      safe_dish_count: matching.length,
      matching_dishes: dishViews,
    });
  }

  results.sort((a, b) => {
    if (a.is_open !== b.is_open) return a.is_open ? -1 : 1;
    if (params.sort_by === "eta") {
      return (
        (a.eta_minutes ?? 999) - (b.eta_minutes ?? 999) ||
        b.rating - a.rating ||
        (a.distance_km ?? 999) - (b.distance_km ?? 999)
      );
    }
    if (params.sort_by === "distance") {
      return (
        (a.distance_km ?? 999) - (b.distance_km ?? 999) ||
        (a.eta_minutes ?? 999) - (b.eta_minutes ?? 999) ||
        b.rating - a.rating
      );
    }
    return b.rating - a.rating || (a.eta_minutes ?? 999) - (b.eta_minutes ?? 999);
  });

  const limit = Math.min(Math.max(params.limit ?? 12, 1), 40);
  const sliced = results.slice(0, limit);
  return {
    city: targetCity,
    count: sliced.length,
    restaurants: sliced,
    ...(availableDishSet ? { available_dishes: [...availableDishSet].sort() } : {}),
  };
}

async function resolveRestaurant(store: TwiggyStore, restaurantIdOrName: string, city?: string): Promise<Restaurant> {
  const byId = await store.getRestaurantById(restaurantIdOrName);
  if (byId) return byId;
  const byName = await store.findRestaurantsByNameOrId(restaurantIdOrName, city);
  if (byName.length > 0) return byName[0];
  const anyCity = await store.findRestaurantsByNameOrId(restaurantIdOrName);
  if (anyCity.length > 0) return anyCity[0];
  throw new CommerceError("RESTAURANT_NOT_FOUND", `Restaurant "${restaurantIdOrName}" not found.`, 404);
}

function matchesDietFilters(
  user: UserProfile,
  params: { veg_only?: boolean; jain_only?: boolean },
  dish: Dish,
) {
  const profileDiet = normalizeDiet(user.diet);
  const diet = params.jain_only || profileDiet === "jain" ? "jain" : params.veg_only ? "veg" : profileDiet;
  return checkDishOrderable({ diet, allergens: user.allergens }, dish);
}

export async function getMenu(
  store: TwiggyStore,
  user: UserProfile,
  params: {
    restaurant_id: string;
    query?: string;
    max_price?: number;
    max_total?: number;
    quantity?: number;
    min_spice?: number;
    max_spice?: number;
    max_eta_minutes?: number;
    veg_only?: boolean;
    jain_only?: boolean;
  },
) {
  const restaurant = await resolveRestaurant(store, params.restaurant_id, user.city);
  const rawDishes = await store.getDishesByRestaurant(restaurant.id);
  const sanitized = sanitizeRestaurantRecord(
    restaurant,
    computeDeliveryEta(15, restaurant.lat, restaurant.lng, user.address.lat, user.address.lng),
  );

  const safeDishes: MenuDishView[] = [];
  const blockedSummary: Array<{ dish_id: string; dish_name: string; code: string; reason: string }> = [];
  const q = params.query?.trim().toLowerCase();

  for (const dish of rawDishes) {
    const verdict = matchesDietFilters(user, params, dish);
    if (!verdict.allowed) {
      if (!q || dish.name.toLowerCase().includes(q)) {
        blockedSummary.push({
          dish_id: dish.id,
          dish_name: dish.name,
          code: verdict.code ?? "BLOCKED",
          reason: verdict.reason ?? "Filtered by safety guardrail",
        });
      }
      continue;
    }

    if (params.max_price !== undefined && dish.price > params.max_price) continue;
    if (params.max_total !== undefined && calculatePricing(dish.price * (params.quantity ?? 1), 1).total > params.max_total) continue;
    if (params.min_spice !== undefined && dish.spice_level < params.min_spice) continue;
    if (params.max_spice !== undefined && dish.spice_level > params.max_spice) continue;
    if (q && !dish.name.toLowerCase().includes(q)) continue;

    const eta = computeDeliveryEta(
      dish.prep_minutes,
      restaurant.lat,
      restaurant.lng,
      user.address.lat,
      user.address.lng,
    ).eta_minutes;
    if (params.max_eta_minutes !== undefined && eta > params.max_eta_minutes) continue;

    safeDishes.push({ ...dish, eta_minutes: eta });
  }

  return {
    restaurant: sanitized,
    safe_dishes: safeDishes,
    blocked_matches_count: blockedSummary.length,
    blocked_matches: blockedSummary.slice(0, 8),
  };
}

type AddCartParams = {
  dish_id: string;
  quantity?: number;
  replace_cart?: boolean;
  replace_dish_id?: string;
  max_total?: number;
};

export async function addToCart(store: TwiggyStore, user: UserProfile, params: AddCartParams) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const cart = await store.getCart(user.id);
    const result = await prepareCartAddition(store, user, cart, params);
    if (await store.saveCart(result.cart, cart.updated_at)) return result;
    if (params.replace_dish_id) break;
  }
  throw new CommerceError("CART_MODIFIED", "The cart changed. Try adding the dish again.", 409);
}

function ensureDeliveryCity(user: UserProfile, restaurant: Restaurant) {
  if (normalizeCity(user.address.city) !== normalizeCity(restaurant.city)) {
    throw new CommerceError("OUTSIDE_DELIVERY_CITY", "This restaurant does not deliver to your current city.");
  }
}

async function prepareCartAddition(
  store: TwiggyStore,
  user: UserProfile,
  currentCart: Cart,
  params: AddCartParams,
) {
  const qty = params.quantity ?? 1;
  if (!Number.isInteger(qty) || qty < 1 || qty > 50) {
    throw new CommerceError("INVALID_QUANTITY", "Quantity must be a whole number between 1 and 50.", 400);
  }

  const dish = await store.getDishById(params.dish_id);
  if (!dish) {
    throw new CommerceError("DISH_NOT_FOUND", `Dish "${params.dish_id}" not found.`, 404);
  }

  const restaurant = await store.getRestaurantById(dish.restaurant_id);
  if (!restaurant) {
    throw new CommerceError("RESTAURANT_NOT_FOUND", `Restaurant "${dish.restaurant_id}" not found.`, 404);
  }

  // HARD CODE-LEVEL GUARDRAILS (M5): closed restaurant, diet, allergens
  const verdict = checkDishOrderable(
    { diet: normalizeDiet(user.diet), allergens: normalizeAllergenList(user.allergens) },
    dish,
    restaurant,
  );
  if (!verdict.allowed) {
    throw new CommerceError(verdict.code!, verdict.reason!, 400, {
      dish_id: dish.id,
      dish_name: dish.name,
      restaurant_id: restaurant.id,
      matched_allergens: verdict.matchedAllergens,
    });
  }

  ensureDeliveryCity(user, restaurant);
  let items = [...currentCart.items];
  if (params.replace_dish_id) {
    const replaced = items.find((item) => item.dish_id === params.replace_dish_id);
    if (!replaced || replaced.restaurant_id !== dish.restaurant_id) {
      throw new CommerceError("INVALID_SWAP", "Choose a cart item and a replacement from the same restaurant.");
    }
    items = items.filter((item) => item.dish_id !== replaced.dish_id);
  }

  if (currentCart.restaurant_id && currentCart.restaurant_id !== restaurant.id) {
    if (!params.replace_cart) {
      throw new CommerceError(
        "CART_RESTAURANT_MISMATCH",
        `Your cart already has items from ${currentCart.restaurant_name} (${currentCart.restaurant_id}). Pass replace_cart=true or clear the cart first.`,
        409,
        { current_restaurant_id: currentCart.restaurant_id, requested_restaurant_id: restaurant.id },
      );
    }
    items = [];
  }

  const existingIdx = items.findIndex((i) => i.dish_id === dish.id);
  if (existingIdx >= 0) {
    const newQty = items[existingIdx].quantity + qty;
    if (newQty > 50) {
      throw new CommerceError("INVALID_QUANTITY", "Total quantity for a single dish cannot exceed 50.", 400);
    }
    items[existingIdx] = {
      ...items[existingIdx],
      quantity: newQty,
      line_total: newQty * dish.price,
    };
  } else {
    items.push({
      dish_id: dish.id,
      dish_name: dish.name,
      restaurant_id: restaurant.id,
      restaurant_name: restaurant.name,
      quantity: qty,
      unit_price: dish.price,
      line_total: qty * dish.price,
      prep_minutes: dish.prep_minutes,
      veg_type: dish.veg_type,
      jain_friendly: dish.jain_friendly,
      spice_level: dish.spice_level,
      allergens: dish.allergens,
    });
  }

  const subtotal = items.reduce((s, i) => s + i.line_total, 0);
  const pricing = calculatePricing(subtotal, items.length);
  if (params.max_total !== undefined && pricing.total > params.max_total) {
    throw new CommerceError("BUDGET_EXCEEDED", "That change would put the cart over your requested total.");
  }
  const nextCart: Cart = {
    user_id: user.id,
    restaurant_id: restaurant.id,
    restaurant_name: restaurant.name,
    items,
    subtotal,
    updated_at: nextCartTimestamp(currentCart.updated_at),
  };
  const added = nextCart.items.find((i) => i.dish_id === dish.id)!;
  return {
    cart: nextCart,
    pricing,
    added,
  };
}

export async function replaceCartItems(
  store: TwiggyStore,
  user: UserProfile,
  items: Array<{ dish_id: string; quantity: number }>,
) {
  if (!items.length) throw new CommerceError("EMPTY_GROUP_CART", "The shared cart has no items.");
  const previous = await store.getCart(user.id);
  let cart: Cart = {
    user_id: user.id, restaurant_id: null, restaurant_name: null,
    items: [], subtotal: 0, updated_at: previous.updated_at,
  };
  for (const item of items) {
    const result = await prepareCartAddition(store, user, cart, item);
    cart = result.cart;
  }
  if (!await store.saveCart(cart, previous.updated_at)) {
    throw new CommerceError("CART_MODIFIED", "Your cart changed during the sync. Try again.", 409);
  }
  return cart;
}

export async function updateCartItemQuantity(
  store: TwiggyStore,
  user: UserProfile,
  dishId: string,
  quantity: number,
  maxTotal?: number,
): Promise<{ cart: Cart; pricing: ReturnType<typeof calculatePricing> }> {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 50) {
    throw new CommerceError("INVALID_QUANTITY", "Quantity must be between 0 and 50.", 400);
  }
  const cart = await store.getCart(user.id);
  const upperId = dishId.trim().toUpperCase();
  const idx = cart.items.findIndex((i) => i.dish_id === upperId);
  if (idx < 0) {
    throw new CommerceError("ITEM_NOT_IN_CART", `Dish "${dishId}" is not in your cart.`, 404);
  }

  if (quantity > cart.items[idx].quantity) {
    const item = cart.items[idx];
    const dish = await store.getDishById(item.dish_id);
    const restaurant = await store.getRestaurantById(item.restaurant_id);
    if (!dish || !restaurant) throw new CommerceError("DISH_NOT_FOUND", "This dish is no longer available.", 404);
    const verdict = checkDishOrderable(user, dish, restaurant);
    if (!verdict.allowed) throw new CommerceError(verdict.code!, verdict.reason!);
    ensureDeliveryCity(user, restaurant);
  }

  const items = [...cart.items];
  if (quantity === 0) {
    items.splice(idx, 1);
  } else {
    items[idx] = {
      ...items[idx],
      quantity,
      line_total: quantity * items[idx].unit_price,
    };
  }

  const subtotal = items.reduce((s, i) => s + i.line_total, 0);
  const pricing = calculatePricing(subtotal, items.length);
  if (quantity > cart.items[idx].quantity && maxTotal !== undefined && pricing.total > maxTotal) {
    throw new CommerceError("BUDGET_EXCEEDED", "That quantity would put the cart over your requested total.");
  }
  const nextCart: Cart = {
    user_id: user.id,
    restaurant_id: items.length > 0 ? cart.restaurant_id : null,
    restaurant_name: items.length > 0 ? cart.restaurant_name : null,
    items,
    subtotal,
    updated_at: nextCartTimestamp(cart.updated_at),
  };
  if (!await store.saveCart(nextCart, cart.updated_at)) {
    throw new CommerceError("CART_MODIFIED", "Your cart changed. Review it and try again.", 409);
  }
  return { cart: nextCart, pricing };
}

export async function viewCart(store: TwiggyStore, user: UserProfile) {
  const cart = await store.getCart(user.id);
  const pricing = calculatePricing(cart.subtotal, cart.items.length);
  const restaurant = cart.restaurant_id ? await store.getRestaurantById(cart.restaurant_id) : null;
  let eta_minutes: number | null = null;

  if (restaurant && cart.items.length > 0) {
    const maxPrep = Math.max(...cart.items.map((i) => i.prep_minutes));
    eta_minutes = computeDeliveryEta(
      maxPrep,
      restaurant.lat,
      restaurant.lng,
      user.address.lat,
      user.address.lng,
    ).eta_minutes;
  }

  return {
    cart,
    pricing,
    eta_minutes,
    exceeds_high_value_threshold: pricing.total > HIGH_VALUE_THRESHOLD_INR,
    exceeds_user_budget: user.budget > 0 && pricing.total > user.budget,
    user_budget: user.budget,
    delivery_address: user.address,
  };
}

async function revalidateCartSafety(store: TwiggyStore, user: UserProfile, cart: Cart): Promise<Restaurant> {
  if (cart.items.length === 0 || !cart.restaurant_id) {
    throw new CommerceError("EMPTY_CART", "Your cart is empty. Add at least one dish first.", 400);
  }
  const restaurant = await store.getRestaurantById(cart.restaurant_id);
  if (!restaurant) {
    throw new CommerceError("RESTAURANT_NOT_FOUND", "Cart restaurant no longer exists.", 404);
  }
  if (!restaurant.is_open) {
    throw new CommerceError(
      "RESTAURANT_CLOSED",
      `Restaurant "${restaurant.name}" (${restaurant.id}) is closed and cannot accept orders.`,
      400,
    );
  }

  ensureDeliveryCity(user, restaurant);
  const profile = {
    diet: normalizeDiet(user.diet),
    allergens: normalizeAllergenList(user.allergens),
  };

  for (const item of cart.items) {
    const dish = await store.getDishById(item.dish_id);
    if (!dish) {
      throw new CommerceError("DISH_NOT_FOUND", `Dish "${item.dish_id}" is no longer available.`, 404);
    }
    const verdict = checkDishOrderable(profile, dish, restaurant);
    if (!verdict.allowed) {
      throw new CommerceError(verdict.code!, verdict.reason!, 400, { dish_id: dish.id });
    }
  }
  return restaurant;
}

function requireCheckoutAccount(user: UserProfile) {
  if (!user.passwordHash) {
    throw new CommerceError("ACCOUNT_REQUIRED", "Log in or create an account to place an order.", 403);
  }
}

export async function previewOrder(store: TwiggyStore, user: UserProfile, source?: "chat") {
  requireCheckoutAccount(user);
  const cart = await store.getCart(user.id);
  const restaurant = await revalidateCartSafety(store, user, cart);

  const pricing = calculatePricing(cart.subtotal, cart.items.length);
  const maxPrep = Math.max(...cart.items.map((i) => i.prep_minutes));
  const { eta_minutes, distance_km } = computeDeliveryEta(
    maxPrep,
    restaurant.lat,
    restaurant.lng,
    user.address.lat,
    user.address.lng,
  );

  const confirmation_id = `conf_${crypto.randomBytes(12).toString("hex")}`;
  const expires_at = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  const requires_high_value_confirm = pricing.total > HIGH_VALUE_THRESHOLD_INR;
  const exceeds_budget = user.budget > 0 && pricing.total > user.budget;

  const confirmation: OrderConfirmation = {
    confirmation_id,
    user_id: user.id,
    restaurant_id: restaurant.id,
    cart_hash: computeCartHash(cart.restaurant_id, cart.items, cart.subtotal),
    cart_updated_at: cart.updated_at,
    delivery_address: user.address,
    ...(source === "chat" ? { chat_stage: "preview" as const } : {}),
    subtotal: pricing.subtotal,
    delivery_fee: pricing.delivery_fee,
    taxes: pricing.taxes,
    total: pricing.total,
    eta_minutes,
    requires_high_value_confirm,
    exceeds_budget,
    expires_at,
    used: false,
    created_at: new Date().toISOString(),
  };

  await store.createConfirmation(confirmation);

  return {
    confirmation_id,
    expires_at,
    restaurant: sanitizeRestaurantRecord(restaurant),
    items: cart.items,
    ...pricing,
    eta_minutes,
    distance_km,
    delivery_address: user.address,
    requires_high_value_confirm,
    high_value_threshold_inr: HIGH_VALUE_THRESHOLD_INR,
    exceeds_budget,
    user_budget: user.budget,
    warnings: [
      ...(requires_high_value_confirm
        ? [`Order total ₹${pricing.total} exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Explicit high-value confirmation (confirm_high_value=true) is required to place this order.`]
        : []),
      ...(exceeds_budget
        ? [`Order total ₹${pricing.total} exceeds your saved budget of ₹${user.budget}.`]
        : []),
    ],
  };
}

export async function validateOrderConfirmation(
  store: TwiggyStore,
  user: UserProfile,
  confirmationId: string,
) {
  requireCheckoutAccount(user);
  const conf = await store.getConfirmation(confirmationId.trim());
  if (!conf || conf.user_id !== user.id) {
    throw new CommerceError(
      "INVALID_CONFIRMATION",
      "Invalid confirmation_id or confirmation does not belong to this user.",
      403,
    );
  }
  if (conf.used) {
    throw new CommerceError(
      "CONFIRMATION_ALREADY_USED",
      "This confirmation_id has already been redeemed. Call preview_order again.",
      409,
    );
  }
  if (!(new Date(conf.expires_at).getTime() > Date.now())) {
    throw new CommerceError(
      "CONFIRMATION_EXPIRED",
      "confirmation_id has expired. Call preview_order again.",
      400,
    );
  }

  const cart = await store.getCart(user.id);
  const currentHash = computeCartHash(cart.restaurant_id, cart.items, cart.subtotal);
  if (currentHash !== conf.cart_hash || (conf.cart_updated_at && conf.cart_updated_at !== cart.updated_at)) {
    throw new CommerceError(
      "CART_MODIFIED",
      "Cart changed after preview_order was generated. Call preview_order again.",
      409,
    );
  }

  const address = conf.delivery_address;
  if (address && (
    address.street !== user.address.street || address.city !== user.address.city ||
    address.lat !== user.address.lat || address.lng !== user.address.lng
  )) {
    throw new CommerceError("ADDRESS_MODIFIED", "Delivery address changed after checkout preview. Preview the order again.", 409);
  }

  const restaurant = await revalidateCartSafety(store, user, cart);

  return { conf, cart, restaurant };
}

export async function placeOrder(
  store: TwiggyStore,
  user: UserProfile,
  params: {
    confirmation_id: string;
    confirm_high_value?: boolean;
  },
): Promise<OrderRecord> {
  if (!params.confirmation_id || typeof params.confirmation_id !== "string") {
    throw new CommerceError(
      "CONFIRMATION_REQUIRED",
      "place_order requires a valid confirmation_id obtained from preview_order.",
      400,
    );
  }

  const { conf, cart, restaurant } = await validateOrderConfirmation(store, user, params.confirmation_id);

  // HARD GUARDRAIL (M5): orders > ₹2,000 require explicit second confirmation in code
  if (conf.total > HIGH_VALUE_THRESHOLD_INR && !params.confirm_high_value) {
    throw new CommerceError(
      "HIGH_VALUE_CONFIRMATION_REQUIRED",
      `Order total ₹${conf.total} exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Ask the user to confirm again, then call place_order with confirm_high_value=true.`,
      400,
      { total: conf.total, high_value_threshold_inr: HIGH_VALUE_THRESHOLD_INR },
    );
  }

  const nowIso = new Date().toISOString();
  // Multiple previews of the same cart revision share one order ID.
  const checkoutKey = crypto.createHash("sha256")
    .update(JSON.stringify([user.id, cart.updated_at, conf.cart_hash]))
    .digest("hex");
  const order: OrderRecord = {
    order_id: "ord_" + checkoutKey.slice(0, 24),
    user_id: user.id,
    restaurant_id: restaurant.id,
    restaurant_name: restaurant.name,
    items: cart.items,
    subtotal: conf.subtotal,
    delivery_fee: conf.delivery_fee,
    taxes: conf.taxes,
    total: conf.total,
    delivery_address: user.address,
    eta_minutes: conf.eta_minutes,
    status: "PLACED",
    confirmation_id: conf.confirmation_id,
    status_history: [{ status: "PLACED", at: nowIso, note: "Order received by Twiggy." }],
    created_at: nowIso,
    updated_at: nowIso,
    simulator_anchor_ms: Date.now(),
    manual_stage_offset: 0,
  };

  if (!(await store.createOrder(order))) {
    throw new CommerceError("CONFIRMATION_ALREADY_USED", "This cart has already been checked out.", 409);
  }
  await store.clearCart(user.id, cart.updated_at);
  await store.markConfirmationUsed(conf.confirmation_id);

  // Update G2 preference memory
  const favCuisines = [...new Set([restaurant.cuisine, ...(user.preferences?.favorite_cuisines ?? [])])].slice(0, 5);
  const favRestMap = new Map((user.preferences?.favorite_restaurants ?? []).map((r) => [r.id, { ...r }]));
  const prevRest = favRestMap.get(restaurant.id);
  favRestMap.set(restaurant.id, {
    id: restaurant.id,
    name: restaurant.name,
    count: (prevRest?.count ?? 0) + 1,
  });
  const recentDishIds = [
    ...new Set([...cart.items.map((i) => i.dish_id), ...(user.preferences?.recent_dish_ids ?? [])]),
  ].slice(0, 10);

  await store.updateUser(user.id, {
    preferences: {
      favorite_cuisines: favCuisines,
      favorite_restaurants: [...favRestMap.values()].sort((a, b) => b.count - a.count).slice(0, 5),
      recent_dish_ids: recentDishIds,
      preferred_spice_max: user.preferences?.preferred_spice_max,
    },
  });

  return order;
}

export async function trackOrder(store: TwiggyStore, user: UserProfile, orderId: string): Promise<OrderRecord> {
  const order = await store.getOrder(orderId.trim());
  if (!order) {
    throw new CommerceError("ORDER_NOT_FOUND", `Order "${orderId}" not found.`, 404);
  }
  if (order.user_id !== user.id) {
    throw new CommerceError("FORBIDDEN", "You do not have permission to view this order.", 403);
  }
  return syncOrderLifecycle(store, order);
}

export async function cancelOrder(store: TwiggyStore, user: UserProfile, orderId: string): Promise<OrderRecord> {
  let order = await trackOrder(store, user, orderId);
  while (order.status === "PLACED" || order.status === "ACCEPTED") {
    const history = [
      ...order.status_history,
      { status: "CANCELLED" as const, at: new Date().toISOString(), note: "Cancelled by user." },
    ];
    const updated = await store.updateOrder(order.order_id, { status: "CANCELLED", status_history: history }, order);
    if (updated) return updated;
    order = await trackOrder(store, user, orderId);
  }
  if (order.status === "CANCELLED") return order;
  throw new CommerceError(
    "CANNOT_CANCEL_ORDER",
    "Order " + order.order_id + " is already " + order.status + " and can no longer be cancelled.",
    400,
    { status: order.status },
  );
}
