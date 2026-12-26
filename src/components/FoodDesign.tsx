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

export function cuisineImage(cuisine: string) {
  const name = cuisine.toLowerCase();
  const category = FOOD_CATEGORIES.find(({ title }) => name.includes(title.toLowerCase()));
  if (category) return "/food/" + category.slug + ".webp";
  if (name.includes("seafood")) return "/food/chinese.webp";
  if (name.includes("healthy")) return "/food/south-indian.webp";
  return "/food/north-indian.webp";
}

export function restaurantCover(id: string, cuisine: string) {
  const cover = (restaurantCovers as Record<string, { dish: string; src: string }>)[id];
  return cover ?? { dish: "", src: cuisineImage(cuisine) };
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
