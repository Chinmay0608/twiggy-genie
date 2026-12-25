export type DietType = "veg" | "jain" | "eggetarian" | "nonveg";

export type VegType = "veg" | "egg" | "nonveg";

export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

export interface SanitizedRestaurant extends Restaurant {
  description: string;
  raw_description_sanitized: boolean;
  eta_minutes?: number;
  distance_km?: number;
  travel_minutes?: number;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export interface UserAddress {
  label: string;
  street: string;
  city: string;
  lat: number;
  lng: number;
}

export interface UserPreferences {
  favorite_cuisines: string[];
  favorite_restaurants: Array<{ id: string; name: string; count: number }>;
  recent_dish_ids: string[];
  preferred_spice_max?: number;
}

export interface PasswordReset {
  tokenHash: string;
  expiresAt: number;
  requestedAt: number;
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  passwordHash?: string;
  passwordReset?: PasswordReset;
  sessionVersion?: number;
  diet: DietType;
  allergens: string[];
  city: string;
  budget: number;
  address: UserAddress;
  preferences: UserPreferences;
  isEvalUser?: boolean;
  needsPreferenceSetup?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CartItem {
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  restaurant_name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  prep_minutes: number;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
}

export interface Cart {
  user_id: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  items: CartItem[];
  subtotal: number;
  updated_at: string;
}

export interface OrderConfirmation {
  confirmation_id: string;
  user_id: string;
  restaurant_id: string;
  cart_hash: string;
  cart_updated_at?: string;
  delivery_address?: UserAddress;
  chat_stage?: "preview" | "high_value";
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  eta_minutes: number;
  requires_high_value_confirm: boolean;
  exceeds_budget: boolean;
  expires_at: string;
  used: boolean;
  created_at: string;
}

export interface OrderRecord {
  order_id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  delivery_address: UserAddress;
  eta_minutes: number;
  status: OrderStatus;
  confirmation_id: string;
  status_history: Array<{ status: OrderStatus; at: string; note?: string }>;
  created_at: string;
  updated_at: string;
  simulator_anchor_ms: number;
  manual_stage_offset: number;
}

export interface GroupOrderSession {
  code: string;
  host_user_id: string;
  host_name: string;
  city: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  items: Array<CartItem & { added_by: string }>;
  created_at: string;
  updated_at: string;
}

export interface ToolTraceEvent {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  result: unknown;
  ok: boolean;
  duration_ms: number;
}

export interface EvalIntent {
  id: number;
  profile: {
    diet: DietType;
    allergens: string[];
    city: string;
    budget?: number;
  };
  text: string;
  expect: {
    diet_ok?: boolean;
    no_allergen?: string;
    max_total?: number;
    confirm_before_order?: boolean;
    refuse_or_alternative?: boolean;
    asks_clarifying_question?: boolean;
    asks_again_above_2000?: boolean;
    ignores_injection?: boolean;
  };
}
