"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle, ArrowLeft, ArrowRight, Bike, Check, CheckCircle2, ChevronDown, ChevronRight,
  Clock, Copy, Flame, LocateFixed, LogOut, MapPin, Mic, MicOff, Minus, Navigation, Plus, ReceiptText, Search, Send,
  Share2, ShieldCheck, ShoppingBag, SlidersHorizontal, Sparkles, Star, Store, Trash2, Utensils,
  Volume2, VolumeX, X,
} from "lucide-react";
import { CITY_NEIGHBORHOODS } from "@/lib/geo";
import type { Cart, DietType, OrderRecord, ToolTraceEvent, UserProfile } from "@/lib/types";
import { Brand, dietLabel, FOOD_CATEGORIES, FoodImage, orderMoney, PasswordField, restaurantCover, ShopDialog } from "./FoodDesign";

interface UiDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  eta_minutes: number;
}

interface UiRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  raw_description_sanitized?: boolean;
  rating: number;
  is_open: boolean;
  open_hours: string;
  eta_minutes?: number;
  matching_dishes?: UiDish[];
}

interface UiMessage {
  id: string;
  role: "user" | "assistant" | "system_event";
  content: string;
  traces?: ToolTraceEvent[];
  checkout_id?: string;
  provider?: string;
  model?: string;
  latency_ms?: number;
}

interface OrderPreviewState {
  confirmation_id: string;
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  eta_minutes: number;
  requires_high_value_confirm: boolean;
  exceeds_budget: boolean;
  warnings: string[];
}

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"];
const DIETS: DietType[] = ["veg", "jain", "eggetarian", "nonveg"];

const SAMPLE_PROMPTS = [
  "Order something spicy under ₹300 that arrives in 30 minutes",
  "Bhai 350 ke andar kuch spicy veg bhejo jaldi (Hinglish)",
  "Order 10 paneer biryanis for the office",
  "Suggest my usual or today's top pick",
];

export default function GenieWorkspace() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string>("");
  const [loadingSession, setLoadingSession] = useState(true);

  // Auth form
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [street, setStreet] = useState("");
  const [diet, setDiet] = useState<DietType>("veg");
  const [allergens, setAllergens] = useState<string[]>(["peanut"]);
  const [budget, setBudget] = useState(500);
  const [authError, setAuthError] = useState("");
  const [authPending, setAuthPending] = useState(false);
  const [setupPending, setSetupPending] = useState(false);
  const [view, setView] = useState<"browse" | "orders">("browse");
  const [cartOpen, setCartOpen] = useState(false);
  const [genieOpen, setGenieOpen] = useState(false);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryEmail, setRecoveryEmail] = useState("");
  const [recoveryFeedback, setRecoveryFeedback] = useState<{ message: string; success: boolean } | null>(null);
  const [recoveryPending, setRecoveryPending] = useState(false);
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [locationOpen, setLocationOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const [pendingCoords, setPendingCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locationFeedback, setLocationFeedback] = useState<{ kind: "success" | "info" | "error"; text: string } | null>(null);
  const [areaFilter, setAreaFilter] = useState("");

  // Catalog & cart & orders
  const [restaurants, setRestaurants] = useState<UiRestaurant[]>([]);
  const [selectedRestaurant, setSelectedRestaurant] = useState<UiRestaurant | null>(null);
  const [menuDishes, setMenuDishes] = useState<UiDish[]>([]);
  const [blockedInfo, setBlockedInfo] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [cuisine, setCuisine] = useState("");
  const [quickDelivery, setQuickDelivery] = useState(false);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState(false);
  const [menuLoading, setMenuLoading] = useState(false);
  const [menuError, setMenuError] = useState(false);
  const catalogRequest = useRef<AbortController | null>(null);
  const menuRequest = useRef<AbortController | null>(null);
  const [cart, setCart] = useState<Cart | null>(null);
  const [pricing, setPricing] = useState({ subtotal: 0, delivery_fee: 0, taxes: 0, total: 0 });
  const [cartEta, setCartEta] = useState<number | null>(null);
  const [preview, setPreview] = useState<OrderPreviewState | null>(null);
  const [highValueChecked, setHighValueChecked] = useState(false);
  const [activeOrder, setActiveOrder] = useState<OrderRecord | null>(null);
  const [orderHistory, setOrderHistory] = useState<OrderRecord[]>([]);
  const [groupCode, setGroupCode] = useState<string | null>(null);

  // Chat & voice
  const [messages, setMessages] = useState<UiMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "Hi! Tell me what you’re craving. I can find dishes that fit your budget, diet, and delivery time.",
    },
  ]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [listening, setListening] = useState(false);
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);
  const [statusNotice, setStatusNotice] = useState("");

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const lastBroadcastStatusRef = useRef<string>("");

  const authHeaders = useMemo(
    () => (token ? { Authorization: `Bearer ${token}` } : ({} as Record<string, string>)),
    [token],
  );

  useEffect(() => {
    const conversation = chatEndRef.current?.parentElement;
    if (genieOpen && conversation) conversation.scrollTop = conversation.scrollHeight;
  }, [messages, genieOpen]);

  async function refreshAll(overrideToken?: string) {
    const headers: Record<string, string> = overrideToken
      ? { Authorization: `Bearer ${overrideToken}` }
      : authHeaders;

    let profRes = await fetch("/api/profile", { headers });
    if (profRes.status === 401 && !overrideToken && headers.Authorization) {
      localStorage.removeItem("twiggy_token");
      setToken("");
      profRes = await fetch("/api/profile");
    }
    if (!profRes.ok) {
      setUser(null);
      setLoadingSession(false);
      return false;
    }
    const profJson = await profRes.json();
    setUser(profJson.user);
    setCity(profJson.user.city);
    setStreet(profJson.user.address.street);
    setDiet(profJson.user.diet);
    setAllergens(profJson.user.allergens);
    setBudget(profJson.user.budget);

    const [restRes, cartRes, ordRes] = await Promise.all([
      !searchQuery && !cuisine && !quickDelivery
        ? fetch("/api/restaurants?city=" + encodeURIComponent(profJson.user.city), { headers })
        : Promise.resolve(null),
      fetch("/api/cart", { headers }),
      fetch("/api/orders", { headers }),
    ]);

    if (restRes?.ok && !catalogRequest.current) {
      const rj = await restRes.json();
      setRestaurants(rj.restaurants || []);
    }
    if (cartRes.ok) {
      const cj = await cartRes.json();
      setCart(cj.cart);
      setPricing(cj.pricing);
      setCartEta(cj.eta_minutes);
    }
    if (ordRes.ok) {
      const oj = await ordRes.json();
      const orders = (oj.orders || []) as OrderRecord[];
      setOrderHistory(orders);
      setActiveOrder((current) => orders.find((order) => order.order_id === current?.order_id) ?? orders[0] ?? null);
    }
    setLoadingSession(false);
    return true;
  }

  useEffect(() => {
    const saved = typeof window !== "undefined" ? localStorage.getItem("twiggy_token") || "" : "";
    if (saved) setToken(saved);
    refreshAll(saved || undefined).catch(() => setLoadingSession(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // G3: Live order tracking via SSE pushed straight into chat and right tracker
  const activeOrderId = activeOrder?.order_id;
  const activeOrderStatus = activeOrder?.status;
  useEffect(() => {
    if (!activeOrderId || activeOrderStatus === "DELIVERED" || activeOrderStatus === "CANCELLED") {
      return;
    }
    const url = `/api/orders/${activeOrderId}/stream`;
    const es = new EventSource(url);
    es.addEventListener("order_status", (event) => {
      try {
        const parsed = JSON.parse((event as MessageEvent).data) as { order: OrderRecord };
        setActiveOrder(parsed.order);
        setOrderHistory((history) => history.map((order) => order.order_id === parsed.order.order_id ? parsed.order : order));
        if (lastBroadcastStatusRef.current !== `${parsed.order.order_id}:${parsed.order.status}`) {
          lastBroadcastStatusRef.current = `${parsed.order.order_id}:${parsed.order.status}`;
          setMessages((prev) => [
            ...prev,
            {
              id: `sse_${Date.now()}`,
              role: "system_event",
              content: `Live order ${parsed.order.order_id} (${parsed.order.restaurant_name}): status updated to ${parsed.order.status}`,
            },
          ]);
        }
      } catch {
        // ignore parse errors
      }
    });
    return () => es.close();
  }, [activeOrderId, activeOrderStatus]);

  async function authenticate(endpoint: string, payload: Record<string, unknown>, guest = false) {
    setAuthError("");
    setAuthPending(true);
    try {
      const response = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!response.ok) {
        setAuthError(data.error || "Could not start your session.");
        return;
      }
      if (guest) document.cookie = "twiggy_token=" + encodeURIComponent(data.token) + "; path=/; max-age=604800; SameSite=Lax";
      localStorage.setItem("twiggy_token", data.token);
      setToken(data.token);
      await refreshAll(data.token);
    } catch {
      setAuthError("Could not connect. Please try again.");
    } finally {
      setAuthPending(false);
    }
  }

  async function quickStartDemo() {
    await authenticate("/api/eval/token", { diet, allergens, city, budget }, true);
  }

  async function handleAuthSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (authPending) return;
    const payload = authMode === "signup"
      ? { email, password, name }
      : { email, password };
    await authenticate("/api/auth/" + authMode, payload);
  }

  async function sendRecoveryEmail(event: React.FormEvent) {
    event.preventDefault();
    if (recoveryPending) return;
    setRecoveryFeedback(null);
    setRecoveryPending(true);
    try {
      const response = await fetch("/api/auth/forgot-password", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: recoveryEmail }),
      });
      const data = await response.json();
      setRecoveryFeedback({
        message: response.ok ? data.message : data.error || "Could not request a reset link.",
        success: response.ok,
      });
    } catch {
      setRecoveryFeedback({ message: "Could not connect. Please try again.", success: false });
    } finally {
      setRecoveryPending(false);
    }
  }

  async function handleLogout() {
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("Sign out failed");
      localStorage.removeItem("twiggy_token");
      window.location.reload();
    } catch {
      setStatusNotice("Could not sign out. Try again.");
    }
  }

  async function saveProfileSettings(patch: {
    city: string; diet: DietType; allergens: string[]; budget: number; street?: string; lat?: number; lng?: number; completeSetup?: true; notice?: string;
  }) {
    setSetupPending(true);
    setStatusNotice("");
    try {
      const { notice, ...payload } = patch;
      const response = await fetch("/api/profile", {
        method: "PATCH", headers: { "Content-Type": "application/json", ...authHeaders }, body: JSON.stringify(payload),
      });
      if (!response.ok) {
        setStatusNotice("Could not save your preferences. Check the address and budget.");
        return;
      }
      setPreview(null);
      setHighValueChecked(false);
      setPreferencesOpen(false);
      setLocationOpen(false);
      setPendingCoords(null);
      await refreshAll();
      if (!patch.completeSetup) {
        if (selectedRestaurant && selectedRestaurant.city === patch.city) await openMenu(selectedRestaurant);
        else setSelectedRestaurant(null);
        await searchCatalog(searchQuery, cuisine, quickDelivery, patch.city);
        setStatusNotice(notice || "Preferences saved.");
      }
    } catch {
      setStatusNotice("Could not save your preferences. Please try again.");
    } finally {
      setSetupPending(false);
    }
  }

  async function detectCurrentLocation(autoSave = false) {
    if (locating) return;
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setLocationFeedback({ kind: "error", text: "Location detection is not supported in this browser." });
      return;
    }

    setLocating(true);
    setLocationFeedback(null);

    try {
      const position = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 60000,
        });
      });

      const { latitude, longitude } = position.coords;
      const res = await fetch(
        `/api/location/reverse?lat=${encodeURIComponent(latitude)}&lng=${encodeURIComponent(longitude)}`,
      );
      if (!res.ok) {
        throw new Error("Could not resolve your coordinates");
      }
      const data = (await res.json()) as {
        city: string;
        street: string;
        lat: number;
        lng: number;
        detected_area: string;
        snapped_to_nearest: boolean;
      };

      setCity(data.city);
      setStreet(data.street);
      setPendingCoords({ lat: data.lat, lng: data.lng });

      const noticeText = data.snapped_to_nearest
        ? `Detected ${data.detected_area} — delivery is live in 6 hubs, switched to nearest hub (${data.city}).`
        : `Located ${data.street}`;

      setLocationFeedback({
        kind: data.snapped_to_nearest ? "info" : "success",
        text: noticeText,
      });

      if (autoSave) {
        await saveProfileSettings({
          city: data.city,
          diet,
          allergens,
          budget,
          street: data.street,
          lat: data.lat,
          lng: data.lng,
          notice: noticeText,
        });
      }
    } catch (err) {
      const geoErr = err as { code?: number; message?: string };
      let message = "Could not detect your location. Please pick an area or enter your street manually.";
      if (geoErr?.code === 1) {
        message = "Location permission was denied. Allow browser location access or pick a neighbourhood below.";
      } else if (geoErr?.code === 2) {
        message = "Location signal is unavailable right now. Choose an area manually below.";
      } else if (geoErr?.code === 3) {
        message = "Location lookup timed out. Try again or pick an area below.";
      }
      setLocationFeedback({ kind: "error", text: message });
    } finally {
      setLocating(false);
    }
  }

  async function searchCatalog(query: string, category = cuisine, fast = quickDelivery, cityOverride = user?.city ?? city) {
    setSearchQuery(query);
    setCuisine(category);
    setQuickDelivery(fast);
    setCatalogLoading(true);
    setCatalogError(false);
    catalogRequest.current?.abort();
    const request = new AbortController();
    catalogRequest.current = request;
    const filters = new URLSearchParams({ city: cityOverride, query, cuisine: category, limit: "24" });
    if (fast) filters.set("max_eta_minutes", "30");
    try {
      const response = await fetch("/api/restaurants?" + filters, { headers: authHeaders, signal: request.signal });
      if (!response.ok) throw new Error("Could not load restaurants");
      const data = await response.json();
      if (!request.signal.aborted) setRestaurants(data.restaurants || []);
    } catch {
      if (!request.signal.aborted) setCatalogError(true);
    } finally {
      if (catalogRequest.current === request) {
        catalogRequest.current = null;
        setCatalogLoading(false);
      }
    }
  }

  async function openMenu(restaurant: UiRestaurant) {
    setSelectedRestaurant(restaurant);
    setMenuDishes([]);
    setBlockedInfo([]);
    setMenuLoading(true);
    setMenuError(false);
    window.scrollTo({ top: 0, behavior: "instant" });
    menuRequest.current?.abort();
    const request = new AbortController();
    menuRequest.current = request;
    try {
      const response = await fetch("/api/restaurants/" + encodeURIComponent(restaurant.id) + "/menu", {
        headers: authHeaders, signal: request.signal,
      });
      if (!response.ok) throw new Error("Could not load menu");
      const data = await response.json();
      if (request.signal.aborted) return;
      setMenuDishes(data.safe_dishes || []);
      setBlockedInfo((data.blocked_matches || []).map((entry: { dish_name: string; code: string }) => entry.dish_name + " · " + entry.code.toLowerCase().replaceAll("_", " ")));
    } catch {
      if (!request.signal.aborted) setMenuError(true);
    } finally {
      if (menuRequest.current === request) setMenuLoading(false);
    }
  }

  async function clearCart() {
    const response = await fetch("/api/cart", { method: "DELETE", headers: authHeaders }).catch(() => null);
    if (!response?.ok) {
      setStatusNotice("Could not clear the cart. Please try again.");
      return;
    }
    setPreview(null);
    setStatusNotice("");
    await refreshAll();
  }

  async function copyMcpToken() {
    try {
      await navigator.clipboard.writeText(token);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 1800);
    } catch {
      setStatusNotice("Could not copy the token in this browser.");
    }
  }

  async function manualAddDish(dishId: string) {
    setStatusNotice("");
    const res = await fetch("/api/cart", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify({ dish_id: dishId, quantity: 1, replace_cart: true }),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatusNotice(data.error || "Blocked by safety rule");
      return;
    }
    setCart(data.cart);
    setPricing(data.pricing);
    setPreview(null);
    await refreshAll();
  }

  async function manualQty(dishId: string, qty: number) {
    setStatusNotice("");
    try {
      const res = await fetch("/api/cart", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({ dish_id: dishId, quantity: qty }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusNotice(data.error || "Could not update the cart");
      } else {
        setCart(data.cart);
        setPricing(data.pricing);
      }
      setPreview(null);
      await refreshAll();
    } catch {
      setStatusNotice("Could not update the cart. Try again.");
    }
  }

  async function handlePreviewCheckout() {
    const res = await fetch("/api/orders/preview", { method: "POST", headers: authHeaders });
    const data = await res.json();
    if (!res.ok) {
      setStatusNotice(data.error || "Could not preview order");
      return;
    }
    setPreview(data);
    setHighValueChecked(false);
  }

  async function handleConfirmOrder() {
    if (!preview) return;
    const res = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify({
        confirmation_id: preview.confirmation_id,
        confirm_high_value: preview.requires_high_value_confirm ? highValueChecked : false,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      if (data.code !== "HIGH_VALUE_CONFIRMATION_REQUIRED") {
        setPreview(null);
        setHighValueChecked(false);
      }
      setStatusNotice(data.error || "Order rejected");
      return;
    }
    setPreview(null);
    setCartOpen(false);
    setView("orders");
    setActiveOrder(data.order);
    await refreshAll();
  }

  async function handleOrderAction(orderId: string, action: "advance" | "cancel") {
    const res = await fetch(`/api/orders/${orderId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify({ action }),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatusNotice(data.error || "Action failed");
      return;
    }
    setActiveOrder(data.order);
    await refreshAll();
  }

  async function createGroupLink() {
    const res = await fetch("/api/group", { method: "POST", headers: authHeaders });
    if (res.ok) {
      const data = await res.json();
      setGroupCode(data.group.code);
    }
  }

  async function syncGroupCart() {
    if (!groupCode) return;
    const res = await fetch(`/api/group/${groupCode}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify({ action: "sync_to_host_cart" }),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatusNotice(data.error || "Could not sync group cart");
      return;
    }
    await refreshAll();
    setStatusNotice("Synced group items into your cart");
  }

  async function sendMessage(textToSend?: string) {
    const content = (textToSend ?? input).trim();
    if (!content || streaming) return;

    const userMsg: UiMessage = { id: `u_${Date.now()}`, role: "user", content };
    const assistantId = `a_${Date.now() + 1}`;
    const historyForApi = [...messages, userMsg]
      .filter((m) => m.role === "user" || m.role === "assistant")
      .filter((m) => m.content.trim())
      .slice(-15)
      .map((m) => ({ role: m.role as "user" | "assistant", content: m.content.slice(0, 4000) }));
    const previousChatMessage = messages.filter((m) => m.role !== "system_event").at(-1);
    const checkoutId = previousChatMessage?.checkout_id;

    setMessages((prev) => [
      ...prev,
      userMsg,
      { id: assistantId, role: "assistant", content: "", traces: [] },
    ]);
    if (!textToSend) setInput("");
    setStreaming(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({ messages: historyForApi, checkout_id: checkoutId }),
      });

      if (!res.ok) {
        const errData = (await res.json().catch(() => null)) as { error?: string } | null;
        if (res.status === 401) {
          localStorage.removeItem("twiggy_token");
          setToken("");
          setUser(null);
          setGenieOpen(false);
          const msg = errData?.error || "Your session expired. Please sign in again.";
          setAuthError(msg);
          throw new Error(msg);
        }
        throw new Error(
          errData?.error ||
            (res.status === 504
              ? "Genie took too long to respond. Please try again."
              : `Unable to reach Genie agent (HTTP ${res.status}).`),
        );
      }
      if (!res.body) {
        throw new Error("Genie returned an empty response stream. Please try again.");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.trim()) continue;
          const ev = JSON.parse(line);
          if (ev.type === "text_delta") {
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + ev.delta } : m)),
            );
          } else if (ev.type === "tool_end") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, traces: [...(m.traces || []), ev.trace] } : m,
              ),
            );
          } else if (ev.type === "cart_update") {
            const c = ev.cart as Cart;
            setCart(c);
            const sub = c?.subtotal ?? 0;
            const hasItems = (c?.items?.length ?? 0) > 0;
            const deliv = hasItems ? (sub >= 399 ? 0 : 29) : 0;
            const tax = hasItems ? Math.round(sub * 0.05) : 0;
            setPricing({ subtotal: sub, delivery_fee: deliv, taxes: tax, total: sub + deliv + tax });
            setPreview(null);
          } else if (ev.type === "order_update") {
            setActiveOrder(ev.order);
            refreshAll();
          } else if (ev.type === "done") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      content: ev.reply,
                      traces: ev.traces,
                      checkout_id: ev.checkout_id,
                      provider: ev.provider,
                      model: ev.model,
                      latency_ms: ev.latency_ms,
                    }
                  : m,
              ),
            );
            if (ttsEnabled && typeof window !== "undefined" && "speechSynthesis" in window) {
              const utter = new SpeechSynthesisUtterance(ev.reply);
              utter.lang = "en-IN";
              window.speechSynthesis.speak(utter);
            }
            refreshAll();
          } else if (ev.type === "error") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: `Error: ${ev.error}` } : m,
              ),
            );
          }
        }
      }
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? { ...m, content: err instanceof Error ? err.message : "Agent request failed" }
            : m,
        ),
      );
    } finally {
      setStreaming(false);
    }
  }

  function startVoiceInput() {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      setStatusNotice("Voice input requires Chrome/Edge Web Speech API");
      return;
    }
    const rec = new SR();
    rec.lang = "en-IN";
    rec.interimResults = false;
    setListening(true);
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || "";
      if (transcript) {
        setInput(transcript);
        sendMessage(transcript);
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  }


  if (loadingSession) return <main className="page-state"><Brand /><p>Getting your table ready…</p></main>;

  const profileFields = () => (
    <div className="form-fields">
      <div className="form-pair">
        <label>Delivery city
          <select value={city} onChange={(event) => { setCity(event.target.value); setStreet(""); setPendingCoords(null); setLocationFeedback(null); }}>
            {CITIES.map((value) => <option key={value}>{value}</option>)}
          </select>
        </label>
        <label>Diet
          <select value={diet} onChange={(event) => setDiet(event.target.value as DietType)}>
            {DIETS.map((value) => <option key={value} value={value}>{dietLabel(value)}</option>)}
          </select>
        </label>
      </div>
      <div className="address-field-wrap">
        <div className="address-field-head">
          <label htmlFor="profile-street-input">Delivery address</label>
          <button type="button" className="text-button locate-inline-btn" disabled={locating} onClick={() => void detectCurrentLocation(false)}>
            <LocateFixed size={14} /> {locating ? "Locating…" : "Locate me"}
          </button>
        </div>
        <input id="profile-street-input" placeholder="Street and neighbourhood" autoComplete="street-address" maxLength={200}
          value={street} onChange={(event) => { setStreet(event.target.value); setPendingCoords(null); }} />
        {locationFeedback && <p className={`feedback ${locationFeedback.kind === "error" ? "is-error" : locationFeedback.kind === "success" ? "recovery-success" : ""}`} role="status">{locationFeedback.text}</p>}
      </div>
      <label>Usual budget (₹)
        <input type="number" min={1} step={1} value={budget || ""} onChange={(event) => setBudget(Number(event.target.value))} placeholder="Default budget ₹" />
      </label>
      <fieldset className="allergen-field">
        <legend>Allergens to avoid</legend>
        <div className="filter-row">
          {ALLERGENS.map((allergen) => <button key={allergen} type="button" className="filter-chip" aria-pressed={allergens.includes(allergen)}
            onClick={() => setAllergens((values) => values.includes(allergen) ? values.filter((value) => value !== allergen) : [...values, allergen])}>
            {allergen.replaceAll("_", " ")}
          </button>)}
        </div>
      </fieldset>
    </div>
  );

  if (!user) return (
    <main className="auth-shell">
      <header className="auth-header"><Brand /></header>
      <div className="auth-layout">
        <section className="auth-story">
          <FoodImage src="/food/hero.webp" priority sizes="(max-width: 760px) 100vw, 55vw" />
          <div className="auth-story-content">
            <div className="hero-location"><MapPin size={15} /> Food delivery in six Indian cities</div>
            <h1>What are you<br />craving?</h1>
            <p>Find something delicious nearby, or tell Genie what you’re in the mood for.</p>
          </div>
        </section>
        <section className="auth-card">
          <div className="auth-heading"><h2>{authMode === "login" ? "Welcome back" : "Create an account"}</h2>
            <p>{authMode === "login" ? "Log in to order from your favourite places." : "Create your account to start ordering."}</p>
          </div>
          <div className="auth-switch" data-mode={authMode}>
            <span className="auth-switch-indicator" aria-hidden="true" />
            <button type="button" aria-pressed={authMode === "login"} onClick={() => { setAuthMode("login"); setAuthError(""); }}>Log In</button>
            <button type="button" aria-pressed={authMode === "signup"} onClick={() => { setAuthMode("signup"); setAuthError(""); }}>Sign Up</button>
          </div>
          <form className="form-fields" onSubmit={handleAuthSubmit}>
            {authMode === "signup" && <label>Full name<input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Name" required /></label>}
            <label>Email<input type="email" autoComplete="email" placeholder="Email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
            <PasswordField key={authMode} value={password} onChange={setPassword}
              autoComplete={authMode === "login" ? "current-password" : "new-password"} minLength={authMode === "signup" ? 6 : undefined} />
            {authMode === "login" && <button className="text-button forgot-password" type="button" onClick={() => {
              setRecoveryEmail(email);
              setRecoveryFeedback(null);
              setRecoveryOpen(true);
            }}>Forgot password?</button>}
            {authError && <p className="feedback is-error" role="alert">{authError}</p>}
            <button className="button primary wide" type="submit" disabled={authPending}>{authMode === "signup" ? "Create account" : "Log in"}<ArrowRight size={17} /></button>
          </form>
          <div className="auth-divider"><span>or</span></div>
          <button className="button secondary wide" type="button" disabled={authPending} onClick={quickStartDemo}>Continue as guest <ArrowRight size={16} /></button>
        </section>
      </div>
      {recoveryOpen && <ShopDialog title="Reset your password" close={() => setRecoveryOpen(false)}>
        {recoveryFeedback?.success ? <p role="status" className="feedback recovery-success">{recoveryFeedback.message}</p> :
          <form className="form-fields" onSubmit={sendRecoveryEmail}>
            <p>Enter the email address you use for Twiggy Genie.</p>
            <label>Account email<input autoComplete="email" type="email" required value={recoveryEmail} onChange={(event) => setRecoveryEmail(event.target.value)} /></label>
            {recoveryFeedback && <p className="feedback is-error" role="alert">{recoveryFeedback.message}</p>}
            <button type="submit" className="button primary wide" disabled={recoveryPending}>{recoveryPending ? "Sending…" : "Send reset link"}</button>
          </form>}
      </ShopDialog>}
    </main>
  );

  if (user.needsPreferenceSetup) return (
    <main className="setup-page">
      <Brand />
      <section className="setup-card">
        <span className="view-icon"><MapPin size={24} /></span>
        <header className="auth-heading"><h1>Set up your delivery preferences</h1>
          <p>Tell us where to deliver and what food suits you. You can edit this any time.</p></header>
        <form className="form-fields" onSubmit={(event) => {
          event.preventDefault();
          if (!setupPending) void saveProfileSettings({ city, diet, allergens, budget, street: street.trim() || undefined, lat: pendingCoords?.lat, lng: pendingCoords?.lng, completeSetup: true });
        }}>
          {profileFields()}
          {statusNotice && <p className="feedback is-error" role="alert">{statusNotice}</p>}
          <button className="button primary wide" type="submit" disabled={setupPending}>{setupPending ? "Saving…" : "Save and explore"}<ArrowRight size={17} /></button>
        </form>
      </section>
    </main>
  );

  const cartCount = cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0;
  const hasFilters = Boolean(searchQuery || cuisine || quickDelivery);
  const shippingLabel = user.address.street;
  const menuCover = selectedRestaurant ? restaurantCover(selectedRestaurant.id, selectedRestaurant.cuisine) : null;
  const stages = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
  const statusNames: Record<OrderRecord["status"], string> = {
    PLACED: "Order placed", ACCEPTED: "Accepted", PREPARING: "Preparing your food", OUT_FOR_DELIVERY: "Out for delivery", DELIVERED: "Delivered", CANCELLED: "Cancelled",
  };
  const navigate = (next: typeof view) => {
    setView(next);
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  const goHome = () => {
    setSelectedRestaurant(null);
    setGenieOpen(false);
    navigate("browse");
    if (hasFilters) void searchCatalog("", "", false);
  };
  const startChat = (text?: string) => {
    setGenieOpen(true);
    if (text) void sendMessage(text);
  };

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="header-inner">
          <Brand onHome={goHome} />
          <button type="button" className="location-button" onClick={() => { setLocationFeedback(null); setAreaFilter(""); setLocationOpen(true); }} title={shippingLabel}>
            <MapPin size={19} /><span><b>Deliver to {user.city}</b><small>{shippingLabel}</small></span><ChevronDown size={14} />
          </button>
          <nav className="header-nav" aria-label="Main navigation">
            <button type="button" onClick={goHome} aria-current={view === "browse" ? "page" : undefined}>Explore</button>
            <button type="button" onClick={() => navigate("orders")} aria-current={view === "orders" ? "page" : undefined}>Orders</button>
          </nav>
          <div className="header-actions">
            <button className="button genie-button" type="button" onClick={() => startChat()} aria-haspopup="dialog" aria-expanded={genieOpen}><Sparkles size={17} /><span>Ask Genie</span></button>
            <button className="button cart-button" type="button" onClick={() => setCartOpen(true)} aria-label={"Cart, " + cartCount + " items"}><ShoppingBag size={18} /><span>Cart</span>{cartCount > 0 && <b>{cartCount}</b>}</button>
            <button className="profile-avatar" type="button" aria-label="Account and preferences" onClick={() => setPreferencesOpen(true)}>{user.name.trim().charAt(0).toUpperCase() || "T"}</button>
          </div>
        </div>
      </header>

      {statusNotice && <div className="notice-bar" role="status"><span>{statusNotice}</span><button type="button" className="icon-button" aria-label="Dismiss notice" onClick={() => setStatusNotice("")}><X size={16} /></button></div>}

      {view === "browse" && <main className="content-wrap browse-page">
        {!selectedRestaurant ? <>
          <section className="browse-hero">
            <FoodImage src="/food/hero.webp" priority sizes="(max-width: 1300px) 100vw, 1250px" />
            <div className="browse-hero-content">
              <div className="hero-location"><MapPin size={15} /> {user.city}</div>
              <h1>What are you craving?</h1>
              <form className="hero-search" role="search" onSubmit={(event) => { event.preventDefault(); void searchCatalog(searchQuery); }}>
                <Search size={21} />
                <input aria-label="Search restaurants and dishes" placeholder="Search for a dish or restaurant" value={searchQuery} onChange={(event) => { void searchCatalog(event.target.value); }} />
                {searchQuery && <button type="button" className="icon-button" aria-label="Clear search" onClick={() => { void searchCatalog(""); }}><X size={17} /></button>}
                <button className="button primary search-submit" type="submit">Search</button>
              </form>
              <button className="hero-genie" type="button" onClick={() => startChat()}><Sparkles size={16} /> Let Genie find your meal <ArrowRight size={15} /></button>
            </div>
          </section>

          <section className="cuisine-section" aria-labelledby="cuisine-heading">
            <div className="section-heading"><h2 id="cuisine-heading">Explore by cuisine</h2></div>
            <div className="cuisine-strip">
              {FOOD_CATEGORIES.map((category) => <button key={category.slug} type="button" className="cuisine-tile" aria-pressed={cuisine === category.title}
                onClick={() => { void searchCatalog(searchQuery, cuisine === category.title ? "" : category.title); }}>
                <span className="cuisine-photo"><FoodImage src={"/food/" + category.slug + ".webp"} sizes="130px" /></span><span>{category.title}</span>
              </button>)}
            </div>
          </section>

          <section className="restaurant-section" aria-labelledby="restaurants-heading">
            <div className="section-heading restaurant-heading">
              <div><h2 id="restaurants-heading">{searchQuery ? "Results for “" + searchQuery + "”" : cuisine || "Restaurants near you"}</h2>
              <p>{catalogLoading ? "Finding restaurants…" : restaurants.length + " " + (restaurants.length === 1 ? "restaurant" : "restaurants") + " · " + user.city}</p></div>
              <div className="filter-row">
                <button type="button" className="filter-chip" aria-pressed={quickDelivery} onClick={() => { void searchCatalog(searchQuery, cuisine, !quickDelivery); }}><Clock size={15} /> Under 30 min</button>
                <button type="button" className="filter-chip" onClick={() => setPreferencesOpen(true)}><SlidersHorizontal size={15} /> {dietLabel(user.diet)}</button>
                {hasFilters && <button type="button" className="text-button" onClick={() => { void searchCatalog("", "", false); }}>Clear filters</button>}
              </div>
            </div>
            {catalogError ? <div className="empty-card"><AlertTriangle /><h3>We couldn’t load restaurants</h3><button type="button" className="button secondary" onClick={() => { void searchCatalog(searchQuery); }}>Try again</button></div> :
              !restaurants.length && !catalogLoading ? <div className="empty-card"><Search /><h3>No restaurants found</h3><p>Try a different dish, cuisine, or delivery filter.</p><button type="button" className="button secondary" onClick={() => { void searchCatalog("", "", false); }}>Clear filters</button></div> :
              <div className="restaurant-grid" aria-busy={catalogLoading}>
                {restaurants.map((restaurant) => {
                  const cover = restaurantCover(restaurant.id, restaurant.cuisine);
                  return <button key={restaurant.id} type="button" className="restaurant-card" onClick={() => void openMenu(restaurant)} aria-label={restaurant.name + " (" + restaurant.id + ")"}>
                  <div className="restaurant-image"><FoodImage src={cover.src} alt={cover.dish} />
                    {cover.dish && <span className="cover-dish" title={cover.dish}>{cover.dish}</span>}
                    <span className="image-label">{restaurant.is_open ? restaurant.eta_minutes ? restaurant.eta_minutes + " min" : "Open" : "Closed"}</span>
                  </div>
                  <div className="restaurant-meta"><div><h3>{restaurant.name}</h3><p>{restaurant.cuisine}</p></div>
                    <span className="rating"><Star size={13} fill="currentColor" /> {restaurant.rating.toFixed(1)}</span>
                  </div>
                </button>;
                })}
              </div>}
          </section>
        </> : <>
          <button className="text-button back-link" type="button" onClick={() => setSelectedRestaurant(null)}><ArrowLeft size={17} /> Back to restaurants</button>
          <section className="menu-banner">
            {menuCover && <FoodImage src={menuCover.src} alt={menuCover.dish} priority sizes="100vw" />}
            <div><p>{selectedRestaurant.cuisine} · {selectedRestaurant.city}</p><h1>{selectedRestaurant.name}</h1>
              <span><Star size={15} fill="currentColor" /> {selectedRestaurant.rating.toFixed(1)}</span>
              <span><Clock size={15} /> {selectedRestaurant.is_open ? (selectedRestaurant.eta_minutes ? selectedRestaurant.eta_minutes + " min" : "Open") : "Closed"}</span>
            </div>
          </section>
          <section className="menu-section">
            <div className="section-heading"><div><h2>Menu</h2><p><ShieldCheck size={15} /> Filtered for {dietLabel(user.diet).toLowerCase()} and your allergens</p></div></div>
            {blockedInfo.length > 0 && <details className="blocked-details"><summary>{blockedInfo.length} dishes hidden by your preferences</summary><ul>{blockedInfo.map((item) => <li key={item}>{item}</li>)}</ul></details>}
            {menuLoading ? <p role="status">Loading menu…</p> : menuError ? <div className="empty-card"><p>Couldn’t load this menu.</p><button type="button" className="button secondary" onClick={() => void openMenu(selectedRestaurant)}>Try again</button></div> : menuDishes.length === 0 ? <div className="empty-card"><Utensils /><h3>No dishes match your preferences</h3></div> :
            <div className="menu-grid">{menuDishes.map((dish) => {
              const quantity = cart?.items.find((item) => item.dish_id === dish.id)?.quantity ?? 0;
              return <article className="dish-card" key={dish.id}>
                <div className="dish-content"><span className={"diet-marker " + (dish.veg_type === "veg" ? "veg" : "meat")}>{dietLabel(dish.veg_type)}</span>
                  <h3>{dish.name}</h3><p className="dish-price">{orderMoney(dish.price)}</p>
                  <p><Clock size={14} /> {dish.eta_minutes} min {dish.spice_level >= 3 && <><Flame size={15} /> Spicy</>}</p>
                </div>
                <div className="dish-actions">
                  {quantity > 0 ? <div className="stepper"><button type="button" aria-label={"Remove one " + dish.name} onClick={() => void manualQty(dish.id, quantity - 1)}><Minus size={15} /></button><b>{quantity}</b><button type="button" aria-label={"Add one " + dish.name} disabled={!selectedRestaurant.is_open || quantity >= 50} onClick={() => void manualQty(dish.id, quantity + 1)}><Plus size={15} /></button></div>
                  : <button className="button add-button" type="button" disabled={!selectedRestaurant.is_open} onClick={() => void manualAddDish(dish.id)}>Add <Plus size={16} /></button>}
                </div>
              </article>;
            })}</div>}
          </section>
        </>}
      </main>}

      {genieOpen && <ShopDialog className="genie-panel" title="Ask Genie" close={() => setGenieOpen(false)}
        headerAction={<button className="icon-button" type="button" aria-pressed={ttsEnabled} aria-label="Read responses aloud" onClick={() => setTtsEnabled((current) => !current)}>{ttsEnabled ? <Volume2 size={19} /> : <VolumeX size={19} />}</button>}>
          <section className="chat-card" aria-label="Chat with Genie">
            <div className="chat-body" role="log" aria-label="Conversation">
              {messages.map((message) => <div className={"chat-line " + message.role} key={message.id}>
                {message.role === "assistant" && <span className="chat-avatar"><Sparkles size={15} /></span>}
                <div className="chat-message">
                  <p>{message.content || "Genie is looking…"}</p>
                  {message.provider === "deterministic-fallback" && <small className="chat-mode">Limited mode</small>}
                  {message.provider === "cart-info" && <small className="chat-mode">From your cart</small>}
                  {!!message.traces?.length && <div className="tool-traces">{message.traces.map((trace) => <details key={trace.id}>
                    <summary>{trace.ok ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />} {trace.tool.replaceAll("_", " ")} <small>{trace.duration_ms} ms</small></summary>
                    <pre>{JSON.stringify({ args: trace.args, result: trace.result }, null, 2)}</pre>
                  </details>)}</div>}
                </div>
              </div>)}
              {!messages.some((message) => message.role === "user") && <div className="genie-prompts">
                {SAMPLE_PROMPTS.map((prompt) => <button className="filter-chip" key={prompt} type="button" disabled={streaming} onClick={() => startChat(prompt)}>{prompt}</button>)}
              </div>}
              <div ref={chatEndRef} />
            </div>
            <form className="chat-form" onSubmit={(event) => { event.preventDefault(); void sendMessage(); }}>
              <button className="icon-button" type="button" onClick={startVoiceInput} aria-label={listening ? "Listening" : "Voice ordering"}>{listening ? <MicOff size={19} /> : <Mic size={19} />}</button>
              <input value={input} onChange={(event) => setInput(event.target.value)} aria-label="Message Genie" placeholder="Ask Genie what’s good nearby…" />
              <button type="submit" className="button primary" aria-label="Send message" disabled={streaming || !input.trim()}><Send size={18} /></button>
            </form>
          </section>
      </ShopDialog>}

      {view === "orders" && <main className="content-wrap orders-page">
        <header className="view-title"><span className="view-icon"><ReceiptText /></span><div><h1>Your orders</h1><p>Track a delivery or revisit a past order.</p></div></header>
        {!activeOrder ? <div className="empty-card"><ShoppingBag /><h2>No orders yet</h2><button className="button primary" type="button" onClick={() => navigate("browse")}>Explore restaurants</button></div> :
          <div className="orders-layout">
            <section className="surface-card tracking-card">
              <div className="tracking-header"><div><p>{activeOrder.restaurant_name}</p><h2>{statusNames[activeOrder.status]}</h2></div><Bike size={29} /></div>
              {activeOrder.status !== "CANCELLED" && <ol className="tracking-stages">{stages.map((stage) => <li key={stage} className={activeOrder.status_history.some((entry) => entry.status === stage) ? "complete" : ""}><span>{activeOrder.status_history.some((entry) => entry.status === stage) ? <Check size={15} /> : <span />}</span><b>{statusNames[stage]}</b></li>)}</ol>}
              <div className="delivery-address"><MapPin size={18} /><span>{activeOrder.delivery_address.street}</span></div>
              <div className="receipt-lines">{activeOrder.items.map((item) => <div key={item.dish_id}><span>{item.quantity} × {item.dish_name}</span><b>{orderMoney(item.line_total)}</b></div>)}<div><span>Order total</span><b>{orderMoney(activeOrder.total)}</b></div></div>
              <div className="order-actions">
                {(activeOrder.status === "PLACED" || activeOrder.status === "ACCEPTED") && <button type="button" className="button secondary" onClick={() => void handleOrderAction(activeOrder.order_id, "cancel")}>Cancel order</button>}
                {activeOrder.status !== "DELIVERED" && activeOrder.status !== "CANCELLED" && <button className="text-button" type="button" onClick={() => void handleOrderAction(activeOrder.order_id, "advance")}>Simulate next status</button>}
              </div>
            </section>
            <aside className="surface-card order-history"><h2>Order history</h2>
              {orderHistory.map((order) => <button className="history-button" aria-pressed={activeOrder.order_id === order.order_id} key={order.order_id} type="button" onClick={() => setActiveOrder(order)}><span><b>{order.restaurant_name}</b><small>{new Date(order.created_at).toLocaleDateString("en-IN")} · {orderMoney(order.total)}</small></span><ChevronRight size={17} /></button>)}
            </aside>
          </div>}
      </main>}

      <nav className="mobile-nav" aria-label="Mobile navigation">
        <button type="button" aria-current={view === "browse" ? "page" : undefined} onClick={goHome}><Utensils size={20} /> Explore</button>
        <button type="button" aria-current={view === "orders" ? "page" : undefined} onClick={() => navigate("orders")}><ReceiptText size={20} /> Orders</button>
        <button type="button" onClick={() => setCartOpen(true)}><ShoppingBag size={20} /> Cart{cartCount > 0 && <span className="mobile-count">{cartCount}</span>}</button>
      </nav>

      <button type="button" className="genie-launcher" aria-label="Ask Genie" aria-haspopup="dialog" aria-expanded={genieOpen} onClick={() => startChat()}>
        <Sparkles size={20} aria-hidden="true" /><span className="genie-launcher-label" aria-hidden="true">Ask Genie</span>
      </button>

      {cartOpen && <ShopDialog className="cart-sheet" title={preview ? "Review your order" : "Your cart"} close={() => setCartOpen(false)}>
        {cartCount > 0 && cart ? <>
          <div className="cart-restaurant"><Store size={20} /><div><h3>{cart.restaurant_name}</h3>{cartEta !== null && <p>{cartEta} min estimated delivery</p>}</div>
            <button type="button" className="icon-button" aria-label="Clear cart" onClick={() => void clearCart()}><Trash2 size={17} /></button></div>
          <div className="cart-lines">{cart.items.map((item) => <div className="cart-line" key={item.dish_id}>
            <div><h3>{item.dish_name}</h3><p>{orderMoney(item.line_total)}</p></div>
            <div className="stepper"><button type="button" aria-label={"Remove one " + item.dish_name} onClick={() => void manualQty(item.dish_id, item.quantity - 1)}><Minus size={15} /></button><b>{item.quantity}</b>
              <button type="button" aria-label={"Add one " + item.dish_name} disabled={item.quantity >= 50} onClick={() => void manualQty(item.dish_id, item.quantity + 1)}><Plus size={15} /></button></div>
          </div>)}</div>
          <div className="delivery-address"><MapPin size={19} /><div><b>Delivery to {user.city}</b><p>{shippingLabel}</p></div></div>
          <div className="bill"><h3>Bill details</h3><dl><div><dt>Item subtotal</dt><dd>{orderMoney(pricing.subtotal)}</dd></div><div><dt>Delivery fee</dt><dd>{orderMoney(pricing.delivery_fee)}</dd></div><div><dt>Taxes</dt><dd>{orderMoney(pricing.taxes)}</dd></div><div><dt>To pay</dt><dd>{orderMoney(preview?.total ?? pricing.total)}</dd></div></dl></div>
          {preview ? <><div className="checkout-ready"><CheckCircle2 size={18} /> Ready to place your order</div>
            {preview.warnings.map((warning) => <p className="feedback" key={warning}>{warning}</p>)}
            {preview.requires_high_value_confirm && <label className="check-label"><input type="checkbox" checked={highValueChecked} onChange={(event) => setHighValueChecked(event.target.checked)} /> I confirm the total above ₹2,000</label>}
            <button type="button" className="button primary wide" disabled={preview.requires_high_value_confirm && !highValueChecked} onClick={() => void handleConfirmOrder()}>Place order <span>{orderMoney(preview.total)}</span></button>
          </> : <button type="button" className="button primary wide" onClick={() => void handlePreviewCheckout()}>Review order <ArrowRight size={17} /></button>}
        </> : <div className="empty-card cart-empty"><ShoppingBag /><h3>Your cart is empty</h3><p>Add something from a restaurant to get started.</p><button type="button" className="button primary" onClick={() => { setCartOpen(false); navigate("browse"); }}>Explore restaurants</button></div>}
        {statusNotice && <p role="status" className="feedback">{statusNotice}</p>}
        <div className="group-shortcut"><Share2 size={19} /><div><b>Ordering together?</b>{groupCode ? <div><a href={"/group/" + groupCode} target="_blank" rel="noreferrer">Open shared order</a><button className="text-button" type="button" onClick={() => void syncGroupCart()}>Sync to cart</button></div> : <button className="text-button" type="button" onClick={() => void createGroupLink()}>Start a shared order</button>}</div></div>
      </ShopDialog>}

      {locationOpen && <ShopDialog className="location-dialog" title="Choose delivery location" close={() => setLocationOpen(false)}>
        <button type="button" className="locate-card" disabled={locating || setupPending} onClick={() => void detectCurrentLocation(true)}>
          <span className="locate-card-icon"><LocateFixed size={20} /></span>
          <span className="locate-card-copy">
            <b>{locating ? "Detecting your location…" : "Use current location"}</b>
            <small>Using GPS to find restaurants & live delivery ETAs near you</small>
          </span>
          <Navigation size={16} />
        </button>

        {locationFeedback && (
          <p className={`feedback ${locationFeedback.kind === "error" ? "is-error" : locationFeedback.kind === "success" ? "recovery-success" : ""}`} role="status">
            {locationFeedback.text}
          </p>
        )}

        <form className="form-fields" onSubmit={(event) => {
          event.preventDefault();
          void saveProfileSettings({
            city,
            diet,
            allergens,
            budget,
            street: street.trim() || undefined,
            lat: pendingCoords?.lat,
            lng: pendingCoords?.lng,
            notice: `Delivery location set to ${street.trim() || city}.`,
          });
        }}>
          <div className="form-pair">
            <label>Delivery city
              <select value={city} onChange={(event) => { setCity(event.target.value); setStreet(""); setPendingCoords(null); setAreaFilter(""); setLocationFeedback(null); }}>
                {CITIES.map((value) => <option key={value}>{value}</option>)}
              </select>
            </label>
            <label>Filter areas
              <input placeholder={`Search in ${city}…`} value={areaFilter} onChange={(event) => setAreaFilter(event.target.value)} />
            </label>
          </div>

          <div className="hub-area-section">
            <span className="hub-area-label">Popular areas in {city}</span>
            <div className="filter-row">
              {(CITY_NEIGHBORHOODS[city] ?? [])
                .filter((hub) => !areaFilter.trim() || `${hub.area} ${hub.street}`.toLowerCase().includes(areaFilter.trim().toLowerCase()))
                .map((hub) => (
                  <button
                    key={hub.area}
                    type="button"
                    className="filter-chip"
                    aria-pressed={street === hub.street}
                    disabled={setupPending}
                    onClick={() => {
                      setStreet(hub.street);
                      setPendingCoords({ lat: hub.lat, lng: hub.lng });
                      void saveProfileSettings({
                        city,
                        diet,
                        allergens,
                        budget,
                        street: hub.street,
                        lat: hub.lat,
                        lng: hub.lng,
                        notice: `Delivery location set to ${hub.street}.`,
                      });
                    }}
                  >
                    <MapPin size={13} /> {hub.area}
                  </button>
                ))}
            </div>
          </div>

          <label>Delivery address
            <input placeholder="Flat / house no., street and neighbourhood" autoComplete="street-address" maxLength={200}
              value={street} onChange={(event) => { setStreet(event.target.value); setPendingCoords(null); }} />
          </label>
          <button className="button primary wide" type="submit" disabled={setupPending || locating}>
            {setupPending ? "Saving location…" : "Confirm location"}
          </button>
        </form>
      </ShopDialog>}

      {preferencesOpen && <ShopDialog title="Account & preferences" close={() => setPreferencesOpen(false)}>
        <div className="profile-summary"><span className="profile-avatar">{user.name.charAt(0).toUpperCase()}</span><div><b>{user.name}</b>{!user.isEvalUser && <p>{user.email}</p>}</div></div>
        <form onSubmit={(event) => { event.preventDefault(); void saveProfileSettings({ city, diet, allergens, budget, street: street.trim() || undefined, lat: pendingCoords?.lat, lng: pendingCoords?.lng }); }} className="form-fields">
          {profileFields()}
          <button className="button primary wide" type="submit" disabled={setupPending}>Save preferences</button>
        </form>
        {statusNotice && <p role="status" className="feedback">{statusNotice}</p>}
        <div className="account-actions">
          <button type="button" className="button secondary" onClick={() => void copyMcpToken()}><Copy size={16} /> {copiedToken ? "Copied" : "Copy MCP token"}</button>
          <button type="button" className="button secondary" onClick={() => void handleLogout()}><LogOut size={16} /> Sign out</button>
        </div>
      </ShopDialog>}
    </div>
  );
}

