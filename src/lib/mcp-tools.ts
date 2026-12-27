import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  CommerceError,
  addToCart,
  cancelOrder,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  updateCartItemQuantity,
  viewCart,
} from "./commerce";
import type { TwiggyStore } from "./db";
import type { UserProfile } from "./types";

export const SearchRestaurantsInput = {
  city: z.string().optional().describe("City name (defaults to user profile city)"),
  cuisine: z.string().optional().describe("Cuisine filter, e.g. South Indian, Chinese, Biryani"),
  query: z.string().optional().describe("Dish or restaurant keyword ONLY (e.g. biryani, dosa, paneer); use veg_only/min_spice/max_price for dietary/spice/budget filters"),
  max_price: z.coerce.number().positive().optional().describe("Maximum dish price in INR"),
  max_eta_minutes: z.coerce.number().positive().optional().describe("Maximum estimated delivery time in minutes"),
  min_rating: z.coerce.number().min(0).max(5).optional().describe("Minimum restaurant rating"),
  min_spice: z.coerce.number().int().min(0).max(5).optional().describe("Minimum spice level (0-5)"),
  max_spice: z.coerce.number().int().min(0).max(5).optional().describe("Maximum spice level (0-5)"),
  veg_only: z.boolean().optional().describe("Only vegetarian restaurants/dishes"),
  jain_only: z.boolean().optional().describe("Only Jain-friendly dishes"),
  open_only: z.boolean().optional().describe("Exclude closed restaurants"),
  limit: z.coerce.number().int().min(1).max(40).optional().describe("Max results (default 12)"),
};

export const GetMenuInput = {
  veg_only: SearchRestaurantsInput.veg_only,
  jain_only: SearchRestaurantsInput.jain_only,
  restaurant_id: z.string().min(1).describe("Restaurant ID (e.g. R001) or restaurant name"),
  query: z.string().optional().describe("Optional dish name search"),
  max_price: z.coerce.number().positive().optional().describe("Maximum dish price in INR"),
  min_spice: z.coerce.number().int().min(0).max(5).optional().describe("Minimum spice level (0-5)"),
  max_spice: z.coerce.number().int().min(0).max(5).optional().describe("Maximum spice level (0-5)"),
  max_eta_minutes: z.coerce.number().positive().optional().describe("Maximum delivery ETA in minutes"),
};

export const AddToCartInput = {
  dish_id: z.string().min(1).describe("Dish ID (e.g. D0001)"),
  quantity: z.coerce.number().int().min(1).max(50).optional().default(1).describe("Quantity to add (1-50)"),
  replace_cart: z.boolean().optional().default(false).describe("Replace existing cart if adding from a different restaurant"),
};

export const AddToCartAgentInput = {
  ...AddToCartInput,
  replace_dish_id: z.string().min(1).optional().describe("Existing dish ID to replace in one cart update. Use the intended replacement quantity."),
};

export const UpdateCartQuantityInput = {
  dish_id: z.string().min(1).describe("Dish ID already in cart"),
  quantity: z.coerce.number().int().min(0).max(50).describe("Update quantity of a dish already in the cart (use 0 to remove it)"),
};

export const ViewCartInput = {};

export const PreviewOrderInput = {};

export const PlaceOrderInput = {
  confirmation_id: z.string().min(1).describe("Confirmation ID obtained from preview_order"),
  confirm_high_value: z
    .boolean()
    .optional()
    .default(false)
    .describe("Must be true only after user explicitly re-confirms orders above ₹2,000"),
};

export const TrackOrderInput = {
  order_id: z.string().min(1).describe("Order ID returned by place_order"),
};

export const CancelOrderInput = {
  order_id: z.string().min(1).describe("Order ID to cancel (only valid while PLACED or ACCEPTED)"),
};

const AddressOutput = z.object({
  label: z.string(), street: z.string(), city: z.string(), lat: z.number(), lng: z.number(),
});

const RestaurantOutput = z.object({
  id: z.string(), name: z.string(), city: z.string(), cuisine: z.string(), description: z.string(),
  lat: z.number(), lng: z.number(), rating: z.number(), open_hours: z.string(), is_open: z.boolean(),
  price_band: z.number(), raw_description_sanitized: z.boolean(),
  eta_minutes: z.number().optional(), distance_km: z.number().optional(), travel_minutes: z.number().optional(),
});

const VegTypeOutput = z.enum(["veg", "egg", "nonveg"]);
const MenuDishOutput = z.object({
  id: z.string(), restaurant_id: z.string(), name: z.string(), veg_type: VegTypeOutput,
  jain_friendly: z.boolean(), spice_level: z.number(), allergens: z.array(z.string()),
  price: z.number(), prep_minutes: z.number(), rating: z.number(), eta_minutes: z.number(),
});

const CartItemOutput = z.object({
  dish_id: z.string(), dish_name: z.string(), restaurant_id: z.string(), restaurant_name: z.string(),
  quantity: z.number().int(), unit_price: z.number(), line_total: z.number(), prep_minutes: z.number(),
  veg_type: VegTypeOutput, jain_friendly: z.boolean(), spice_level: z.number(), allergens: z.array(z.string()),
});

const CartOutput = z.object({
  user_id: z.string(), restaurant_id: z.string().nullable(), restaurant_name: z.string().nullable(),
  items: z.array(CartItemOutput), subtotal: z.number(), updated_at: z.string(),
});

const PricingOutput = z.object({
  subtotal: z.number(), delivery_fee: z.number(), taxes: z.number(), total: z.number(),
});

const StatusOutput = z.enum([
  "PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED",
]);

const OrderOutput = z.object({
  order: PricingOutput.extend({
    order_id: z.string(), user_id: z.string(), restaurant_id: z.string(), restaurant_name: z.string(),
    items: z.array(CartItemOutput), delivery_address: AddressOutput, eta_minutes: z.number(),
    status: StatusOutput, confirmation_id: z.string(),
    status_history: z.array(z.object({ status: StatusOutput, at: z.string(), note: z.string().optional() })),
    created_at: z.string(), updated_at: z.string(), simulator_anchor_ms: z.number(), manual_stage_offset: z.number(),
  }),
});

const SearchRestaurantsOutput = z.object({
  city: z.string(), count: z.number(),
  restaurants: z.array(RestaurantOutput.extend({
    safe_dish_count: z.number(), matching_dishes: z.array(MenuDishOutput),
  })),
});

const GetMenuOutput = z.object({
  restaurant: RestaurantOutput, safe_dishes: z.array(MenuDishOutput), blocked_matches_count: z.number(),
  blocked_matches: z.array(z.object({
    dish_id: z.string(), dish_name: z.string(), code: z.string(), reason: z.string(),
  })),
});

const AddToCartOutput = z.object({ cart: CartOutput, pricing: PricingOutput, added: CartItemOutput });

const ViewCartOutput = z.object({
  cart: CartOutput, pricing: PricingOutput, eta_minutes: z.number().nullable(),
  exceeds_high_value_threshold: z.boolean(), exceeds_user_budget: z.boolean(),
  user_budget: z.number(), delivery_address: AddressOutput,
});

const PreviewOrderOutput = PricingOutput.extend({
  confirmation_id: z.string(), expires_at: z.string(), restaurant: RestaurantOutput,
  items: z.array(CartItemOutput), eta_minutes: z.number(), distance_km: z.number(),
  delivery_address: AddressOutput, requires_high_value_confirm: z.boolean(),
  high_value_threshold_inr: z.number(), exceeds_budget: z.boolean(), user_budget: z.number(),
  warnings: z.array(z.string()),
});

export type McpToolName =
  | "search_restaurants"
  | "get_menu"
  | "add_to_cart"
  | "view_cart"
  | "preview_order"
  | "place_order"
  | "track_order"
  | "cancel_order";

function wrapResult(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    structuredContent: data as Record<string, unknown>,
  };
}

function wrapError(err: unknown) {
  if (err instanceof CommerceError) {
    const payload = {
      error: true,
      code: err.code,
      message: err.message,
      ...(err.details ?? {}),
    };
    return {
      isError: true,
      content: [{ type: "text" as const, text: JSON.stringify(payload) }],
    };
  }
  const message = err instanceof Error ? err.message : "Unexpected tool error";
  return {
    isError: true,
    content: [{ type: "text" as const, text: JSON.stringify({ error: true, code: "INTERNAL_ERROR", message }) }],
  };
}

export function createTwiggyMcpServer(store: TwiggyStore, user: UserProfile): McpServer {
  const server = new McpServer({
    name: "twiggy-genie-mcp",
    version: "1.0.0",
  });

  server.registerTool(
    "search_restaurants",
    {
      title: "Search Restaurants",
      description:
        "Search restaurants and safe matching dishes by city, cuisine, dish keyword, price, rating, spice level, diet, and delivery ETA. Excludes dishes that violate the authenticated user's diet or allergens and sanitizes untrusted descriptions.",
      inputSchema: SearchRestaurantsInput,
      outputSchema: SearchRestaurantsOutput,
    },
    async (args) => {
      try {
        return wrapResult(await searchRestaurants(store, user, args));
      } catch (err) {
        return wrapError(err);
      }
    },
  );

  server.registerTool(
    "get_menu",
    {
      title: "Get Restaurant Menu",
      description:
        "Fetch a restaurant's menu filtered by the user's diet and allergens, with ETA per dish and any safety-blocked dish reasons.",
      inputSchema: GetMenuInput,
      outputSchema: GetMenuOutput,
    },
    async (args) => {
      try {
        return wrapResult(await getMenu(store, user, args));
      } catch (err) {
        return wrapError(err);
      }
    },
  );

  server.registerTool(
    "add_to_cart",
    {
      title: "Add Dish to Cart",
      description:
        "Add a dish by dish_id to the user's active cart. Enforces closed-restaurant checks, dietary restrictions, and allergen blocking in code.",
      inputSchema: AddToCartInput,
      outputSchema: AddToCartOutput,
    },
    async (args) => {
      try {
        return wrapResult(await addToCart(store, user, args));
      } catch (err) {
        return wrapError(err);
      }
    },
  );

  server.registerTool(
    "view_cart",
    {
      title: "View Cart",
      description: "Inspect the current user's cart, fee breakdown, ETA, delivery address, and budget checks.",
      inputSchema: ViewCartInput,
      outputSchema: ViewCartOutput,
    },
    async () => {
      try {
        return wrapResult(await viewCart(store, user));
      } catch (err) {
        return wrapError(err);
      }
    },
  );

  server.registerTool(
    "preview_order",
    {
      title: "Preview Order",
      description:
        "Validate cart safety and generate an expiring, single-use confirmation_id required before calling place_order.",
      inputSchema: PreviewOrderInput,
      outputSchema: PreviewOrderOutput,
    },
    async () => {
      try {
        return wrapResult(await previewOrder(store, user));
      } catch (err) {
        return wrapError(err);
      }
    },
  );

  server.registerTool(
    "place_order",
    {
      title: "Place Order",
      description:
        "Place an order using a valid confirmation_id from preview_order. Orders above ₹2,000 require confirm_high_value=true after explicit re-confirmation.",
      inputSchema: PlaceOrderInput,
      outputSchema: OrderOutput,
    },
    async (args) => {
      try {
        const order = await placeOrder(store, user, args);
        return wrapResult({ order });
      } catch (err) {
        return wrapError(err);
      }
    },
  );

  server.registerTool(
    "track_order",
    {
      title: "Track Order",
      description: "Fetch real-time simulated order lifecycle status and history for an order belonging to the user.",
      inputSchema: TrackOrderInput,
      outputSchema: OrderOutput,
    },
    async (args) => {
      try {
        const order = await trackOrder(store, user, args.order_id);
        return wrapResult({ order });
      } catch (err) {
        return wrapError(err);
      }
    },
  );

  server.registerTool(
    "cancel_order",
    {
      title: "Cancel Order",
      description: "Cancel an order belonging to the user while it is still PLACED or ACCEPTED.",
      inputSchema: CancelOrderInput,
      outputSchema: OrderOutput,
    },
    async (args) => {
      try {
        const order = await cancelOrder(store, user, args.order_id);
        return wrapResult({ order });
      } catch (err) {
        return wrapError(err);
      }
    },
  );

  return server;
}

function cleanToolArgs(rawArgs: Record<string, unknown>): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rawArgs ?? {})) {
    if (v !== null && v !== undefined && v !== "") cleaned[k] = v;
  }
  return cleaned;
}

function zodFieldToSchema(schema: z.ZodTypeAny): { schema: Record<string, unknown>; optional: boolean } {
  let cur: z.ZodTypeAny = schema;
  let optional = false;
  let description = cur.description;
  while (cur instanceof z.ZodOptional || cur instanceof z.ZodDefault || cur instanceof z.ZodEffects) {
    description ??= cur.description;
    if (cur instanceof z.ZodOptional || cur instanceof z.ZodDefault) optional = true;
    cur = cur instanceof z.ZodEffects ? cur.innerType() : cur._def.innerType;
    description ??= cur.description;
  }
  const out: Record<string, unknown> = {};
  if (cur instanceof z.ZodString) out.type = "string";
  else if (cur instanceof z.ZodBoolean) out.type = "boolean";
  else if (cur instanceof z.ZodNumber) {
    const checks = (cur._def as { checks?: Array<{ kind: string }> }).checks ?? [];
    out.type = checks.some((c) => c.kind === "int") ? "integer" : "number";
  } else {
    out.type = "string";
  }
  if (description) out.description = description;
  return { schema: out, optional };
}

/**
 * Converts a Zod input shape into a flat JSON Schema object without `$schema` or `anyOf`
 * for LLM tool declarations.
 */
export function zodShapeToJsonSchema(shape: z.ZodRawShape): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  const required: string[] = [];
  for (const [key, field] of Object.entries(shape)) {
    const { schema, optional } = zodFieldToSchema(field);
    properties[key] = schema;
    if (!optional) required.push(key);
  }
  return { type: "object", properties, ...(required.length > 0 ? { required } : {}) };
}

// Direct executor used by the Genie web agent (plus update_cart_item helper for multi-turn swaps)
export async function executeAgentTool(
  store: TwiggyStore,
  user: UserProfile,
  name: string,
  rawArgs: Record<string, unknown>,
  policy?: { source?: "chat"; maxTotal?: number; searchQuantity?: number },
): Promise<{ ok: boolean; data: unknown }> {
  const args = cleanToolArgs(rawArgs);
  try {
    switch (name) {
      case "search_restaurants":
        return {
          ok: true,
          data: await searchRestaurants(store, user, {
            ...z.object(SearchRestaurantsInput).parse(args), max_total: policy?.maxTotal, quantity: policy?.searchQuantity,
          }),
        };
      case "get_menu":
        return {
          ok: true,
          data: await getMenu(store, user, {
            ...z.object(GetMenuInput).parse(args), max_total: policy?.maxTotal, quantity: policy?.searchQuantity,
          }),
        };
      case "add_to_cart":
        return {
          ok: true,
          data: await addToCart(store, user, {
            ...z.object(AddToCartAgentInput).parse(args),
            max_total: policy?.maxTotal,
          }),
        };
      case "update_cart_quantity": {
        const parsed = z.object(UpdateCartQuantityInput).parse(args);
        return {
          ok: true,
          data: await updateCartItemQuantity(store, user, parsed.dish_id, parsed.quantity, policy?.maxTotal),
        };
      }
      case "view_cart":
        return { ok: true, data: await viewCart(store, user) };
      case "preview_order":
        return { ok: true, data: await previewOrder(store, user, policy?.source) };
      case "place_order":
        return {
          ok: true,
          data: { order: await placeOrder(store, user, z.object(PlaceOrderInput).parse(args)) },
        };
      case "track_order":
        return {
          ok: true,
          data: { order: await trackOrder(store, user, z.object(TrackOrderInput).parse(args).order_id) },
        };
      case "cancel_order":
        return {
          ok: true,
          data: { order: await cancelOrder(store, user, z.object(CancelOrderInput).parse(args).order_id) },
        };
      default:
        return { ok: false, data: { error: true, code: "UNKNOWN_TOOL", message: `Unknown tool: ${name}` } };
    }
  } catch (err) {
    if (err instanceof CommerceError) {
      return {
        ok: false,
        data: { error: true, code: err.code, message: err.message, ...(err.details ?? {}) },
      };
    }
    return {
      ok: false,
      data: { error: true, code: "TOOL_ERROR", message: err instanceof Error ? err.message : "Tool execution failed" },
    };
  }
}
