"use client";

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle, ArrowLeft, ArrowRight, ArrowUpDown, Bike, Check, CheckCircle2, ChevronDown, ChevronRight,
  Clock, Copy, Download, Flame, KeyRound, LocateFixed, LogOut, MapPin, Mic, MicOff, Minus, Navigation, Plus, ReceiptText, Search, Send,
  Share2, ShieldCheck, ShoppingBag, SlidersHorizontal, Sparkles, Square, Star, Store, Trash2, Utensils, Volume2, VolumeX, X,
} from "lucide-react";
import { CITY_COORDS, CITY_NEIGHBORHOODS, defaultCoordsForCity } from "@/lib/geo";
import { restaurantMatchesPreferences } from "@/lib/guardrails";
import type { InitialSessionData } from "@/lib/initial-session";
import { MENU_SORT_OPTIONS, sortMenuDishes, spiceLabel, type MenuSortOption } from "@/lib/menu-sort";
import { groupMenuDishes } from "@/lib/menu-sections";
import { calculatePricing } from "@/lib/pricing";
import type { Cart, DietType, OrderRecord, ToolTraceEvent } from "@/lib/types";
import { assignRestaurantCovers, Brand, DeliveryFeeRows, dietLabel, FoodImage, orderMoney, PasswordField, restaurantCover, ShopDialog } from "./FoodDesign";
import FoodPicker from "./FoodPicker";
import DishSearch from "./DishSearch";
import HeroBannerCarousel from "./HeroBannerCarousel";
import GenieMessageContent from "./GenieMessageContent";
import SiteFooter from "./SiteFooter";
import { useGenieVoice } from "./useGenieVoice";
import { LandingPage } from "./LandingPage";

const DELIVERY_CITIES = Object.keys(CITY_COORDS);
const SEARCH_DOCKED_KEY = "twiggy_search_docked_v1";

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
  distance_km?: number;
  matching_dishes?: UiDish[];
}

type SortOption = "rating" | "eta" | "distance";

const SORT_OPTIONS: ReadonlyArray<{ id: SortOption; label: string }> = [
  { id: "eta", label: "Fastest" },
  { id: "rating", label: "Top Rated" },
  { id: "distance", label: "Nearest" },
];

/**
 * Shared Zomato-style radio sort dropdown with draft selection and Apply/Reset actions.
 */
function SortDropdown<T extends string>({
  value,
  defaultValue,
  options,
  ariaLabel,
  onApply,
}: {
  value: T;
  defaultValue: T;
  options: ReadonlyArray<{ id: T; label: string }>;
  ariaLabel: string;
  onApply: (next: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<T>(value);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const activeLabel = options.find((option) => option.id === value)?.label;

  return (
    <div className="sort-menu-wrap" ref={wrapRef}>
      <button
        type="button"
        className="filter-chip sort-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-pressed={value !== defaultValue || open}
        onClick={() => {
          setDraft(value);
          setOpen((current) => !current);
        }}
      >
        <ArrowUpDown size={14} />
        <span>{value === defaultValue || !activeLabel ? "Sort" : `Sort: ${activeLabel}`}</span>
        <ChevronDown size={14} />
      </button>
      {open && (
        <div className="sort-popover" role="dialog" aria-label={ariaLabel}>
          <div className="sort-popover-head">Sort by</div>
          <div className="sort-options" role="radiogroup" aria-label={ariaLabel}>
            {options.map((option) => (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={draft === option.id}
                className="sort-option-row"
                onClick={() => setDraft(option.id)}
              >
                <span className="sort-radio" aria-hidden="true" />
                <span>{option.label}</span>
              </button>
            ))}
          </div>
          <div className="sort-popover-actions">
            <button
              type="button"
              className="text-button"
              onClick={() => {
                setDraft(defaultValue);
                setOpen(false);
                if (value !== defaultValue) onApply(defaultValue);
              }}
            >
              Reset
            </button>
            <button
              type="button"
              className="button primary sort-apply-btn"
              onClick={() => {
                setOpen(false);
                onApply(draft);
              }}
            >
              Apply Filter
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

interface UiMessage {
  id: string;
  role: "user" | "assistant" | "system_event";
  content: string;
  traces?: ToolTraceEvent[];
  checkout_id?: string;
  failed?: boolean;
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

const ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"];
const DIETS: DietType[] = ["veg", "jain", "eggetarian", "nonveg"];

const WELCOME_MESSAGE: UiMessage = {
  id: "welcome",
  role: "assistant",
  content: "Hi! Tell me what you’re craving. I can find dishes that fit your budget, diet, and delivery time.",
};

const SAMPLE_PROMPTS = [
  "Order something spicy under ₹300 that arrives in 30 minutes",
  "Bhai 350 ke andar kuch spicy veg bhejo jaldi",
  "What should I eat right now?",
];

interface GenieWorkspaceProps {
  initialSession?: InitialSessionData | null;
  initialView?: "browse" | "orders";
}

function initialStreetForUser(session?: InitialSessionData | null): string {
  if (!session) return "";
  const address = session.user.address.street;
  if (session.user.needsPreferenceSetup && address === defaultCoordsForCity(session.user.city).defaultStreet) {
    return "";
  }
  return address;
}

export default function GenieWorkspace({ initialSession = null, initialView = "browse" }: GenieWorkspaceProps) {
  const [user, setUser] = useState<InitialSessionData["user"] | null>(initialSession?.user ?? null);
  const [token, setToken] = useState<string>("");
  const [restoringSession, setRestoringSession] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const refreshRequest = useRef(0);

  // Auth form
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [issuedRecoveryCodes, setIssuedRecoveryCodes] = useState<string[] | null>(null);
  const [recoveryCodesCopied, setRecoveryCodesCopied] = useState(false);
  const pendingGuestReload = useRef(false);
  const [city, setCity] = useState(initialSession?.user.city ?? "Bengaluru");
  const [street, setStreet] = useState(() => initialStreetForUser(initialSession));
  const [diet, setDiet] = useState<DietType>(initialSession?.user.diet ?? "veg");
  const [allergens, setAllergens] = useState<string[]>(initialSession?.user.allergens ?? ["peanut"]);
  const [budget, setBudget] = useState(initialSession?.user.budget ?? 500);
  const [authError, setAuthError] = useState("");
  const [authSuccess, setAuthSuccess] = useState("");
  const [authPending, setAuthPending] = useState(false);
  const [setupPending, setSetupPending] = useState(false);
  const [checkoutPending, setCheckoutPending] = useState(false);
  const [view, setView] = useState<"browse" | "orders">(initialView);
  const [cartOpen, setCartOpen] = useState(false);
  const [genieOpen, setGenieOpen] = useState(false);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryEmail, setRecoveryEmail] = useState("");
  const [recoveryCodeInput, setRecoveryCodeInput] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [recoveryFeedback, setRecoveryFeedback] = useState<{ message: string; success: boolean } | null>(null);
  const [recoveryPending, setRecoveryPending] = useState(false);
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [regenPassword, setRegenPassword] = useState("");
  const [regenPending, setRegenPending] = useState(false);
  const [regenError, setRegenError] = useState("");
  const [locationOpen, setLocationOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const [pendingCoords, setPendingCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locationFeedback, setLocationFeedback] = useState<{ kind: "success" | "info" | "error"; text: string } | null>(null);
  const [areaFilter, setAreaFilter] = useState("");

  // Catalog & cart & orders
  const [restaurants, setRestaurants] = useState<UiRestaurant[]>(initialSession?.restaurants ?? []);
  const [availableDishes, setAvailableDishes] = useState<string[] | null>(
    initialSession ? initialSession.availableDishes : null,
  );
  const [selectedRestaurant, setSelectedRestaurant] = useState<UiRestaurant | null>(null);
  const [menuDishes, setMenuDishes] = useState<UiDish[]>([]);
  const [blockedDishCount, setBlockedDishCount] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchDockPhase, setSearchDockPhase] = useState<"hero" | "collapsing" | "flying" | "unfolding" | "docked">(
    initialView !== "browse" ? "docked" : "hero",
  );
  const [heroSearchFocused, setHeroSearchFocused] = useState(false);
  const [heroSearchHasDraft, setHeroSearchHasDraft] = useState(false);
  const [flyPill, setFlyPill] = useState<{
    left: number;
    top: number;
    dx: number;
    dy: number;
    launched: boolean;
  } | null>(null);
  const heroSearchSlotRef = useRef<HTMLDivElement | null>(null);
  const headerSearchSlotRef = useRef<HTMLDivElement | null>(null);
  const [cuisine, setCuisine] = useState("");
  const [quickDelivery, setQuickDelivery] = useState(false);
  const [withinBudget, setWithinBudget] = useState(true);
  const [sortBy, setSortBy] = useState<SortOption>("rating");
  const [menuSort, setMenuSort] = useState<MenuSortOption>("recommended");
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState(false);
  const [menuLoading, setMenuLoading] = useState(false);
  const [menuError, setMenuError] = useState(false);
  const catalogRequest = useRef<AbortController | null>(null);
  const menuRequest = useRef<AbortController | null>(null);
  const [cart, setCart] = useState<Cart | null>(initialSession?.cart ?? null);
  const cartRef = useRef<Cart | null>(cart);
  cartRef.current = cart;
  const cartQueueRef = useRef<Promise<void>>(Promise.resolve());
  const cartSeqRef = useRef(0);
  const [pricing, setPricing] = useState(initialSession?.pricing ?? calculatePricing(0, 0));
  const [cartEta, setCartEta] = useState<number | null>(initialSession?.cartEta ?? null);
  const [preview, setPreview] = useState<OrderPreviewState | null>(null);
  const [highValueChecked, setHighValueChecked] = useState(false);
  const [activeOrder, setActiveOrder] = useState<OrderRecord | null>(initialSession?.orders[0] ?? null);
  const [orderHistory, setOrderHistory] = useState<OrderRecord[]>(initialSession?.orders ?? []);
  const [groupCode, setGroupCode] = useState<string | null>(null);
  const [groupPending, setGroupPending] = useState(false);
  const [manualInvite, setManualInvite] = useState("");
  const groupStorageKey = user ? `twiggy_group_${user.id}` : "";
  useEffect(() => {
    setGroupCode(groupStorageKey ? localStorage.getItem(groupStorageKey) : null);
    setManualInvite("");
  }, [groupStorageKey]);

  // Chat & notifications
  const [messages, setMessages] = useState<UiMessage[]>([WELCOME_MESSAGE]);
  const reopenGenieAfterLogin = useRef(false);
  const [input, setInput] = useState("");
  const inputRef = useRef(input);
  inputRef.current = input;
  const voice = useGenieVoice(genieOpen, () => inputRef.current, setInput);
  const [streaming, setStreaming] = useState(false);
  const chatAbortRef = useRef<AbortController | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [statusNotice, setStatusNotice] = useState("");

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const lastBroadcastStatusRef = useRef<string>("");

  const menuSections = useMemo(
    () => groupMenuDishes(sortMenuDishes(menuDishes, menuSort)),
    [menuDishes, menuSort],
  );

  const authHeaders = useMemo(
    () => (token ? { Authorization: `Bearer ${token}` } : ({} as Record<string, string>)),
    [token],
  );

  useEffect(() => {
    const conversation = chatEndRef.current?.parentElement;
    if (genieOpen && conversation) conversation.scrollTop = conversation.scrollHeight;
  }, [messages, genieOpen]);

  function applyProfile(profile: InitialSessionData["user"]) {
    setUser(profile);
    setCity(profile.city);
    const address = profile.address.street;
    setStreet(profile.needsPreferenceSetup && address === defaultCoordsForCity(profile.city).defaultStreet ? "" : address);
    setDiet(profile.diet);
    setAllergens(profile.allergens);
    setBudget(profile.budget);
  }

  async function refreshAll(
    overrideToken?: string, restoreSession = false, authenticatedProfile?: InitialSessionData["user"],
  ) {
    const request = ++refreshRequest.current;
    const signal = AbortSignal.timeout(20000);
    let headers: Record<string, string> = overrideToken
      ? { Authorization: "Bearer " + overrideToken }
      : authHeaders;

    let profile = authenticatedProfile;
    if (!profile) {
      let profRes = await fetch("/api/profile", { headers, signal });
      if (request !== refreshRequest.current) return false;
      if (profRes.status === 401 && (!overrideToken || restoreSession) && headers.Authorization) {
        const saved = localStorage.getItem("twiggy_token");
        if (saved && headers.Authorization === "Bearer " + saved) localStorage.removeItem("twiggy_token");
        setToken("");
        headers = {};
        profRes = await fetch("/api/profile", { signal });
        if (request !== refreshRequest.current) return false;
      }
      if (!profRes.ok) {
        if (profRes.status === 401) setUser(null);
        return false;
      }
      profile = (await profRes.json()).user as InitialSessionData["user"];
    }
    if (request !== refreshRequest.current) return false;
    applyProfile(profile);

    const filters = new URLSearchParams({ city: profile.city, sort_by: sortBy });
    if (withinBudget && !profile.isEvalUser) filters.set("within_budget", "true");
    const shouldRefreshCatalog = !searchQuery && !cuisine && !quickDelivery;
    if (authenticatedProfile && shouldRefreshCatalog) setCatalogLoading(true);
    const load = async (path: string) => {
      try {
        const response = await fetch(path, { headers, signal });
        return response.ok ? await response.json() : null;
      } catch {
        return null;
      }
    };
    const [catalog, cartData, orderData] = await Promise.all([
      shouldRefreshCatalog ? load("/api/restaurants?" + filters) : null,
      load("/api/cart"),
      load("/api/orders"),
    ]);
    if (request !== refreshRequest.current) return false;
    if (shouldRefreshCatalog && !catalogRequest.current) {
      setRestaurants(catalog?.restaurants ?? []);
      if (Array.isArray(catalog?.available_dishes)) {
        setAvailableDishes(catalog.available_dishes);
      }
      setCatalogError(!catalog);
      setCatalogLoading(false);
    }

    if (cartData) {
      setCart(cartData.cart);
      setPricing(cartData.pricing);
      setCartEta(cartData.eta_minutes);
    }
    if (orderData) {
      const orders = (orderData.orders || []) as OrderRecord[];
      setOrderHistory(orders);
      setActiveOrder((current) => orders.find((order) => order.order_id === current?.order_id) ?? orders[0] ?? null);
    }
    return true;
  }

  useEffect(() => {
    const saved = typeof window !== "undefined" ? localStorage.getItem("twiggy_token") || "" : "";
    if (!saved) return;
    if (initialSession) {
      // The server already validated the cookie. A cached bearer can be stale or belong to another account.
      const sessionUserId = initialSession.user.id;
      const controller = new AbortController();
      void (async () => {
        try {
          const response = await fetch("/api/profile", {
            headers: { Authorization: "Bearer " + saved },
            signal: controller.signal,
          });
          const profile = response.ok ? await response.json() : null;
          if (controller.signal.aborted || localStorage.getItem("twiggy_token") !== saved) return;
          if (profile?.user?.id === sessionUserId) {
            setToken(saved);
          } else if (response.ok || response.status === 401) {
            localStorage.removeItem("twiggy_token");
          }
        } catch {
          // Requests can continue with the verified session cookie.
        }
      })();
      return () => controller.abort();
    }
    setToken(saved);
    setRestoringSession(true);
    void refreshAll(saved, true).finally(() => setRestoringSession(false)).catch(() => {});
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

  async function authenticate(
    endpoint: string, payload: Record<string, unknown>, guest = false, onReady?: (session: string) => void,
  ) {
    setAuthError("");
    setAuthPending(true);
    try {
      const response = await fetch(endpoint, {
        signal: AbortSignal.timeout(20000), method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.token || !data?.user) {
        setAuthError(data?.error || "Could not start your session. Please try again.");
        return;
      }
      if (guest) document.cookie = "twiggy_token=" + encodeURIComponent(data.token) + "; path=/; max-age=604800; SameSite=Lax";
      localStorage.setItem("twiggy_token", data.token);
      sessionStorage.removeItem(SEARCH_DOCKED_KEY);
      const hasRecoveryCodes = Array.isArray(data.recoveryCodes) && data.recoveryCodes.length > 0;
      const isGuestUpgrade = !guest && Boolean(user?.isGuest);
      if (isGuestUpgrade && !hasRecoveryCodes) {
        // Load the account workspace with its own cart, profile, and search filters.
        window.location.replace("/");
        return;
      }
      pendingGuestReload.current = isGuestUpgrade && hasRecoveryCodes;
      setSearchDockPhase("hero");
      setFlyPill(null);
      setToken(data.token);
      setAuthOpen(false);
      if (hasRecoveryCodes) {
        setRecoveryCodesCopied(false);
        setIssuedRecoveryCodes(data.recoveryCodes);
      }
      // The auth endpoint already verified the account and returned its profile.
      void refreshAll(data.token, false, data.user).catch(() => {});
      onReady?.(data.token);
      if (!hasRecoveryCodes && reopenGenieAfterLogin.current) {
        reopenGenieAfterLogin.current = false;
        setGenieOpen(true);
      }
    } catch (error) {
      setAuthError(error instanceof DOMException && error.name === "TimeoutError"
        ? "The sign-in request took too long. Please try again."
        : "Could not connect. Please try again.");
    } finally {
      setAuthPending(false);
    }
  }

  function browseAsGuest(query = "", category = "", openGenie = false) {
    if (authPending) return;
    const selectedCity = city;
    void authenticate("/api/auth/guest", { diet, allergens, city: selectedCity, budget }, true, (session) => {
      if (query || category) void searchCatalog(query, category, false, selectedCity, session);
      if (openGenie) setGenieOpen(true);
    });
  }

  function openAuth(mode: "login" | "signup") {
    setAuthMode(mode);
    setAuthError("");
    setAuthSuccess("");
    setAuthOpen(true);
  }

  function requestAccountForCheckout() {
    setCartOpen(false);
    setGenieOpen(false);
    openAuth("login");
  }

  async function handleAuthSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (authPending) return;
    setAuthSuccess("");
    const payload = authMode === "signup"
      ? { email, password, name, city }
      : { email, password };
    await authenticate("/api/auth/" + authMode, payload);
  }

  async function submitRecoveryReset(event: React.FormEvent) {
    event.preventDefault();
    if (recoveryPending) return;
    setRecoveryFeedback(null);
    if (newPassword !== confirmNewPassword) {
      setRecoveryFeedback({ message: "The passwords don’t match.", success: false });
      return;
    }
    setRecoveryPending(true);
    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: recoveryEmail,
          recoveryCode: recoveryCodeInput,
          password: newPassword,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setRecoveryFeedback({ message: data.error || "Email or recovery code is incorrect.", success: false });
        return;
      }
      localStorage.removeItem("twiggy_token");
      setRecoveryOpen(false);
      setRecoveryCodeInput("");
      setNewPassword("");
      setConfirmNewPassword("");
      setEmail(recoveryEmail);
      setPassword("");
      setAuthMode("login");
      setAuthError("");
      setAuthSuccess("Password updated! Log in with your new password.");
      setAuthOpen(true);
    } catch {
      setRecoveryFeedback({ message: "Could not connect. Please try again.", success: false });
    } finally {
      setRecoveryPending(false);
    }
  }

  async function regenerateRecoveryCodes(event: React.FormEvent) {
    event.preventDefault();
    if (regenPending) return;
    setRegenError("");
    setRegenPending(true);
    try {
      const response = await fetch("/api/auth/recovery-codes", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({ currentPassword: regenPassword }),
      });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.recoveryCodes)) {
        setRegenError(data.error || "Could not generate new recovery codes.");
        return;
      }
      setRegenPassword("");
      setPreferencesOpen(false);
      setRecoveryCodesCopied(false);
      setIssuedRecoveryCodes(data.recoveryCodes);
      await refreshAll();
    } catch {
      setRegenError("Could not connect. Please try again.");
    } finally {
      setRegenPending(false);
    }
  }

  async function copyRecoveryCodes() {
    if (!issuedRecoveryCodes?.length) return;
    try {
      await navigator.clipboard.writeText(issuedRecoveryCodes.join("\n"));
      setRecoveryCodesCopied(true);
    } catch {
      setRecoveryCodesCopied(false);
    }
  }

  function downloadRecoveryCodes() {
    if (!issuedRecoveryCodes?.length) return;
    const text = [
      "Twiggy Genie — Account Recovery Codes",
      "Keep these codes in a safe place. Each code works once.",
      "",
      ...issuedRecoveryCodes.map((code, index) => `${index + 1}. ${code}`),
      "",
    ].join("\n");
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "twiggy-genie-recovery-codes.txt";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function acknowledgeRecoveryCodes() {
    setIssuedRecoveryCodes(null);
    setRecoveryCodesCopied(false);
    if (pendingGuestReload.current) {
      pendingGuestReload.current = false;
      window.location.replace("/");
    }
  }

  async function handleLogout() {
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("Sign out failed");
      localStorage.removeItem("twiggy_token");
      sessionStorage.removeItem(SEARCH_DOCKED_KEY);
      window.location.assign("/");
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
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) {
        setStatusNotice("Could not save your preferences. Check the address and budget.");
        return;
      }
      setPreview(null);
      setHighValueChecked(false);
      setPendingCoords(null);
      catalogRequest.current?.abort();
      setCatalogLoading(true);
      setRestaurants([]);
      await refreshAll();
      if (!patch.completeSetup) {
        const nextQuery = patch.city !== user?.city ? "" : searchQuery;
        if (selectedRestaurant && selectedRestaurant.city === patch.city && restaurantMatchesPreferences(selectedRestaurant, patch)) {
          await openMenu(selectedRestaurant);
        }
        else setSelectedRestaurant(null);
        await searchCatalog(nextQuery, cuisine, quickDelivery, patch.city);
        setStatusNotice(notice || "Preferences saved.");
      }
      setPreferencesOpen(false);
      setLocationOpen(false);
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

  useLayoutEffect(() => {
    if (!user || user.needsPreferenceSetup) return;
    if (sessionStorage.getItem(SEARCH_DOCKED_KEY) === "1") {
      setSearchDockPhase((current) => (current === "docked" ? current : "docked"));
    }
  }, [user]);

  const finishSearchFlight = useCallback(() => {
    setFlyPill(null);
    setSearchDockPhase((current) => (current === "flying" ? "unfolding" : current));
  }, []);

  useEffect(() => {
    if (searchDockPhase === "docked") {
      sessionStorage.setItem(SEARCH_DOCKED_KEY, "1");
    }
  }, [searchDockPhase]);

  useEffect(() => {
    if (!user || user.needsPreferenceSetup || view !== "browse" || selectedRestaurant) return;

    if (searchDockPhase === "hero") {
      if (heroSearchFocused || heroSearchHasDraft || searchQuery.trim()) return;
      const timer = window.setTimeout(() => {
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
          setSearchDockPhase("docked");
          return;
        }
        setSearchDockPhase("collapsing");
      }, 3000);
      return () => window.clearTimeout(timer);
    }

    if (searchDockPhase === "collapsing") {
      const timer = window.setTimeout(() => {
        const from = heroSearchSlotRef.current?.getBoundingClientRect();
        const to = headerSearchSlotRef.current?.getBoundingClientRect();
        if (from && to && to.width > 0) {
          const pillSize = 44;
          const left = from.left;
          const top = from.top + Math.max(0, (from.height - pillSize) / 2);
          const toLeft = to.left + Math.max(0, (to.width - pillSize) / 2);
          const toTop = to.top + Math.max(0, (to.height - pillSize) / 2);
          const dx = toLeft - left;
          const dy = toTop - top;
          setFlyPill({ left, top, dx, dy, launched: false });
          setSearchDockPhase("flying");
        } else {
          setSearchDockPhase("docked");
        }
      }, 640);
      return () => window.clearTimeout(timer);
    }

    if (searchDockPhase === "flying") {
      let frame2 = 0;
      const frame1 = window.requestAnimationFrame(() => {
        frame2 = window.requestAnimationFrame(() => {
          setFlyPill((current) => (current ? { ...current, launched: true } : null));
        });
      });
      const fallbackTimer = window.setTimeout(finishSearchFlight, 1380);
      return () => {
        window.cancelAnimationFrame(frame1);
        if (frame2) window.cancelAnimationFrame(frame2);
        window.clearTimeout(fallbackTimer);
      };
    }

    if (searchDockPhase === "unfolding") {
      const timer = window.setTimeout(() => setSearchDockPhase("docked"), 740);
      return () => window.clearTimeout(timer);
    }
  }, [user, view, selectedRestaurant, searchDockPhase, heroSearchFocused, heroSearchHasDraft, searchQuery, finishSearchFlight]);

  async function searchCatalog(
    query: string,
    category = cuisine,
    fast = quickDelivery,
    cityOverride = user?.city ?? city,
    session?: string,
    opts?: { sort?: SortOption; withinBudget?: boolean },
  ) {
    if (query.trim() && searchDockPhase !== "docked") {
      setFlyPill(null);
      setHeroSearchFocused(false);
      setHeroSearchHasDraft(false);
      setSearchDockPhase("docked");
    }
    const nextSort = opts?.sort ?? sortBy;
    const nextWithinBudget = opts?.withinBudget ?? withinBudget;
    setSearchQuery(query);
    setCuisine(category);
    setQuickDelivery(fast);
    setSortBy(nextSort);
    setWithinBudget(nextWithinBudget);
    setCatalogLoading(true);
    setCatalogError(false);
    catalogRequest.current?.abort();
    const request = new AbortController();
    catalogRequest.current = request;
    const filters = new URLSearchParams({
      city: cityOverride,
      query,
      cuisine: category,
      sort_by: nextSort,
      limit: "24",
    });
    if (fast) filters.set("max_eta_minutes", "30");
    if (nextWithinBudget && user && !user.isEvalUser) filters.set("within_budget", "true");
    try {
      const response = await fetch("/api/restaurants?" + filters, {
        headers: session ? { Authorization: "Bearer " + session } : authHeaders, signal: request.signal,
      });
      if (!response.ok) throw new Error("Could not load restaurants");
      const data = await response.json();
      if (!request.signal.aborted) {
        setRestaurants(data.restaurants || []);
        if (Array.isArray(data.available_dishes)) {
          setAvailableDishes(data.available_dishes);
        }
      }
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
    if (searchDockPhase !== "docked") {
      setFlyPill(null);
      setSearchDockPhase("docked");
    }
    setSelectedRestaurant(restaurant);
    setMenuDishes([]);
    setBlockedDishCount(0);
    setMenuSort("recommended");
    setMenuLoading(true);
    setMenuError(false);
    window.scrollTo({ top: 0, behavior: "instant" });
    menuRequest.current?.abort();
    const request = new AbortController();
    menuRequest.current = request;
    try {
      const budgetFilter = withinBudget && user && !user.isEvalUser ? "?within_budget=true" : "";
      const response = await fetch("/api/restaurants/" + encodeURIComponent(restaurant.id) + "/menu" + budgetFilter, {
        headers: authHeaders, signal: request.signal,
      });
      if (!response.ok) throw new Error("Could not load menu");
      const data = await response.json();
      if (request.signal.aborted) return;
      setMenuDishes(data.safe_dishes || []);
      setBlockedDishCount(data.blocked_matches_count ?? 0);
    } catch {
      if (!request.signal.aborted) setMenuError(true);
    } finally {
      if (menuRequest.current === request) setMenuLoading(false);
    }
  }

  async function syncCartOnly() {
    const cartRes = await fetch("/api/cart", { headers: authHeaders }).catch(() => null);
    if (!cartRes?.ok) return;
    const cj = await cartRes.json();
    cartRef.current = cj.cart;
    setCart(cj.cart);
    setPricing(cj.pricing);
    setCartEta(cj.eta_minutes ?? null);
  }

  async function clearCart() {
    const seq = ++cartSeqRef.current;
    const current = cartRef.current;
    if (current) {
      const emptied: Cart = { ...current, restaurant_id: null, restaurant_name: null, items: [], subtotal: 0 };
      cartRef.current = emptied;
      setCart(emptied);
    }
    setPricing(calculatePricing(0, 0));
    setCartEta(null);
    setPreview(null);
    setHighValueChecked(false);
    setStatusNotice("");
    const task = cartQueueRef.current.then(async () => {
      const response = await fetch("/api/cart", { method: "DELETE", headers: authHeaders }).catch(() => null);
      if (!response?.ok) {
        setStatusNotice("Could not clear the cart. Please try again.");
        await syncCartOnly();
        return;
      }
      const data = await response.json();
      if (seq === cartSeqRef.current) {
        cartRef.current = data.cart;
        setCart(data.cart);
        setPricing(data.pricing);
        setCartEta(data.eta_minutes ?? null);
      }
    });
    cartQueueRef.current = task;
    await task;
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
    const seq = ++cartSeqRef.current;
    const task = cartQueueRef.current.then(async () => {
      const res = await fetch("/api/cart", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({ dish_id: dishId, quantity: 1, replace_cart: true }),
      }).catch(() => null);
      if (!res) {
        setStatusNotice("Could not add this dish. Try again.");
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setStatusNotice(data.error || "Blocked by safety rule");
        return;
      }
      if (seq === cartSeqRef.current) {
        cartRef.current = data.cart;
        setCart(data.cart);
        setPricing(data.pricing);
        setPreview(null);
        setHighValueChecked(false);
        const restaurant = selectedRestaurant;
        if (restaurant && restaurant.id === data.cart?.restaurant_id) {
          setCartEta(restaurant.eta_minutes ?? null);
        }
      }
    });
    cartQueueRef.current = task;
    await task;
  }

  async function manualQty(dishId: string, qty: number) {
    setStatusNotice("");
    setPreview(null);
    setHighValueChecked(false);
    const seq = ++cartSeqRef.current;
    const current = cartRef.current;
    if (current) {
      const nextItems = current.items.flatMap((item) => {
        if (item.dish_id !== dishId) return [item];
        if (qty <= 0) return [];
        return [{ ...item, quantity: qty, line_total: qty * item.unit_price }];
      });
      const subtotal = nextItems.reduce((sum, item) => sum + item.line_total, 0);
      const nextCart: Cart = {
        ...current,
        restaurant_id: nextItems.length > 0 ? current.restaurant_id : null,
        restaurant_name: nextItems.length > 0 ? current.restaurant_name : null,
        items: nextItems,
        subtotal,
      };
      cartRef.current = nextCart;
      setCart(nextCart);
      setPricing(calculatePricing(subtotal, nextItems.length));
      if (nextItems.length === 0) setCartEta(null);
    }

    const task = cartQueueRef.current.then(async () => {
      try {
        const res = await fetch("/api/cart", {
          method: "PATCH",
          headers: { "Content-Type": "application/json", ...authHeaders },
          body: JSON.stringify({ dish_id: dishId, quantity: qty }),
        });
        const data = await res.json();
        if (!res.ok) {
          setStatusNotice(data.error || "Could not update the cart");
          await syncCartOnly();
          return;
        }
        if (seq === cartSeqRef.current) {
          cartRef.current = data.cart;
          setCart(data.cart);
          setPricing(data.pricing);
          if (!data.cart?.items?.length) setCartEta(null);
        }
      } catch {
        setStatusNotice("Could not update the cart. Try again.");
        await syncCartOnly();
      }
    });
    cartQueueRef.current = task;
    await task;
  }

  async function handlePreviewCheckout() {
    if (checkoutPending) return;
    setCheckoutPending(true);
    setStatusNotice("");
    try {
      const res = await fetch("/api/orders/preview", { method: "POST", headers: authHeaders });
      const data = await res.json();
      if (!res.ok) {
        setStatusNotice(data.error || "Could not preview order");
        return;
      }
      setPreview(data);
      setHighValueChecked(false);
    } catch {
      setStatusNotice("Could not preview order. Please try again.");
    } finally {
      setCheckoutPending(false);
    }
  }

  async function handleConfirmOrder() {
    if (!preview || checkoutPending) return;
    setCheckoutPending(true);
    setStatusNotice("");
    try {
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
      const current = cartRef.current;
      if (current) {
        const emptied: Cart = { ...current, restaurant_id: null, restaurant_name: null, items: [], subtotal: 0 };
        cartRef.current = emptied;
        setCart(emptied);
      }
      setPricing(calculatePricing(0, 0));
      setCartEta(null);
      setPreview(null);
      setHighValueChecked(false);
      setCartOpen(false);
      setView("orders");
      setActiveOrder(data.order);
      await refreshAll();
    } catch {
      setStatusNotice("Could not place your order. Please try again.");
    } finally {
      setCheckoutPending(false);
    }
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
    if (groupPending || !groupStorageKey) return;
    setGroupPending(true);
    setStatusNotice("");
    try {
      const res = await fetch("/api/group", { method: "POST", headers: authHeaders });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not start a shared order.");
      setGroupCode(data.group.code);
      setManualInvite("");
      localStorage.setItem(groupStorageKey, data.group.code);
    } catch (error) {
      setStatusNotice(error instanceof TypeError ? "Could not start a shared order. Try again." : (error as Error).message);
    } finally {
      setGroupPending(false);
    }
  }

  async function copyGroupInvite() {
    if (!groupCode) return;
    const invite = new URL("/group/" + encodeURIComponent(groupCode), window.location.origin).href;
    try {
      await navigator.clipboard.writeText(invite);
      setManualInvite("");
      setStatusNotice("Invite link copied.");
    } catch {
      setManualInvite(invite);
    }
  }

  async function syncGroupCart() {
    if (!groupCode || groupPending) return;
    setGroupPending(true);
    setStatusNotice("");
    try {
      const res = await fetch(`/api/group/${groupCode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({ action: "sync_to_host_cart" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not sync group cart.");
      setPreview(null);
      setHighValueChecked(false);
      await syncCartOnly();
      setStatusNotice("Synced group items into your cart.");
    } catch (error) {
      setStatusNotice(error instanceof TypeError ? "Could not sync group cart. Try again." : (error as Error).message);
    } finally {
      setGroupPending(false);
    }
  }

  async function cancelGroupLink() {
    if (!groupCode || groupPending) return;
    setGroupPending(true);
    setStatusNotice("");
    try {
      const res = await fetch(`/api/group/${encodeURIComponent(groupCode)}`, {
        method: "DELETE",
        headers: authHeaders,
      });
      if (!res.ok && res.status !== 404) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || "Could not cancel the shared order.");
      }
      setGroupCode(null);
      setManualInvite("");
      if (groupStorageKey) localStorage.removeItem(groupStorageKey);
      setStatusNotice("Shared order cancelled.");
    } catch (error) {
      setStatusNotice(error instanceof TypeError ? "Could not cancel the shared order. Try again." : (error as Error).message);
    } finally {
      setGroupPending(false);
    }
  }

  function recoverExpiredChatSession(draft: string) {
    reopenGenieAfterLogin.current = true;
    refreshRequest.current++;
    if (localStorage.getItem("twiggy_token") === token) localStorage.removeItem("twiggy_token");
    document.cookie = "twiggy_token=; path=/; max-age=0; SameSite=Lax";
    setToken("");
    setUser(null);
    setGenieOpen(false);
    setPreferencesOpen(false);
    setLocationOpen(false);
    setLocationFeedback(null);
    setPendingCoords(null);
    setCartOpen(false);
    setCart(null);
    setCartEta(null);
    setPricing(calculatePricing(0, 0));
    setPreview(null);
    setHighValueChecked(false);
    setSelectedRestaurant(null);
    setMenuDishes([]);
    setBlockedDishCount(0);
    setRestaurants([]);
    setAvailableDishes(null);
    catalogRequest.current?.abort();
    catalogRequest.current = null;
    menuRequest.current?.abort();
    menuRequest.current = null;
    setCatalogLoading(false);
    setCatalogError(false);
    setSearchQuery("");
    setCuisine("");
    setQuickDelivery(false);
    setSortBy("rating");
    setView("browse");
    setGroupCode(null);
    setActiveOrder(null);
    setOrderHistory([]);
    setStatusNotice("");
    lastBroadcastStatusRef.current = "";
    setMessages([WELCOME_MESSAGE]);
    setInput((current) => current.trim() ? current : draft);
    setAuthMode("login");
    setAuthOpen(true);
    setPassword("");
    setAuthError("Your session expired. Log in or continue as a guest to reopen your Genie draft.");
  }

  function stopResponse() {
    chatAbortRef.current?.abort();
    chatAbortRef.current = null;
    voice.stopSpeaking();
  }

  async function sendMessage(textToSend?: string) {
    const content = (textToSend ?? input).trim();
    if (!content || streaming) return;
    voice.stopListening();
    voice.stopSpeaking();

    const controller = new AbortController();
    chatAbortRef.current = controller;

    const userMsg: UiMessage = { id: `u_${Date.now()}`, role: "user", content };
    const assistantId = `a_${Date.now() + 1}`;
    const historyForApi = [...messages, userMsg]
      .filter((m) => m.role === "user" || m.role === "assistant")
      .filter((m) => !m.failed && m.content.trim())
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
        signal: controller.signal,
      });

      if (res.status === 401) {
        recoverExpiredChatSession(content);
        return;
      }
      if (!res.ok || !res.body) {
        const message = res.status === 400
          ? "Genie couldn’t read that request. Edit your draft and try again."
          : res.status === 429
            ? "Genie is busy. Wait a moment, then try again."
            : "Genie is temporarily unavailable. Your draft is ready to retry.";
        throw new Error(message);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let replied = false;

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
            cartRef.current = c;
            setCart(c);
            setPricing(calculatePricing(c?.subtotal ?? 0, c?.items?.length ?? 0));
            setPreview(null);
          } else if (ev.type === "order_update") {
            setActiveOrder(ev.order);
            refreshAll();
          } else if (ev.type === "done") {
            replied = true;
            voice.speak(ev.reply, assistantId);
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
            refreshAll();
          } else if (ev.type === "error") {
            throw new Error(ev.error || "Genie couldn’t complete the request. Check your cart before trying again.");
          }
        }
      }
      if (!replied) throw new Error("Genie’s response was interrupted. Check your cart before trying again.");
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setMessages((prev) => prev.map((m) => (
          m.id === assistantId && !m.content.trim()
            ? { ...m, content: "Response stopped." }
            : m
        )));
        return;
      }
      setInput((current) => current.trim() ? current : content);
      const message = err instanceof Error && !(err instanceof TypeError)
        ? err.message : "The connection to Genie was interrupted. Check your cart before trying again.";
      setMessages((prev) => prev.map((m) => {
        if (m.id === userMsg.id) return { ...m, failed: true };
        if (m.id === assistantId) return { ...m, content: message, failed: true };
        return m;
      }));
    } finally {
      if (chatAbortRef.current === controller) chatAbortRef.current = null;
      setStreaming(false);
    }
  }

  const profileFields = (initialSetup = false) => (
    <div className="form-fields">
      <div className="form-pair">
        <label>Delivery city
          <select value={city} onChange={(event) => { setCity(event.target.value); setStreet(""); setPendingCoords(null); setLocationFeedback(null); }}>
            {DELIVERY_CITIES.map((value) => <option key={value}>{value}</option>)}
          </select>
        </label>
        <label>{initialSetup ? "Dietary preference" : "Diet"}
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
        <input id="profile-street-input" placeholder="Flat or house number, street, neighbourhood" autoComplete="street-address" maxLength={200}
          required={initialSetup} pattern={initialSetup ? ".*\\S.*" : undefined}
          value={street} onChange={(event) => { setStreet(event.target.value); setPendingCoords(null); }} />
        {locationFeedback && <p className={`feedback ${locationFeedback.kind === "error" ? "is-error" : locationFeedback.kind === "success" ? "recovery-success" : ""}`} role="status">{locationFeedback.text}</p>}
      </div>
      <label>Usual budget (₹)
        <input type="number" min={1} step={1} required={initialSetup} value={budget || ""} onChange={(event) => setBudget(Number(event.target.value))} placeholder="Default budget ₹" />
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

  const authDialogs = <>
      {authOpen && !recoveryOpen && <ShopDialog className="landing-auth-dialog"
        title={authMode === "login" ? "Welcome back" : "Create an account"} close={() => setAuthOpen(false)}>
        <section className="landing-auth">
          <div className="auth-heading landing-auth-heading">
            <p>{user?.isGuest ? "Log in or create an account to place an order. Your account has its own cart." :
              authMode === "login" ? "Log in to order from your favourite places." : "Create your account to start ordering."}</p>
          </div>
          <div className="auth-switch" data-mode={authMode}>
            <span className="auth-switch-indicator" aria-hidden="true" />
            <button type="button" aria-pressed={authMode === "login"} onClick={() => { setAuthMode("login"); setAuthError(""); setAuthSuccess(""); }}>Log In</button>
            <button type="button" aria-pressed={authMode === "signup"} onClick={() => { setAuthMode("signup"); setAuthError(""); setAuthSuccess(""); }}>Sign Up</button>
          </div>
          <form className="form-fields" onSubmit={handleAuthSubmit}>
            {authMode === "signup" && <label>Full name<input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Name" required /></label>}
            <label>Email<input type="email" autoComplete="email" placeholder="Email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
            <PasswordField key={authMode} value={password} onChange={setPassword}
              autoComplete={authMode === "login" ? "current-password" : "new-password"} minLength={authMode === "signup" ? 6 : undefined} />
            {authMode === "login" && <button className="text-button forgot-password" type="button" onClick={() => {
              setRecoveryEmail(email);
              setRecoveryCodeInput("");
              setNewPassword("");
              setConfirmNewPassword("");
              setRecoveryFeedback(null);
              setAuthSuccess("");
              setRecoveryOpen(true);
            }}>Forgot password?</button>}
            {authSuccess && <p className="feedback recovery-success" role="status">{authSuccess}</p>}
            {authError && <p className="feedback is-error" role="alert">{authError}</p>}
            <button className="button primary wide" type="submit" disabled={authPending}>{authMode === "signup" ? "Create account" : "Log in"}<ArrowRight size={17} /></button>
          </form>
          {!user && <>
            <div className="auth-divider"><span>or</span></div>
            <button className="button secondary wide" type="button" disabled={authPending} onClick={() => browseAsGuest()}>Continue as guest <ArrowRight size={16} /></button>
          </>}
        </section>
      </ShopDialog>}
      {recoveryOpen && <ShopDialog title="Reset your password" close={() => setRecoveryOpen(false)}>
        <form className="form-fields" onSubmit={submitRecoveryReset}>
          <p>Enter your account email, one unused recovery code, and choose a new password.</p>
          <label>Account email<input autoComplete="email" type="email" required value={recoveryEmail} onChange={(event) => setRecoveryEmail(event.target.value)} /></label>
          <label>Recovery code<input autoComplete="off" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" required value={recoveryCodeInput} onChange={(event) => setRecoveryCodeInput(event.target.value)} /></label>
          <PasswordField label="New password" value={newPassword} onChange={setNewPassword} autoComplete="new-password" minLength={8} />
          <PasswordField label="Confirm password" value={confirmNewPassword} onChange={setConfirmNewPassword} autoComplete="new-password" minLength={8} />
          <p className="recovery-note">
            Lost your password and all three recovery codes? Automatic recovery is unavailable. Existing accounts without codes must set them up while signed in under Account &amp; preferences.
          </p>
          {recoveryFeedback && <p className="feedback is-error" role="alert">{recoveryFeedback.message}</p>}
          <button type="submit" className="button primary wide" disabled={recoveryPending}>{recoveryPending ? "Updating…" : "Update password"}</button>
          <button type="button" className="text-button" onClick={() => setRecoveryOpen(false)}>Back to Log In</button>
        </form>
      </ShopDialog>}
  </>;

  if (!user && restoringSession) return (
    <main className="page-state">
      <Brand />
      <p>Restoring your session…</p>
    </main>
  );

  if (!user) return (
    <>
      <LandingPage city={city} onCity={setCity} pending={authPending} error={authOpen ? "" : authError}
        onExplore={browseAsGuest} onGenie={() => browseAsGuest("", "", true)} onAuth={openAuth} />
      {authDialogs}
    </>
  );

  const cartCount = cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0;
  const hasFilters = Boolean(searchQuery || cuisine || quickDelivery || sortBy !== "rating");
  const budgetActive = withinBudget && !user.isEvalUser;
  const toggleBudget = () => void searchCatalog(searchQuery, cuisine, quickDelivery, user.city, undefined, { withinBudget: !withinBudget });
  const shippingLabel = user.needsPreferenceSetup ? "Add your delivery address" : user.address.street;
  const coverMap = assignRestaurantCovers(restaurants, user.diet, user.allergens, searchQuery);
  const menuCover = selectedRestaurant
    ? restaurantCover(selectedRestaurant.id, menuDishes, user.diet, user.allergens)
    : undefined;
  const stages = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
  const statusNames: Record<OrderRecord["status"], string> = {
    PLACED: "Order placed", ACCEPTED: "Accepted", PREPARING: "Preparing your food", OUT_FOR_DELIVERY: "Out for delivery", DELIVERED: "Delivered", CANCELLED: "Cancelled",
  };
  const navigate = (next: typeof view) => {
    if (next !== "browse" && searchDockPhase !== "docked") {
      setFlyPill(null);
      setSearchDockPhase("docked");
    }
    setView(next);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (next === "orders") url.searchParams.set("view", "orders");
      else url.searchParams.delete("view");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    }
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  const goHome = () => {
    setSelectedRestaurant(null);
    setGenieOpen(false);
    navigate("browse");
    if (hasFilters) void searchCatalog("", "", false, user.city, undefined, { sort: "rating" });
  };
  const startChat = (text?: string) => {
    setGenieOpen(true);
    if (text) void sendMessage(text);
  };

  const headerShowsSearch = searchDockPhase === "unfolding" || searchDockPhase === "docked";
  const headerAcceptsSearch = searchDockPhase === "collapsing" || searchDockPhase === "flying";

  return (
    <div className="app-shell">
      {authDialogs}
      {flyPill && (
        <div
          aria-hidden="true"
          className="floating-search-pill"
          onTransitionEnd={(event) => {
            if (event.target === event.currentTarget && event.propertyName === "transform" && flyPill.launched) {
              finishSearchFlight();
            }
          }}
          style={{
            left: `${flyPill.left}px`,
            top: `${flyPill.top}px`,
            transform: flyPill.launched
              ? `translate3d(${flyPill.dx}px, ${flyPill.dy}px, 0)`
              : "translate3d(0, 0, 0)",
          }}
        >
          <Search size={18} />
        </div>
      )}
      <header className="app-header">
        <div className="header-inner">
          <Brand onHome={goHome} />
          <button type="button" className="location-button" onClick={() => { setLocationFeedback(null); setAreaFilter(""); setLocationOpen(true); }} title={shippingLabel}>
            <MapPin size={19} /><span><b>Deliver to {user.city}</b><small>{shippingLabel}</small></span><ChevronDown size={14} />
          </button>
          <div
            ref={headerSearchSlotRef}
            className={
              "header-search" +
              (headerShowsSearch ? " is-docked" : headerAcceptsSearch ? " is-accepting" : " is-hidden") +
              (searchDockPhase === "unfolding" ? " is-unfolding" : "")
            }
          >
            {headerShowsSearch && (
              <DishSearch
                query={searchQuery}
                dishes={availableDishes}
                onSearch={(value) => {
                  setSelectedRestaurant(null);
                  navigate("browse");
                  void searchCatalog(value, "");
                }}
              />
            )}
          </div>
          <nav className="header-nav" aria-label="Main navigation">
            <button type="button" onClick={goHome} aria-current={view === "browse" ? "page" : undefined}>Explore</button>
            {user.isGuest ? <button type="button" onClick={() => openAuth("login")}>Log in</button> :
              <button type="button" onClick={() => navigate("orders")} aria-current={view === "orders" ? "page" : undefined}>Orders</button>}
          </nav>
          <div className="header-actions">
            <button className="button cart-button" type="button" onClick={() => setCartOpen(true)} aria-label={"Cart, " + cartCount + " items"}><ShoppingBag size={18} /><span>Cart</span>{cartCount > 0 && <b>{cartCount}</b>}</button>
            <button className="profile-avatar" type="button" aria-label="Account and preferences" onClick={() => setPreferencesOpen(true)}>{user.name.trim().charAt(0).toUpperCase() || "T"}</button>
          </div>
        </div>
      </header>

      {statusNotice && !user.needsPreferenceSetup && <div className="notice-bar" role="status"><span>{statusNotice}</span><button type="button" className="icon-button" aria-label="Dismiss notice" onClick={() => setStatusNotice("")}><X size={16} /></button></div>}

      {view === "browse" && <main className="content-wrap browse-page">
        {!selectedRestaurant ? <>
          <HeroBannerCarousel
            city={user.city}
            docked={searchDockPhase === "docked"}
            groupCode={groupCode}
            heroSearch={
              searchDockPhase !== "docked" ? (
                <div ref={heroSearchSlotRef} className={"hero-search-stage phase-" + searchDockPhase}>
                  <DishSearch
                    query={searchQuery}
                    dishes={availableDishes}
                    onFocusChange={setHeroSearchFocused}
                    onDraftChange={setHeroSearchHasDraft}
                    onSearch={(value) => void searchCatalog(value, "")}
                  />
                  <span className="hero-search-orb" aria-hidden="true">
                    <Search size={18} />
                  </span>
                </div>
              ) : null
            }
            onStartChat={() => startChat()}
            onOpenCart={() => setCartOpen(true)}
            onBrowseDeals={() => {
              const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
              document.getElementById("restaurants-heading")?.scrollIntoView({
                block: "start",
                behavior: reduceMotion ? "instant" : "smooth",
              });
            }}
          />

          {!searchQuery.trim() && <FoodPicker query={cuisine ? "" : searchQuery} availableDishes={availableDishes} onPick={(title) => {
            const clearing = !cuisine && searchQuery.toLowerCase() === title.toLowerCase();
            void searchCatalog(clearing ? "" : title, "");
            if (!clearing) {
              const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
              document.getElementById("restaurants-heading")?.scrollIntoView({ block: "start", behavior: reduceMotion ? "instant" : "smooth" });
            }
          }} />}

          <section className="restaurant-section" aria-labelledby="restaurants-heading">
            <div className="section-heading restaurant-heading">
              <div><h2 id="restaurants-heading">{searchQuery ? "Results for “" + searchQuery + "”" : cuisine || "Restaurants near you"}</h2>
              <p>{catalogLoading ? "Finding restaurants…" : restaurants.length + " " + (restaurants.length === 1 ? "restaurant" : "restaurants") + " · " + user.city}</p></div>
              <div className="filter-row">
                <SortDropdown
                  value={sortBy}
                  defaultValue="rating"
                  options={SORT_OPTIONS}
                  ariaLabel="Sort restaurants by"
                  onApply={(nextSort) => {
                    void searchCatalog(searchQuery, cuisine, quickDelivery, user.city, undefined, { sort: nextSort });
                  }}
                />
                <button type="button" className="filter-chip" aria-pressed={quickDelivery} onClick={() => { void searchCatalog(searchQuery, cuisine, !quickDelivery); }}><Clock size={15} /> Under 30 min</button>
                <button type="button" className="filter-chip" onClick={() => setPreferencesOpen(true)}><SlidersHorizontal size={15} /> {dietLabel(user.diet)}</button>
                {!user.isEvalUser && <button type="button" className="filter-chip" aria-pressed={budgetActive} title="Includes delivery and tax for one dish" onClick={toggleBudget}>
                  Within {orderMoney(user.budget)}
                </button>}
                {hasFilters && <button type="button" className="text-button" onClick={() => { void searchCatalog("", "", false, user.city, undefined, { sort: "rating" }); }}>Clear filters</button>}
              </div>
            </div>
            {catalogError ? <div className="empty-card"><AlertTriangle /><h3>We couldn’t load restaurants</h3><button type="button" className="button secondary" onClick={() => { void searchCatalog(searchQuery); }}>Try again</button></div> :
              !restaurants.length && !catalogLoading ? <div className="empty-card"><Search /><h3>No restaurants found</h3>
                <p>{budgetActive ? "No matching dishes fit your budget including delivery and tax." : "Try a different dish, cuisine, or delivery filter."}</p>
                {budgetActive
                  ? <button type="button" className="button secondary" onClick={toggleBudget}>Browse above budget</button>
                  : <button type="button" className="button secondary" onClick={() => { void searchCatalog("", "", false, user.city, undefined, { sort: "rating" }); }}>Clear filters</button>}
              </div> :
              <div className="restaurant-grid" aria-busy={catalogLoading}>
                {restaurants.map((restaurant) => {
                  const cover = coverMap.get(restaurant.id);
                  const etaLabel = restaurant.is_open
                    ? restaurant.distance_km !== undefined && restaurant.eta_minutes
                      ? `${restaurant.distance_km.toFixed(1)} km · ${restaurant.eta_minutes} min`
                      : restaurant.eta_minutes
                        ? `${restaurant.eta_minutes} min`
                        : "Open"
                    : "Closed";
                  return <button key={restaurant.id} type="button" className="restaurant-card" onClick={() => void openMenu(restaurant)} aria-label={restaurant.name + " (" + restaurant.id + ")"}>
                  <div className="restaurant-image">
                    {cover ? <FoodImage src={cover.src} /> : <Utensils className="restaurant-cover-placeholder" size={35} aria-hidden="true" />}
                    <span className="image-label">{etaLabel}</span>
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
            {menuCover && <FoodImage src={menuCover.src} priority sizes="100vw" />}
            <div><p>{selectedRestaurant.cuisine} · {selectedRestaurant.city}</p><h1>{selectedRestaurant.name}</h1>
              <span><Star size={15} fill="currentColor" /> {selectedRestaurant.rating.toFixed(1)}</span>
              <span><Clock size={15} /> {selectedRestaurant.is_open ? (selectedRestaurant.eta_minutes ? selectedRestaurant.eta_minutes + " min" : "Open") : "Closed"}</span>
              {selectedRestaurant.distance_km !== undefined && <span><MapPin size={15} /> {selectedRestaurant.distance_km.toFixed(1)} km away</span>}
            </div>
          </section>
          <section className="menu-section">
            <div className="section-heading">
              <div><h2>Menu</h2><p><ShieldCheck size={15} /> Filtered for {dietLabel(user.diet).toLowerCase()} and your allergens</p>
                {budgetActive && <p>Within {orderMoney(user.budget)} per dish including delivery and tax</p>}
              </div>
              {menuDishes.length > 0 && (
                <div className="filter-row">
                  <SortDropdown
                    key={selectedRestaurant.id}
                    value={menuSort}
                    defaultValue="recommended"
                    options={MENU_SORT_OPTIONS}
                    ariaLabel="Sort menu dishes by"
                    onApply={setMenuSort}
                  />
                  {menuSort !== "recommended" && (
                    <button type="button" className="text-button" onClick={() => setMenuSort("recommended")}>Reset sort</button>
                  )}
                </div>
              )}
            </div>
            {menuSections.length > 1 && <nav className="menu-section-nav" aria-label="Jump to a dish section">
              {menuSections.map(({ id, label }) => <a key={id} className="filter-chip" href={"#menu-section-" + encodeURIComponent(id)}>{label}</a>)}
            </nav>}
            {blockedDishCount > 0 && <p className="blocked-details">{blockedDishCount} {blockedDishCount === 1 ? "dish" : "dishes"} hidden by your preferences</p>}
            {menuLoading ? <p role="status">Loading menu…</p> : menuError ? <div className="empty-card"><p>Couldn’t load this menu.</p><button type="button" className="button secondary" onClick={() => void openMenu(selectedRestaurant)}>Try again</button></div> : menuDishes.length === 0 ? <div className="empty-card"><Utensils /><h3>No dishes match your preferences</h3></div> :
            menuSections.map(({ id, label, dishes }) => <section key={id} className="menu-category" aria-labelledby={"menu-section-" + id}>
              <h3 id={"menu-section-" + id}>{label}</h3>
              <div className="menu-grid">{dishes.map((dish) => {
                const quantity = cart?.items.find((item) => item.dish_id === dish.id)?.quantity ?? 0;
                return <article className="dish-card" key={dish.id}>
                  <div className="dish-content"><span className={"diet-marker " + (dish.veg_type === "veg" ? "veg" : "meat")}>{dietLabel(dish.veg_type)}</span>
                    <h4>{dish.name}</h4><p className="dish-price">{orderMoney(dish.price)}</p>
                    <p>
                      <Clock size={14} /> {dish.eta_minutes} min
                      <span className={"spice-badge" + (dish.spice_level >= 3 ? " is-hot" : "")}>
                        · {dish.spice_level >= 3 && <Flame size={13} />} {spiceLabel(dish.spice_level)}
                      </span>
                    </p>
                  </div>
                  <div className="dish-actions">
                    {quantity > 0 ? <div className="stepper"><button type="button" aria-label={"Remove one " + dish.name} onClick={() => void manualQty(dish.id, quantity - 1)}><Minus size={15} /></button><b>{quantity}</b><button type="button" aria-label={"Add one " + dish.name} disabled={!selectedRestaurant.is_open || quantity >= 50} onClick={() => void manualQty(dish.id, quantity + 1)}><Plus size={15} /></button></div>
                    : <button className="button add-button" type="button" disabled={!selectedRestaurant.is_open} onClick={() => void manualAddDish(dish.id)}>Add <Plus size={16} /></button>}
                  </div>
                </article>;
              })}</div>
            </section>)}
          </section>
        </>}
      </main>}

      {genieOpen && !user.needsPreferenceSetup && <ShopDialog className="genie-panel" title="Ask Genie" close={() => { stopResponse(); setGenieOpen(false); }}
        headerAction={<button className="icon-button" type="button" aria-label="Read replies aloud" aria-pressed={voice.speakingEnabled}
          onClick={voice.toggleSpeaking}>{voice.speakingEnabled ? <Volume2 size={19} /> : <VolumeX size={19} />}</button>}>
          <section className="chat-card" aria-label="Chat with Genie">
            <div className="chat-body" role="log" aria-label="Conversation">
              {(() => {
                const lastChatMessageId = messages.filter((item) => item.role !== "system_event").at(-1)?.id;
                return messages.map((message) => (
                  <div className={"chat-line " + message.role} key={message.id}>
                    {message.role === "assistant" && <span className="chat-avatar"><Sparkles size={15} /></span>}
                    {message.role === "assistant" ? (
                      <GenieMessageContent
                        content={message.content}
                        traces={message.traces}
                        provider={message.provider}
                        streaming={streaming}
                        isSpeaking={voice.speaking && (voice.speakingId === message.id || (!voice.speakingId && message.id === lastChatMessageId))}
                        canQuickConfirm={!user.isGuest && Boolean(message.checkout_id && message.id === lastChatMessageId)}
                        onQuickConfirm={() => void sendMessage("yes")}
                        onStopSpeaking={voice.stopSpeaking}
                        onOpenOrders={() => {
                          setGenieOpen(false);
                          navigate("orders");
                        }}
                      />
                    ) : (
                      <div className="chat-message">
                        <p>{message.content}</p>
                      </div>
                    )}
                  </div>
                ));
              })()}
              {!messages.some((message) => message.role === "user") && <div className="genie-prompts">
                {SAMPLE_PROMPTS.map((prompt) => <button className="filter-chip" key={prompt} type="button" disabled={streaming} onClick={() => startChat(prompt)}>{prompt}</button>)}
              </div>}
              <div ref={chatEndRef} />
            </div>
            <div className="chat-composer">
              {user.isGuest && <div className="chat-voice-status">
                <button type="button" className="text-button" onClick={requestAccountForCheckout}>Log in to order</button>
              </div>}
              {(voice.listening || voice.speaking || voice.feedback) && <div className="chat-voice-status">
                <p role="status">{voice.settingUp ? "Setting up on-device dictation…" : voice.listening ? "Listening… Tap mic to stop" : voice.speaking ? "Speaking reply…" : voice.feedback}</p>
                {voice.speaking && !voice.listening && (
                  <button type="button" className="genie-stop-speaking-btn" aria-label="Stop speaking" onClick={voice.stopSpeaking}>
                    <Square size={11} fill="currentColor" />
                    <span>Stop</span>
                  </button>
                )}
                {voice.localAction && <button className="text-button" type="button" disabled={voice.settingUp} onClick={() => void voice.enableLocalDictation()}>
                  {voice.localAction === "install" ? "Set up on-device dictation" : "Use on-device dictation"}
                </button>}
              </div>}
              <form className="chat-form" onSubmit={(event) => { event.preventDefault(); void sendMessage(); }}>
                <button className="icon-button" type="button" aria-label={voice.listening ? "Stop listening" : "Speak to Genie"}
                  aria-pressed={voice.listening} onClick={voice.toggleListening} disabled={streaming || voice.settingUp}>
                  {voice.listening ? <MicOff size={18} /> : <Mic size={18} />}
                </button>
                <input value={input} onChange={(event) => setInput(event.target.value)} aria-label="Message Genie" placeholder="Ask Genie what’s good nearby…" />
                {streaming ? (
                  <button type="button" className="button primary" aria-label="Stop response" onClick={stopResponse}><Square size={16} fill="currentColor" /></button>
                ) : (
                  <button type="submit" className="button primary" aria-label="Send message" disabled={!input.trim()}><Send size={18} /></button>
                )}
              </form>
            </div>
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

      <SiteFooter cities={DELIVERY_CITIES} onHome={goHome} onBrowse={goHome} onGenie={() => startChat()}
        account={{ label: "Your orders", onClick: () => navigate("orders") }} />

      <nav className="mobile-nav" aria-label="Mobile navigation">
        <button type="button" aria-current={view === "browse" ? "page" : undefined} onClick={goHome}><Utensils size={20} /> Explore</button>
        <button type="button" aria-current={view === "orders" ? "page" : undefined} onClick={() => navigate("orders")}><ReceiptText size={20} /> Orders</button>
        <button type="button" onClick={() => setCartOpen(true)}><ShoppingBag size={20} /> Cart{cartCount > 0 && <span className="mobile-count">{cartCount}</span>}</button>
      </nav>

      {!user.needsPreferenceSetup && (
        <button type="button" className="genie-launcher" aria-label="Ask Genie" aria-haspopup="dialog" aria-expanded={genieOpen} onClick={() => startChat()}>
          <span className="genie-launcher-mark" aria-hidden="true"><Sparkles size={18} /></span>
          <span className="genie-launcher-label" aria-hidden="true">Ask Genie</span>
        </button>
      )}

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
          <div className="bill"><h3>Bill details</h3><dl><div><dt>Item subtotal</dt><dd>{orderMoney(pricing.subtotal)}</dd></div><DeliveryFeeRows subtotal={pricing.subtotal} deliveryFee={pricing.delivery_fee} /><div><dt>Taxes</dt><dd>{orderMoney(pricing.taxes)}</dd></div><div><dt>To pay</dt><dd>{orderMoney(preview?.total ?? pricing.total)}</dd></div></dl></div>
          {user.isGuest ? <button type="button" className="button primary wide" onClick={requestAccountForCheckout}>Log in to checkout <ArrowRight size={17} /></button>
            : preview ? <><div className="checkout-ready"><CheckCircle2 size={18} /> Ready to place your order</div>
            {preview.warnings.map((warning) => <p className="feedback" key={warning}>{warning}</p>)}
            {preview.requires_high_value_confirm && <label className="check-label"><input type="checkbox" checked={highValueChecked} onChange={(event) => setHighValueChecked(event.target.checked)} /> I confirm the total above ₹2,000</label>}
            <button type="button" className="button primary wide" disabled={checkoutPending || (preview.requires_high_value_confirm && !highValueChecked)} onClick={() => void handleConfirmOrder()}>{checkoutPending ? "Placing order…" : <>Place order <span>{orderMoney(preview.total)}</span></>}</button>
          </> : <button type="button" className="button primary wide" disabled={checkoutPending} onClick={() => void handlePreviewCheckout()}>{checkoutPending ? "Reviewing…" : <>Review order <ArrowRight size={17} /></>}</button>}
        </> : <div className="empty-card cart-empty"><ShoppingBag /><h3>Your cart is empty</h3><p>Add something from a restaurant to get started.</p><button type="button" className="button primary" onClick={() => { setCartOpen(false); navigate("browse"); }}>Explore restaurants</button></div>}
        {statusNotice && <p role="status" className="feedback">{statusNotice}</p>}
        <div className="group-shortcut"><Share2 size={19} /><div><b>Ordering together?</b>
          {groupCode ? <>
            <div className="group-invite-actions">
              <button className="text-button" type="button" onClick={() => void copyGroupInvite()}>Copy invite link</button>
              <a href={"/group/" + groupCode} target="_blank" rel="noreferrer">Open shared order</a>
              <button className="text-button" type="button" disabled={groupPending} onClick={() => void syncGroupCart()}>{groupPending ? "Syncing…" : "Sync to cart"}</button>
              <button className="text-button" type="button" disabled={groupPending} onClick={() => void createGroupLink()}>New group</button>
              <button className="text-button" type="button" disabled={groupPending} onClick={() => void cancelGroupLink()}>Cancel shared order</button>
            </div>
            {manualInvite && <input className="group-invite-url" aria-label="Invite link" readOnly value={manualInvite} onFocus={(event) => event.currentTarget.select()} />}
          </> : <button className="text-button" type="button" disabled={groupPending} onClick={() => void createGroupLink()}>{groupPending ? "Creating link…" : "Start a shared order"}</button>}
        </div></div>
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
                {DELIVERY_CITIES.map((value) => <option key={value}>{value}</option>)}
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

      {preferencesOpen && <ShopDialog title="Account & preferences" close={() => { setRegenPassword(""); setRegenError(""); setPreferencesOpen(false); }}>
        <div className="profile-summary"><span className="profile-avatar">{user.name.charAt(0).toUpperCase()}</span><div><b>{user.name}</b>{!user.isEvalUser && <p>{user.email}</p>}</div></div>
        <form onSubmit={(event) => { event.preventDefault(); void saveProfileSettings({ city, diet, allergens, budget, street: street.trim() || undefined, lat: pendingCoords?.lat, lng: pendingCoords?.lng }); }} className="form-fields">
          {profileFields()}
          <button className="button primary wide" type="submit" disabled={setupPending}>Save preferences</button>
        </form>
        {!user.isGuest && !user.isEvalUser && (
          <section className="recovery-settings" aria-labelledby="recovery-settings-heading">
            <div className="recovery-settings-head">
              <KeyRound size={17} />
              <div>
                <h3 id="recovery-settings-heading">Recovery codes</h3>
                <p>
                  {user.recoveryCodesCount && user.recoveryCodesCount > 0
                    ? `${user.recoveryCodesCount} of 3 unused recovery codes active.`
                    : "No recovery codes generated yet. Set up 3 one-time codes to recover your account if you forget your password."}
                </p>
              </div>
            </div>
            <p className="recovery-note">Generating a new set replaces and invalidates all previous recovery codes.</p>
            <form className="form-fields" onSubmit={regenerateRecoveryCodes}>
              <PasswordField
                label="Confirm current password"
                value={regenPassword}
                onChange={setRegenPassword}
                autoComplete="current-password"
              />
              {regenError && <p className="feedback is-error" role="alert">{regenError}</p>}
              <button type="submit" className="button secondary wide" disabled={regenPending}>
                {regenPending ? "Generating…" : "Generate 3 new recovery codes"}
              </button>
            </form>
          </section>
        )}
        {statusNotice && <p role="status" className="feedback">{statusNotice}</p>}
        <div className="account-actions">
          <button type="button" className="button secondary" onClick={() => void copyMcpToken()}><Copy size={16} /> {copiedToken ? "Copied" : "Copy MCP token"}</button>
          <button type="button" className="button secondary" onClick={() => void handleLogout()}><LogOut size={16} /> Sign out</button>
        </div>
      </ShopDialog>}
      {issuedRecoveryCodes && <ShopDialog className="recovery-codes-dialog" title="Save your recovery codes" close={acknowledgeRecoveryCodes}>
        <div className="recovery-codes-box">
          <p>
            Save these three recovery codes somewhere safe. Each code can be used once to reset a forgotten password, and this is the only time we will show them.
          </p>
          <ol className="recovery-code-list">
            {issuedRecoveryCodes.map((code) => (
              <li key={code}><code>{code}</code></li>
            ))}
          </ol>
          <div className="recovery-code-actions">
            <button type="button" className="button secondary" onClick={() => void copyRecoveryCodes()}>
              {recoveryCodesCopied ? <Check size={16} /> : <Copy size={16} />} {recoveryCodesCopied ? "Copied" : "Copy codes"}
            </button>
            <button type="button" className="button secondary" onClick={downloadRecoveryCodes}>
              <Download size={16} /> Download .txt
            </button>
          </div>
          <button type="button" className="button primary wide" onClick={acknowledgeRecoveryCodes}>
            I&apos;ve saved these codes
          </button>
        </div>
      </ShopDialog>}
      {user.needsPreferenceSetup && !issuedRecoveryCodes && <ShopDialog className="preferences-setup-dialog" title="Set up delivery preferences">
        <p className="preferences-setup-intro">Add your address and tell us what you can eat. You can change these anytime in your account.</p>
        <form className="form-fields" onSubmit={(event) => {
          event.preventDefault();
          if (setupPending || locating) return;
          void saveProfileSettings({
            city, diet, allergens, budget, street: street.trim(), lat: pendingCoords?.lat, lng: pendingCoords?.lng, completeSetup: true,
          });
        }}>
          <fieldset className="preferences-setup-fields" disabled={setupPending}>{profileFields(true)}</fieldset>
          {statusNotice && <p className="feedback is-error" role="alert">{statusNotice}</p>}
          <button className="button primary wide" type="submit" disabled={setupPending || locating}>
            {setupPending ? "Saving…" : "Save and explore"}<ArrowRight size={17} />
          </button>
        </form>
      </ShopDialog>}
    </div>
  );
}
