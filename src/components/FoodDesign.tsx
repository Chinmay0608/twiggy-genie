"use client";

import { Eye, EyeOff, Utensils, X } from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import restaurantCovers from "@/data/restaurant-covers.json";
import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from "react";

export const FOOD_CATEGORIES = [
  { title: "Biryani", slug: "biryani" },
  { title: "South Indian", slug: "south-indian" },
  { title: "North Indian", slug: "north-indian" },
  { title: "Chinese", slug: "chinese" },
  { title: "Street Food", slug: "street-food" },
  { title: "Desserts", slug: "desserts" },
];

interface CoverSafetyMeta {
  vegType: "veg" | "egg" | "nonveg";
  jain: boolean;
  allergens: string[];
}

const COVER_DISH_SAFETY: Record<string, CoverSafetyMeta> = {
  "masala dosa": { vegType: "veg", jain: false, allergens: [] },
  "rava upma": { vegType: "veg", jain: true, allergens: ["gluten", "tree_nut"] },
  "veg hakka noodles": { vegType: "veg", jain: false, allergens: ["gluten", "soy"] },
  "paneer biryani": { vegType: "veg", jain: false, allergens: ["dairy", "tree_nut"] },
  "vada pav": { vegType: "veg", jain: false, allergens: ["gluten", "peanut"] },
  "sprouts chaat": { vegType: "veg", jain: true, allergens: [] },
  "gulab jamun": { vegType: "veg", jain: false, allergens: ["dairy", "gluten"] },
  "paneer butter masala": { vegType: "veg", jain: true, allergens: ["dairy"] },
  "lemon rice": { vegType: "veg", jain: true, allergens: ["peanut"] },
  "schezwan fried rice": { vegType: "veg", jain: false, allergens: ["soy"] },
  "veg dum biryani": { vegType: "veg", jain: false, allergens: ["tree_nut"] },
  "paneer tikka salad": { vegType: "veg", jain: false, allergens: ["dairy"] },
  "fish fry": { vegType: "nonveg", jain: false, allergens: [] },
  "crab masala": { vegType: "nonveg", jain: false, allergens: ["shellfish"] },
  "dal makhani": { vegType: "veg", jain: false, allergens: ["dairy"] },
  "idli sambar": { vegType: "veg", jain: true, allergens: [] },
  "chilli paneer": { vegType: "veg", jain: false, allergens: ["dairy", "soy"] },
  "egg biryani": { vegType: "egg", jain: false, allergens: ["egg"] },
  "pav bhaji": { vegType: "veg", jain: false, allergens: ["gluten", "dairy"] },
  "prawn curry": { vegType: "nonveg", jain: false, allergens: ["shellfish"] },
  "fruit custard": { vegType: "veg", jain: true, allergens: ["dairy"] },
  "medu vada": { vegType: "veg", jain: true, allergens: [] },
  "quinoa salad": { vegType: "veg", jain: true, allergens: ["tree_nut"] },
  rasmalai: { vegType: "veg", jain: true, allergens: ["dairy", "tree_nut"] },
  "aloo paratha": { vegType: "veg", jain: false, allergens: ["gluten", "dairy"] },
  "pani puri": { vegType: "veg", jain: false, allergens: ["gluten"] },
  "millet khichdi": { vegType: "veg", jain: true, allergens: [] },
  "veg manchurian": { vegType: "veg", jain: false, allergens: ["gluten", "soy"] },
  "chocolate brownie": { vegType: "egg", jain: false, allergens: ["egg", "gluten", "dairy"] },
  "bhel puri": { vegType: "veg", jain: false, allergens: ["peanut"] },
  "chole bhature": { vegType: "veg", jain: false, allergens: ["gluten"] },
  "hyderabadi chicken biryani": { vegType: "nonveg", jain: false, allergens: [] },
  "veg thali": { vegType: "veg", jain: false, allergens: ["dairy"] },
};

const COVERS_BY_ID = restaurantCovers as Record<string, { dish: string; src: string }>;

const COVER_POOL_BY_DISH: Record<string, string[]> = {};
for (const cover of Object.values(COVERS_BY_ID)) {
  const key = cover.dish.toLowerCase();
  if (!COVER_POOL_BY_DISH[key]) COVER_POOL_BY_DISH[key] = [];
  COVER_POOL_BY_DISH[key].push(cover.src);
}

function isCoverSafeForProfile(dishName: string, diet?: string, allergens: string[] = []): boolean {
  const meta = COVER_DISH_SAFETY[dishName.toLowerCase()];
  if (!meta) return true;
  if (diet === "jain" && (!meta.jain || meta.vegType !== "veg")) return false;
  if (diet === "veg" && meta.vegType !== "veg") return false;
  if (diet === "eggetarian" && meta.vegType === "nonveg") return false;
  if (allergens.length > 0 && meta.allergens.some((item) => allergens.includes(item))) return false;
  return true;
}

export function baseDishName(name: string) {
  return name.replace(/\s*\((?:Regular|Large|Special|Combo)\)\s*$/i, "").trim();
}

export function cuisineImage(cuisine: string) {
  const name = cuisine.toLowerCase();
  const category = FOOD_CATEGORIES.find(({ title }) => name.includes(title.toLowerCase()));
  if (category) return "/food/" + category.slug + ".webp";
  if (name.includes("seafood")) return "/food/chinese.webp";
  if (name.includes("healthy")) return "/food/south-indian.webp";
  return "/food/north-indian.webp";
}

function pickUniqueCandidate(candidates: string[], id: string, usedSrcs?: Set<string>): string | undefined {
  if (candidates.length === 0) return undefined;
  const seed = Number.parseInt(id.replace(/\D/g, ""), 10) || 0;
  for (let offset = 0; offset < candidates.length; offset++) {
    const candidate = candidates[(seed + offset) % candidates.length];
    if (!usedSrcs?.has(candidate)) return candidate;
  }
  return candidates[seed % candidates.length];
}

export function restaurantCover(
  id: string,
  cuisine: string,
  safeDishes?: Array<{ name: string; veg_type?: string }>,
  diet?: string,
  allergens: string[] = [],
  usedSrcs?: Set<string>,
) {
  const cover = COVERS_BY_ID[id];
  if (cover && isCoverSafeForProfile(cover.dish, diet, allergens)) {
    usedSrcs?.add(cover.src);
    return cover;
  }

  const dishCandidates: string[] = [];
  let chosenLabel = "";
  for (const dish of safeDishes ?? []) {
    const label = baseDishName(dish.name);
    if (!chosenLabel) chosenLabel = label;
    for (const src of COVER_POOL_BY_DISH[label.toLowerCase()] ?? []) {
      if (!dishCandidates.includes(src)) dishCandidates.push(src);
    }
  }
  const fallbackCategorySrc = cuisineImage(cuisine);
  const pool = dishCandidates.filter((src) => !usedSrcs?.has(src));
  const pickedSrc =
    pickUniqueCandidate(pool.length > 0 ? pool : dishCandidates.length > 0 ? [...dishCandidates, fallbackCategorySrc] : [fallbackCategorySrc], id, usedSrcs) ??
    fallbackCategorySrc;
  usedSrcs?.add(pickedSrc);
  return { dish: chosenLabel, src: pickedSrc };
}

export function assignRestaurantCovers<
  T extends { id: string; cuisine: string; matching_dishes?: Array<{ name: string; veg_type?: string }> },
>(restaurants: T[], diet?: string, allergens: string[] = []): Map<string, { dish: string; src: string }> {
  const usedSrcs = new Set<string>();
  const resolved = new Map<string, { dish: string; src: string }>();

  // Reserve each restaurant's own signature photo first whenever it fits the user's diet and allergens
  for (const restaurant of restaurants) {
    const cover = COVERS_BY_ID[restaurant.id];
    if (cover && isCoverSafeForProfile(cover.dish, diet, allergens)) {
      usedSrcs.add(cover.src);
      resolved.set(restaurant.id, cover);
    }
  }

  for (const restaurant of restaurants) {
    if (resolved.has(restaurant.id)) continue;
    resolved.set(
      restaurant.id,
      restaurantCover(restaurant.id, restaurant.cuisine, restaurant.matching_dishes, diet, allergens, usedSrcs),
    );
  }

  return resolved;
}

export function Brand({ onHome }: { onHome?: () => void } = {}) {
  function followHome(event: MouseEvent<HTMLAnchorElement>) {
    if (!onHome || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onHome();
  }
  return <Link href="/" onClick={followHome} className="twiggy-brand" aria-label="Twiggy Genie home">
    <span className="brand-icon"><Utensils size={19} strokeWidth={2.25} /></span>
    <span>Twiggy<span className="brand-genie"> Genie</span></span>
  </Link>;
}

export function FoodImage({ src, alt = "", priority = false, sizes = "(max-width: 700px) 100vw, 360px" }: {
  src: string;
  alt?: string;
  priority?: boolean;
  sizes?: string;
}) {
  return <Image src={src} fill priority={priority} sizes={sizes} alt={alt} />;
}

export const dietLabel = (diet: string) => ({
  veg: "Vegetarian", nonveg: "Non-vegetarian", egg: "Contains egg", eggetarian: "Eggetarian", jain: "Jain",
}[diet] ?? diet);

export const orderMoney = (value: number) => "₹" + value.toLocaleString("en-IN");


export function ShopDialog({ title, close, className = "", children, headerAction }: {
  title: string; close?: () => void; className?: string; children: ReactNode; headerAction?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      dialog?.close();
      document.body.style.overflow = previousOverflow;
    };
  }, []);
  return <dialog ref={ref} className={"shop-dialog " + className} aria-labelledby={titleId}
    onCancel={(event) => { event.preventDefault(); close?.(); }}
    onClick={(event) => { if (event.target === event.currentTarget) close?.(); }}>
    <section className="dialog-body">
      <header className="dialog-head"><h2 id={titleId}>{title}</h2>
        {(headerAction || close) && <div className="dialog-head-actions">{headerAction}{close && <button type="button" className="icon-button" aria-label="Close" onClick={close}><X size={21} /></button>}</div>}
      </header>
      <div className="dialog-content">{children}</div>
    </section>
  </dialog>;
}


export function PasswordField({
  value, onChange, label = "Password", autoComplete = "current-password", minLength,
}: {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  autoComplete?: "current-password" | "new-password";
  minLength?: number;
}) {
  const [visible, setVisible] = useState(false);
  const id = useId();
  return <div className="password-field">
    <label htmlFor={id}>{label}</label>
    <div className="password-input">
      <input id={id} type={visible ? "text" : "password"} value={value} onChange={(event) => onChange(event.target.value)}
        autoComplete={autoComplete} minLength={minLength} maxLength={128} placeholder={label} required />
      <button type="button" className="icon-button" aria-label={visible ? "Hide password" : "Show password"}
        aria-controls={id} onClick={() => setVisible((shown) => !shown)}>
        {visible ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </div>
  </div>;
}
