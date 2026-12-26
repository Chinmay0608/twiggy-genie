"use client";

import { ArrowLeft, ArrowRight } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

const FOOD_PICKS = [
  { title: "Veg Dum Biryani", image: [0, 0] },
  { title: "Paneer Butter Masala", image: [0, 1] },
  { title: "Masala Dosa", image: [1, 0] },
  { title: "Idli Sambar", image: [1, 1] },
  { title: "Chole Bhature", image: [2, 0] },
  { title: "Pav Bhaji", image: [2, 1] },
  { title: "Veg Hakka Noodles", image: [3, 0] },
  { title: "Gulab Jamun", image: [3, 1] },
  { title: "Aloo Paratha", image: [0, 2] },
  { title: "Rava Upma", image: [0, 3] },
  { title: "Pani Puri", image: [1, 2] },
  { title: "Vada Pav", image: [1, 3] },
  { title: "Veg Thali", image: [2, 2] },
  { title: "Schezwan Fried Rice", image: [2, 3] },
  { title: "Millet Khichdi", image: [3, 2] },
  { title: "Rasmalai", image: [3, 3] },
];

export default function FoodPicker({ query, onPick }: { query: string; onPick: (title: string) => void }) {
  const id = useId();
  const strip = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: false });

  function updateEdges() {
    const list = strip.current;
    if (!list) return;
    const start = list.scrollLeft <= 1;
    const end = list.scrollLeft + list.clientWidth >= list.scrollWidth - 1;
    setEdges((previous) => previous.start === start && previous.end === end ? previous : { start, end });
  }

  useEffect(() => {
    const list = strip.current;
    if (!list) return;
    const observer = new ResizeObserver(updateEdges);
    observer.observe(list);
    updateEdges();
    return () => observer.disconnect();
  }, []);

  function page(direction: -1 | 1) {
    const list = strip.current;
    if (!list) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    list.scrollBy({ left: direction * list.clientWidth * 0.78, behavior: reduceMotion ? "instant" : "smooth" });
  }

  return (
    <section className="food-picker" aria-labelledby={id + "-title"}>
      <div className="section-heading food-picker-heading">
        <h2 id={id + "-title"}>Pick a dish</h2>
        <div className="food-picker-controls">
          <button type="button" aria-label="Previous dishes" aria-controls={id} disabled={edges.start} onClick={() => page(-1)}><ArrowLeft size={18} /></button>
          <button type="button" aria-label="More dishes" aria-controls={id} disabled={edges.end} onClick={() => page(1)}><ArrowRight size={18} /></button>
        </div>
      </div>
      <div ref={strip} id={id} className="food-picker-strip" onScroll={updateEdges}>
        {FOOD_PICKS.map(({ title, image: [column, row] }) => (
          <button key={title} type="button" className="food-pick" aria-pressed={query.toLowerCase() === title.toLowerCase()} onClick={() => onPick(title)}>
            <span className="food-pick-photo" aria-hidden="true" style={{ backgroundPosition: `${column / 3 * 100}% ${row / 3 * 100}%` }} />
            <span>{title}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
