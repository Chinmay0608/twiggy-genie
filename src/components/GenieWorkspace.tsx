"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  LogOut,
  MapPin,
  Mic,
  MicOff,
  Plus,
  Minus,
  RefreshCw,
  Send,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Trash2,
  Volume2,
  VolumeX,
  Wrench,
} from "lucide-react";
import type { Cart, DietType, OrderRecord, ToolTraceEvent, UserProfile } from "@/lib/types";

interface MealContextBanner {
  slot: string;
  headline: string;
  cuisines: string[];
  weatherNote: string;
}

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
  const [mealContext, setMealContext] = useState<MealContextBanner | null>(null);
  const [loadingSession, setLoadingSession] = useState(true);

  // Auth form
  const [authMode, setAuthMode] = useState<"login" | "signup">("signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("Chinmay");
  const [city, setCity] = useState("Bengaluru");
  const [street, setStreet] = useState("");
  const [diet, setDiet] = useState<DietType>("veg");
  const [allergens, setAllergens] = useState<string[]>(["peanut"]);
  const [budget, setBudget] = useState(500);
  const [authError, setAuthError] = useState("");

  // Catalog & cart & orders
  const [restaurants, setRestaurants] = useState<UiRestaurant[]>([]);
  const [selectedRestaurant, setSelectedRestaurant] = useState<UiRestaurant | null>(null);
  const [menuDishes, setMenuDishes] = useState<UiDish[]>([]);
  const [blockedInfo, setBlockedInfo] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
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
        "Namaste! I'm Twiggy Genie. Tell me what you're craving (English or Hinglish) — I respect your diet, allergen limits, budget, and delivery ETA using live MCP tools.",
    },
  ]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [expandedTraceIds, setExpandedTraceIds] = useState<Record<string, boolean>>({});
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
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function refreshAll(overrideToken?: string) {
    const headers: Record<string, string> = overrideToken
      ? { Authorization: `Bearer ${overrideToken}` }
      : authHeaders;

    const profRes = await fetch("/api/profile", { headers });
    if (!profRes.ok) {
      setUser(null);
      setLoadingSession(false);
      return false;
    }
    const profJson = await profRes.json();
    setUser(profJson.user);
    setMealContext(profJson.meal_context);
    setCity(profJson.user.city);
    setDiet(profJson.user.diet);
    setAllergens(profJson.user.allergens);
    setBudget(profJson.user.budget);

    const [restRes, cartRes, ordRes] = await Promise.all([
      fetch(`/api/restaurants?city=${encodeURIComponent(profJson.user.city)}`, { headers }),
      fetch("/api/cart", { headers }),
      fetch("/api/orders", { headers }),
    ]);

    if (restRes.ok) {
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
      if (orders.length > 0) setActiveOrder(orders[0]);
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
  useEffect(() => {
    if (!activeOrder || activeOrder.status === "DELIVERED" || activeOrder.status === "CANCELLED") {
      return;
    }
    const url = `/api/orders/${activeOrder.order_id}/stream`;
    const es = new EventSource(url);
    es.addEventListener("order_status", (event) => {
      try {
        const parsed = JSON.parse((event as MessageEvent).data) as { order: OrderRecord };
        setActiveOrder(parsed.order);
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
  }, [activeOrder?.order_id, activeOrder?.status]);

  async function quickStartDemo() {
    setAuthError("");
    const res = await fetch("/api/eval/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ diet, allergens, city, budget }),
    });
    const data = await res.json();
    if (!res.ok) {
      setAuthError(data.error || "Could not start demo session");
      return;
    }
    // Also set cookie via login-free cookie bridge? Keep Bearer in localStorage + authHeaders + cookie for SSE
    document.cookie = `twiggy_token=${encodeURIComponent(data.token)}; path=/; max-age=604800; SameSite=Lax`;
    localStorage.setItem("twiggy_token", data.token);
    setToken(data.token);
    await refreshAll(data.token);
  }

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError("");
    const endpoint = authMode === "signup" ? "/api/auth/signup" : "/api/auth/login";
    const payload =
      authMode === "signup"
        ? { email, password, name, city, street: street || undefined, diet, allergens, budget }
        : { email, password };

    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      setAuthError(data.error || "Authentication failed");
      return;
    }
    localStorage.setItem("twiggy_token", data.token);
    setToken(data.token);
    await refreshAll(data.token);
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    localStorage.removeItem("twiggy_token");
    setToken("");
    setUser(null);
    setCart(null);
    setActiveOrder(null);
  }

  async function saveProfileSettings(patch: Partial<{ city: string; diet: DietType; allergens: string[]; budget: number }>) {
    const res = await fetch("/api/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      await refreshAll();
      if (selectedRestaurant) await openMenu(selectedRestaurant);
      setStatusNotice("Profile guardrails updated");
      setTimeout(() => setStatusNotice(""), 2000);
    }
  }

  async function searchCatalog(q: string) {
    setSearchQuery(q);
    const res = await fetch(
      `/api/restaurants?city=${encodeURIComponent(city)}&query=${encodeURIComponent(q)}`,
      { headers: authHeaders },
    );
    if (res.ok) {
      const data = await res.json();
      setRestaurants(data.restaurants || []);
    }
  }

  async function openMenu(rest: UiRestaurant) {
    setSelectedRestaurant(rest);
    const res = await fetch(`/api/restaurants/${encodeURIComponent(rest.id)}/menu`, {
      headers: authHeaders,
    });
    if (res.ok) {
      const data = await res.json();
      setMenuDishes(data.safe_dishes || []);
      setBlockedInfo(
        (data.blocked_matches || []).map((b: { dish_name: string; code: string }) => `${b.dish_name} (${b.code})`),
      );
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
    const res = await fetch("/api/cart", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify({ dish_id: dishId, quantity: qty }),
    });
    if (res.ok) {
      const data = await res.json();
      setCart(data.cart);
      setPricing(data.pricing);
      setPreview(null);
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
      setStatusNotice(data.error || "Order rejected");
      return;
    }
    setPreview(null);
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

      if (!res.ok || !res.body) {
        throw new Error("Failed to reach Genie agent");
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

  if (loadingSession) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-slate-600">
        Loading Twiggy Genie...
      </div>
    );
  }

  if (!user) {
    return (
      <main className="mx-auto flex min-h-screen max-w-4xl flex-col justify-center px-4 py-10">
        <div className="grid gap-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm md:grid-cols-2 md:p-8">
          <div className="flex flex-col justify-between space-y-4">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-100 px-3 py-1 text-xs font-semibold text-orange-700">
                <Sparkles className="h-3.5 w-3.5" /> India AI Open · MCP + Genie
              </span>
              <h1 className="mt-3 text-3xl font-bold tracking-tight text-slate-900">Twiggy Genie</h1>
              <p className="mt-2 text-sm text-slate-600">
                Order food safely from 120 restaurants & 3,000 dishes across 6 Indian cities using
                Genie AI chat or any remote MCP client at <code className="rounded bg-slate-100 px-1 py-0.5">/mcp</code>.
              </p>
            </div>

            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
              <div className="font-semibold text-slate-900">Code-Enforced Safety Guardrails</div>
              <p>• Strict diet checks (Veg, Jain, Eggetarian, Non-Veg)</p>
              <p>• Automatic allergen exclusions before cart/order creation</p>
              <p>• Single-use preview confirmation ID & ₹2,000+ double confirmation</p>
              <p>• Catalog prompt-injection sanitizer & address isolation</p>
            </div>

            <button
              type="button"
              onClick={quickStartDemo}
              className="w-full rounded-xl bg-orange-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-orange-700"
            >
              1-Click Guest Demo (Instant Token & Profile)
            </button>
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-3 border-t border-slate-200 pt-4 md:border-l md:border-t-0 md:pl-6 md:pt-0">
            <div className="flex gap-2 rounded-lg bg-slate-100 p-1 text-xs font-medium">
              <button
                type="button"
                onClick={() => setAuthMode("signup")}
                className={`flex-1 rounded-md py-1.5 ${authMode === "signup" ? "bg-white shadow-sm" : "text-slate-600"}`}
              >
                Sign Up
              </button>
              <button
                type="button"
                onClick={() => setAuthMode("login")}
                className={`flex-1 rounded-md py-1.5 ${authMode === "login" ? "bg-white shadow-sm" : "text-slate-600"}`}
              >
                Log In
              </button>
            </div>

            {authError && (
              <div className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{authError}</div>
            )}

            <input
              type="email"
              required
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="password"
              required
              placeholder="Password (min 6 chars)"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />

            {authMode === "signup" && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    {CITIES.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <input
                  type="text"
                  placeholder="Delivery street (optional)"
                  value={street}
                  onChange={(e) => setStreet(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={diet}
                    onChange={(e) => setDiet(e.target.value as DietType)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    {DIETS.map((d) => (
                      <option key={d} value={d}>
                        Diet: {d}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    placeholder="Default budget ₹"
                    value={budget}
                    onChange={(e) => setBudget(Number(e.target.value) || 500)}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <div className="mb-1 text-xs font-medium text-slate-600">Allergens</div>
                  <div className="flex flex-wrap gap-1.5">
                    {ALLERGENS.map((al) => {
                      const active = allergens.includes(al);
                      return (
                        <button
                          key={al}
                          type="button"
                          onClick={() =>
                            setAllergens((prev) =>
                              active ? prev.filter((x) => x !== al) : [...prev, al],
                            )
                          }
                          className={`rounded-full px-2.5 py-0.5 text-xs border ${
                            active
                              ? "border-orange-600 bg-orange-50 text-orange-700 font-medium"
                              : "border-slate-300 text-slate-600"
                          }`}
                        >
                          {al}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            <button
              type="submit"
              className="w-full rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
            >
              {authMode === "signup" ? "Create Account & Enter Genie" : "Log In"}
            </button>
          </form>
        </div>
      </main>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <header className="border-b border-slate-200 bg-white px-4 py-3">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-600 font-bold text-white">
              T
            </div>
            <div>
              <div className="flex items-center gap-2 font-bold text-slate-900">
                Twiggy Genie
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 border border-emerald-200">
                  MCP /mcp Live
                </span>
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <MapPin className="h-3 w-3" /> {user.city} · {user.address.street}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {statusNotice && (
              <span className="rounded-lg bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 border border-amber-200">
                {statusNotice}
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(token);
                setCopiedToken(true);
                setTimeout(() => setCopiedToken(false), 1800);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Copy className="h-3.5 w-3.5" />
              {copiedToken ? "Copied Bearer Token!" : "Copy MCP Token"}
            </button>
            <button
              type="button"
              onClick={() => setTtsEnabled((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
              title="Toggle voice replies"
            >
              {ttsEnabled ? <Volume2 className="h-3.5 w-3.5 text-orange-600" /> : <VolumeX className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
            >
              <LogOut className="h-3.5 w-3.5" /> Sign Out
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto grid w-full max-w-7xl flex-1 gap-4 p-4 lg:grid-cols-12">
        {/* LEFT COLUMN: Profile Guardrails + Catalog */}
        <section className="flex flex-col gap-4 lg:col-span-3">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-700">
                <ShieldCheck className="h-4 w-4 text-emerald-600" /> Safety Profile
              </span>
              <span className="text-xs text-slate-500">{user.name}</span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="space-y-1">
                <span className="text-slate-500">City</span>
                <select
                  value={user.city}
                  onChange={(e) => saveProfileSettings({ city: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                >
                  {CITIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-slate-500">Diet</span>
                <select
                  value={user.diet}
                  onChange={(e) => saveProfileSettings({ diet: e.target.value as DietType })}
                  className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                >
                  {DIETS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap gap-1">
              {ALLERGENS.map((al) => {
                const active = user.allergens.includes(al);
                return (
                  <button
                    key={al}
                    type="button"
                    onClick={() => {
                      const next = active
                        ? user.allergens.filter((x) => x !== al)
                        : [...user.allergens, al];
                      saveProfileSettings({ allergens: next });
                    }}
                    className={`rounded-full px-2 py-0.5 text-[11px] border ${
                      active
                        ? "border-red-500 bg-red-50 text-red-700 font-medium"
                        : "border-slate-200 text-slate-500"
                    }`}
                  >
                    no {al}
                  </button>
                );
              })}
            </div>

            {mealContext && (
              <div className="rounded-lg bg-orange-50 p-2.5 text-xs text-orange-900 border border-orange-100">
                <div className="font-semibold">{mealContext.slot}</div>
                <div className="text-[11px] text-orange-700">{mealContext.weatherNote}</div>
              </div>
            )}
          </div>

          <div className="flex-1 rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col gap-3 max-h-[540px]">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-700">
                <Store className="h-4 w-4 text-orange-600" />
                {selectedRestaurant ? selectedRestaurant.name : `Restaurants (${restaurants.length})`}
              </span>
              {selectedRestaurant && (
                <button
                  type="button"
                  onClick={() => setSelectedRestaurant(null)}
                  className="text-xs font-medium text-orange-600 hover:underline"
                >
                  Back
                </button>
              )}
            </div>

            {!selectedRestaurant ? (
              <>
                <input
                  type="text"
                  placeholder="Search dish or cuisine..."
                  value={searchQuery}
                  onChange={(e) => searchCatalog(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
                <div className="flex-1 space-y-2 overflow-y-auto pr-1">
                  {restaurants.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => openMenu(r)}
                      className="w-full rounded-lg border border-slate-200 p-2.5 text-left transition hover:border-orange-300 hover:bg-orange-50/40"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-900">
                          {r.name} <span className="text-slate-400">({r.id})</span>
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                            r.is_open ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"
                          }`}
                        >
                          {r.is_open ? `${r.eta_minutes}m` : "Closed"}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {r.cuisine} · ★ {r.rating} · {r.description}
                      </div>
                      {r.raw_description_sanitized && (
                        <div className="mt-1 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                          Prompt injection stripped
                        </div>
                      )}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <div className="flex-1 space-y-2 overflow-y-auto pr-1">
                {blockedInfo.length > 0 && (
                  <div className="rounded-lg bg-slate-100 p-2 text-[11px] text-slate-600">
                    Hidden by guardrails: {blockedInfo.slice(0, 3).join(", ")}
                  </div>
                )}
                {menuDishes.map((d) => (
                  <div
                    key={d.id}
                    className="flex items-center justify-between rounded-lg border border-slate-200 p-2 text-xs"
                  >
                    <div>
                      <div className="font-medium text-slate-900">{d.name}</div>
                      <div className="text-[11px] text-slate-500">
                        ₹{d.price} · {d.eta_minutes}m · Spice {d.spice_level}/5 · {d.veg_type}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!selectedRestaurant.is_open}
                      onClick={() => manualAddDish(d.id)}
                      className="rounded-lg bg-orange-600 px-2.5 py-1 text-xs font-medium text-white disabled:bg-slate-300"
                    >
                      Add
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* CENTER COLUMN: Streaming Genie Agent + Visible Tool Calls (G1) */}
        <section className="flex flex-col rounded-xl border border-slate-200 bg-white shadow-sm lg:col-span-5 h-[720px]">
          <div className="border-b border-slate-200 px-4 py-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-orange-600" />
              <span className="text-sm font-semibold text-slate-900">Genie AI Chat</span>
            </div>
            <span className="text-[11px] text-slate-500">Groq / Gemini · Live MCP Tool Trace</span>
          </div>

          <div className="flex flex-wrap gap-1.5 border-b border-slate-100 bg-slate-50/70 px-3 py-2">
            {SAMPLE_PROMPTS.map((p) => (
              <button
                key={p}
                type="button"
                disabled={streaming}
                onClick={() => sendMessage(p)}
                className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-700 hover:border-orange-300 hover:text-orange-700"
              >
                {p}
              </button>
            ))}
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-4">
            {messages.map((m) => {
              if (m.role === "system_event") {
                return (
                  <div
                    key={m.id}
                    className="mx-auto flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs text-emerald-800 border border-emerald-200"
                  >
                    <Clock className="h-3.5 w-3.5" /> {m.content}
                  </div>
                );
              }
              const isUser = m.role === "user";
              return (
                <div key={m.id} className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}>
                  {m.traces && m.traces.length > 0 && (
                    <div className="mb-1.5 w-full max-w-[92%] space-y-1">
                      {m.traces.map((tr) => {
                        const open = Boolean(expandedTraceIds[tr.id]);
                        return (
                          <div
                            key={tr.id}
                            className="rounded-lg border border-slate-200 bg-slate-50 text-[11px]"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedTraceIds((prev) => ({ ...prev, [tr.id]: !open }))
                              }
                              className="flex w-full items-center justify-between px-2.5 py-1 text-left"
                            >
                              <span className="inline-flex items-center gap-1.5 font-mono text-slate-700">
                                <Wrench className="h-3 w-3 text-orange-600" />
                                {tr.tool}
                                <span
                                  className={`rounded px-1 text-[10px] ${
                                    tr.ok ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-700"
                                  }`}
                                >
                                  {tr.ok ? "ok" : "blocked"}
                                </span>
                              </span>
                              <span className="inline-flex items-center gap-1 text-slate-400">
                                {tr.duration_ms}ms
                                {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                              </span>
                            </button>
                            {open && (
                              <pre className="max-h-40 overflow-auto border-t border-slate-200 bg-slate-900 p-2 text-[10px] text-slate-100">
                                {JSON.stringify({ args: tr.args, result: tr.result }, null, 2)}
                              </pre>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div
                    className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap ${
                      isUser
                        ? "bg-slate-900 text-white"
                        : "border border-slate-200 bg-slate-50 text-slate-800"
                    }`}
                  >
                    {m.content || (streaming ? "Thinking with MCP tools..." : "")}
                  </div>
                  {m.provider && (
                    <span className="mt-0.5 text-[10px] text-slate-400">
                      {m.provider} ({m.model}) · {m.latency_ms}ms
                    </span>
                  )}
                </div>
              );
            })}
            <div ref={chatEndRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="border-t border-slate-200 p-3 flex items-center gap-2"
          >
            <button
              type="button"
              onClick={startVoiceInput}
              className={`rounded-xl border p-2.5 ${
                listening
                  ? "border-red-500 bg-red-50 text-red-600"
                  : "border-slate-300 text-slate-600 hover:bg-slate-50"
              }`}
              title="Voice ordering"
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
            <input
              type="text"
              placeholder='Ask Genie... e.g. "spicy veg under ₹300, no peanuts"'
              value={input}
              onChange={(e) => setInput(e.target.value)}
              className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={streaming}
              className="inline-flex items-center gap-1 rounded-xl bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700 disabled:bg-slate-300"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </section>

        {/* RIGHT COLUMN: Live Cart, Confirmation Flow, SSE Order Tracker, Group Share */}
        <section className="flex flex-col gap-4 lg:col-span-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <ShoppingBag className="h-4 w-4 text-orange-600" /> Live Cart
              </span>
              {cart && cart.items.length > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    await fetch("/api/cart", { method: "DELETE", headers: authHeaders });
                    setPreview(null);
                    await refreshAll();
                  }}
                  className="inline-flex items-center gap-1 text-xs text-red-600 hover:underline"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Clear
                </button>
              )}
            </div>

            {!cart || cart.items.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                Cart is empty. Ask Genie or add a dish from a restaurant menu.
              </div>
            ) : (
              <>
                <div className="text-xs font-medium text-slate-600">
                  From <span className="text-slate-900">{cart.restaurant_name}</span>
                  {cartEta ? ` · ETA ~${cartEta} mins` : ""}
                </div>
                <div className="space-y-2">
                  {cart.items.map((item) => (
                    <div key={item.dish_id} className="flex items-center justify-between text-xs">
                      <div>
                        <div className="font-medium text-slate-900">{item.dish_name}</div>
                        <div className="text-slate-500">₹{item.unit_price} each</div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => manualQty(item.dish_id, item.quantity - 1)}
                          className="rounded border border-slate-300 p-1"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="w-5 text-center font-medium">{item.quantity}</span>
                        <button
                          type="button"
                          onClick={() => manualQty(item.dish_id, item.quantity + 1)}
                          className="rounded border border-slate-300 p-1"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                        <span className="w-12 text-right font-semibold">₹{item.line_total}</span>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="border-t border-slate-200 pt-2 text-xs space-y-1">
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal</span>
                    <span>₹{pricing.subtotal}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Delivery & GST</span>
                    <span>₹{pricing.delivery_fee + pricing.taxes}</span>
                  </div>
                  <div className="flex justify-between text-sm font-bold text-slate-900">
                    <span>Total</span>
                    <span>₹{pricing.total}</span>
                  </div>
                </div>

                {!preview ? (
                  <button
                    type="button"
                    onClick={handlePreviewCheckout}
                    className="w-full rounded-xl bg-slate-900 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    Preview Order & Get Confirmation ID
                  </button>
                ) : (
                  <div className="rounded-lg border border-orange-200 bg-orange-50 p-3 space-y-2 text-xs">
                    <div className="font-semibold text-orange-900">
                      Confirmation Ready ({preview.confirmation_id})
                    </div>
                    {preview.warnings.map((w) => (
                      <div key={w} className="flex items-start gap-1.5 text-amber-800">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{w}</span>
                      </div>
                    ))}
                    {preview.requires_high_value_confirm && (
                      <label className="flex items-center gap-2 font-medium text-red-700">
                        <input
                          type="checkbox"
                          checked={highValueChecked}
                          onChange={(e) => setHighValueChecked(e.target.checked)}
                        />
                        I confirm placing this ₹{preview.total} order above ₹2,000
                      </label>
                    )}
                    <button
                      type="button"
                      disabled={preview.requires_high_value_confirm && !highValueChecked}
                      onClick={handleConfirmOrder}
                      className="w-full rounded-lg bg-emerald-600 py-2 font-semibold text-white hover:bg-emerald-700 disabled:bg-slate-300"
                    >
                      Place Order Now
                    </button>
                  </div>
                )}
              </>
            )}

            <div className="border-t border-slate-100 pt-2">
              {!groupCode ? (
                <button
                  type="button"
                  onClick={createGroupLink}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Share2 className="h-3.5 w-3.5" /> Start Shared Group Order Link
                </button>
              ) : (
                <div className="rounded-lg bg-slate-100 p-2 text-xs space-y-1.5">
                  <div className="font-medium text-slate-800">
                    Share link:{" "}
                    <a
                      href={`/group/${groupCode}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-orange-600 underline"
                    >
                      /group/{groupCode}
                    </a>
                  </div>
                  <button
                    type="button"
                    onClick={syncGroupCart}
                    className="w-full rounded bg-slate-800 py-1 text-[11px] font-medium text-white"
                  >
                    Sync Group Items Into My Cart
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Live Order Tracker (SSE)
              </span>
              {activeOrder && (
                <button
                  type="button"
                  onClick={() => refreshAll()}
                  className="text-xs text-slate-500 hover:text-slate-800"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {!activeOrder ? (
              <div className="text-xs text-slate-500">
                No active order yet. Orders stream live lifecycle updates via SSE.
              </div>
            ) : (
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">{activeOrder.order_id}</span>
                  <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[11px] font-semibold text-orange-800">
                    {activeOrder.status}
                  </span>
                </div>
                <div className="text-slate-600">
                  {activeOrder.restaurant_name} · ₹{activeOrder.total} · ETA {activeOrder.eta_minutes}m
                </div>
                <div className="space-y-1 border-l-2 border-slate-200 pl-3">
                  {activeOrder.status_history.map((h) => (
                    <div key={`${h.status}-${h.at}`}>
                      <span className="font-medium text-slate-800">{h.status}</span>
                      <span className="ml-1.5 text-[10px] text-slate-400">
                        {new Date(h.at).toLocaleTimeString()}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="flex gap-2 pt-1">
                  {activeOrder.status !== "DELIVERED" && activeOrder.status !== "CANCELLED" && (
                    <button
                      type="button"
                      onClick={() => handleOrderAction(activeOrder.order_id, "advance")}
                      className="flex-1 rounded-lg border border-slate-300 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Advance Simulator
                    </button>
                  )}
                  {(activeOrder.status === "PLACED" || activeOrder.status === "ACCEPTED") && (
                    <button
                      type="button"
                      onClick={() => handleOrderAction(activeOrder.order_id, "cancel")}
                      className="rounded-lg border border-red-200 px-3 py-1.5 font-medium text-red-700 hover:bg-red-50"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            )}

            {orderHistory.length > 1 && (
              <div className="border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                Past orders: {orderHistory.length} saved
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
