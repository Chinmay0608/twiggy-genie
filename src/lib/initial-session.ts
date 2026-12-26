import { verifyToken } from "./auth";
import { searchRestaurants, viewCart } from "./commerce";
import { getStore } from "./db";
import { publicUserView } from "./request-auth";
import { syncOrderLifecycle } from "./simulator";
import type { Cart, OrderRecord } from "./types";

export type InitialCatalogRestaurant = Awaited<ReturnType<typeof searchRestaurants>>["restaurants"][number];

export interface InitialSessionData {
  user: ReturnType<typeof publicUserView>;
  restaurants: InitialCatalogRestaurant[];
  availableDishes: string[];
  cart: Cart;
  pricing: { subtotal: number; delivery_fee: number; taxes: number; total: number };
  cartEta: number | null;
  orders: OrderRecord[];
}

/**
 * Loads the signed-in user's workspace snapshot during SSR when a valid
 * `twiggy_token` cookie is present so refreshes render the dashboard directly.
 */
export async function loadInitialSession(token?: string): Promise<InitialSessionData | null> {
  if (!token) return null;
  const session = verifyToken(token);
  if (!session) return null;

  try {
    const store = getStore();
    const user = await store.getUserById(session.sub);
    if (!user || (user.sessionVersion ?? 0) !== (session.version ?? 0)) {
      return null;
    }

    const [catalog, cartData, orders] = await Promise.all([
      searchRestaurants(store, user, {
        city: user.city,
        sort_by: "rating",
        max_total: user.isEvalUser ? undefined : user.budget,
        include_available_dishes: true,
      }),
      viewCart(store, user),
      store.listOrdersByUser(user.id).then((list) =>
        Promise.all(list.map((order) => syncOrderLifecycle(store, order))),
      ),
    ]);

    return {
      user: publicUserView(user),
      restaurants: catalog.restaurants,
      availableDishes: catalog.available_dishes ?? [],
      cart: cartData.cart,
      pricing: cartData.pricing,
      cartEta: cartData.eta_minutes,
      orders,
    };
  } catch {
    return null;
  }
}
