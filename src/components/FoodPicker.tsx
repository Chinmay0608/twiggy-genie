"use client";

import { ArrowLeft, ArrowRight } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from "react";

const FOOD_PICKS = [
  { title: "Veg Dum Biryani", src: "/food/picks/veg-dum-biryani.webp" },
  { title: "Paneer Butter Masala", src: "/food/picks/paneer-butter-masala.webp" },
  { title: "Masala Dosa", src: "/food/picks/masala-dosa.webp" },
  { title: "Idli Sambar", src: "/food/picks/idli-sambar.webp" },
  { title: "Chole Bhature", src: "/food/picks/chole-bhature.webp" },
  { title: "Pav Bhaji", src: "/food/picks/pav-bhaji.webp" },
  { title: "Veg Hakka Noodles", src: "/food/picks/veg-hakka-noodles.webp" },
  { title: "Gulab Jamun", src: "/food/picks/gulab-jamun.webp" },
  { title: "Aloo Paratha", src: "/food/picks/aloo-paratha.webp" },
  { title: "Rava Upma", src: "/food/picks/rava-upma.webp" },
  { title: "Pani Puri", src: "/food/picks/pani-puri.webp" },
  { title: "Vada Pav", src: "/food/picks/vada-pav.webp" },
  { title: "Veg Thali", src: "/food/picks/veg-thali.webp" },
  { title: "Schezwan Fried Rice", src: "/food/picks/schezwan-fried-rice.webp" },
  { title: "Millet Khichdi", src: "/food/picks/millet-khichdi.webp" },
  { title: "Rasmalai", src: "/food/picks/rasmalai.webp" },
];

export default function FoodPicker({
  query,
  availableDishes,
  onPick,
}: {
  query: string;
  availableDishes?: string[] | null;
  onPick: (title: string) => void;
}) {
  const id = useId();
  const strip = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [edges, setEdges] = useState({ start: true, end: false });
  const [hoveredTitle, setHoveredTitle] = useState<string | null>(null);
  const [indicator, setIndicator] = useState({ left: 0, top: 0, width: 0, visible: false });

  const visiblePicks = availableDishes
    ? FOOD_PICKS.filter(({ title }) =>
        availableDishes.some((dishName) => dishName.toLowerCase().includes(title.toLowerCase())),
      )
    : FOOD_PICKS;
  const pickSignature = visiblePicks.map((item) => item.title).join("|");
  const activeTitle = visiblePicks.find((item) => item.title.toLowerCase() === query.toLowerCase())?.title ?? null;
  const indicatorTitle = hoveredTitle ?? activeTitle;

  const updateEdges = useCallback(() => {
    const list = strip.current;
    if (!list) return;
    const start = list.scrollLeft <= 1;
    const end = list.scrollLeft + list.clientWidth >= list.scrollWidth - 1;
    setEdges((previous) => previous.start === start && previous.end === end ? previous : { start, end });
  }, []);

  const syncIndicator = useCallback(() => {
    if (!indicatorTitle) {
      setIndicator((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }
    const btn = itemRefs.current.get(indicatorTitle);
    if (!btn) {
      setIndicator((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }
    const label = btn.querySelector<HTMLElement>(".food-pick-label");
    const width = label
      ? Math.max(36, Math.min(label.offsetWidth + 8, Math.max(36, btn.offsetWidth - 12)))
      : Math.max(36, Math.min(56, btn.offsetWidth - 16));
    const left = btn.offsetLeft + (btn.offsetWidth - width) / 2;
    const top = btn.offsetTop + btn.offsetHeight - 4;
    setIndicator({ left, top, width, visible: true });
  }, [indicatorTitle]);

  useEffect(() => {
    const list = strip.current;
    if (!list) return;
    list.scrollLeft = 0;
    const observer = new ResizeObserver(() => {
      updateEdges();
      syncIndicator();
    });
    observer.observe(list);
    updateEdges();
    syncIndicator();
    return () => observer.disconnect();
  }, [pickSignature, updateEdges, syncIndicator]);

  useEffect(() => {
    syncIndicator();
  }, [syncIndicator]);

  if (availableDishes && visiblePicks.length === 0) {
    return null;
  }

  function page(direction: -1 | 1) {
    const list = strip.current;
    if (!list) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    list.scrollBy({ left: direction * list.clientWidth * 0.78, behavior: reduceMotion ? "instant" : "smooth" });
  }

  const isCompact = visiblePicks.length <= 6;
  const canScroll = !(edges.start && edges.end);

  return (
    <section className="food-picker" aria-labelledby={id + "-title"}>
      <div className="section-heading food-picker-heading">
        <h2 id={id + "-title"}>Pick a dish</h2>
      </div>
      <div className={"food-picker-carousel" + (canScroll ? "" : " no-arrows")}>
        {canScroll && (
          <button
            type="button"
            className="food-picker-nav"
            aria-label="Scroll dishes left"
            aria-controls={id}
            disabled={edges.start}
            onClick={() => page(-1)}
          >
            <ArrowLeft size={18} />
          </button>
        )}
        <div
          ref={strip}
          id={id}
          style={{ "--pick-count": visiblePicks.length } as CSSProperties}
          className={"food-picker-strip" + (isCompact ? " is-compact" : "")}
          onScroll={updateEdges}
          onMouseLeave={() => setHoveredTitle(null)}
        >
          {visiblePicks.map(({ title, src }) => {
            const pressed = query.toLowerCase() === title.toLowerCase();
            return (
              <button
                key={title}
                ref={(el) => {
                  if (el) itemRefs.current.set(title, el);
                  else itemRefs.current.delete(title);
                }}
                type="button"
                className="food-pick"
                aria-pressed={pressed}
                onMouseEnter={() => setHoveredTitle(title)}
                onFocus={() => setHoveredTitle(title)}
                onBlur={() => setHoveredTitle((current) => (current === title ? null : current))}
                onClick={() => onPick(title)}
              >
                <span className="food-pick-photo" aria-hidden="true">
                  <span className="food-pick-halo" />
                  <span className="food-pick-plate" style={{ backgroundImage: `url("${src}")` }} />
                </span>
                <span className="food-pick-label">{title}</span>
              </button>
            );
          })}
          <span
            aria-hidden="true"
            className={"food-pick-indicator" + (indicator.visible ? " is-visible" : "")}
            style={{
              width: `${indicator.width}px`,
              transform: `translate3d(${indicator.left}px, ${indicator.top}px, 0)`,
            }}
          />
        </div>
        {canScroll && (
          <button
            type="button"
            className="food-picker-nav"
            aria-label="Scroll dishes right"
            aria-controls={id}
            disabled={edges.end}
            onClick={() => page(1)}
          >
            <ArrowRight size={18} />
          </button>
        )}
      </div>
    </section>
  );
}
