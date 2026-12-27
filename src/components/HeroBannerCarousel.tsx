"use client";

import React, { useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, BadgePercent, Bike, MapPin, Share2, ShieldCheck, Sparkles } from "lucide-react";
import { FoodImage } from "./FoodDesign";

const TOTAL_SLIDES = 3;
const AUTO_ADVANCE_MS = 7000;

export default function HeroBannerCarousel({
  city,
  docked,
  groupCode,
  heroSearch,
  onStartChat,
  onOpenCart,
  onBrowseDeals,
}: {
  city: string;
  docked: boolean;
  groupCode: string | null;
  heroSearch: ReactNode;
  onStartChat: () => void;
  onOpenCart: () => void;
  onBrowseDeals: () => void;
}) {
  const [slide, setSlide] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (!docked || paused) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => {
      setSlide((current) => (current + 1) % TOTAL_SLIDES);
    }, AUTO_ADVANCE_MS);
    return () => window.clearInterval(timer);
  }, [docked, paused]);

  const activeSlide = docked ? slide : 0;

  return (
    <section
      className={"browse-hero browse-hero-carousel" + (docked ? " is-docked" : "")}
      aria-roledescription="carousel"
      aria-label="Featured Twiggy Genie highlights"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div
        className="browse-hero-track"
        style={{ transform: `translate3d(-${activeSlide * 100}%, 0, 0)` }}
      >
        <article className="browse-hero-slide" aria-hidden={activeSlide !== 0}>
          <FoodImage src="/food/hero.webp" priority sizes="(max-width: 1300px) 100vw, 1250px" />
          <div className="browse-hero-content">
            <div className="hero-location"><MapPin size={15} /> {city}</div>
            <h1>What are you craving?</h1>
            {heroSearch}
            <button className="hero-genie" type="button" onClick={onStartChat}>
              <Sparkles size={16} /> Let Genie find your meal <ArrowRight size={15} />
            </button>
          </div>
        </article>

        <article className="browse-hero-slide" aria-hidden={activeSlide !== 1}>
          <FoodImage src="/food/biryani.webp" sizes="(max-width: 1300px) 100vw, 1250px" />
          <div className="browse-hero-content">
            <div className="hero-location"><Share2 size={15} /> Ordering together</div>
            <h2>Order together in one shared cart</h2>
            <p className="hero-subtitle">
              Share one invite link with friends—every pick follows your diet and allergen rules before syncing to checkout.
            </p>
            <div className="hero-feature-catalog">
              <span className="hero-feature-chip"><Share2 size={13} /> One invite link</span>
              <span className="hero-feature-chip"><ShieldCheck size={13} /> Host safety filter</span>
              <span className="hero-feature-chip"><Sparkles size={13} /> Sync &amp; cancel anytime</span>
            </div>
            <button className="hero-cta-btn" type="button" onClick={onOpenCart}>
              {groupCode ? "Open shared order controls" : "Start a shared order"} <ArrowRight size={15} />
            </button>
          </div>
        </article>

        <article className="browse-hero-slide" aria-hidden={activeSlide !== 2}>
          <FoodImage src="/food/south-indian.webp" sizes="(max-width: 1300px) 100vw, 1250px" />
          <div className="browse-hero-content">
            <div className="hero-location"><BadgePercent size={15} /> Twiggy Genie Perks</div>
            <h2>Save more on every order</h2>
            <div className="hero-perk-cards">
              <div className="hero-perk-card">
                <strong><BadgePercent size={15} /> Free delivery ≥ ₹399</strong>
                <span>Save ₹29 automatically in your bill</span>
              </div>
              <div className="hero-perk-card">
                <strong><ShieldCheck size={15} /> Diet &amp; Allergen Guardrails</strong>
                <span>Veg, Jain &amp; allergen-safe menus</span>
              </div>
              <div className="hero-perk-card">
                <strong><Bike size={15} /> Voice AI &amp; Live ETA</strong>
                <span>Speak to Genie &amp; track orders live</span>
              </div>
            </div>
            <button className="hero-cta-btn" type="button" onClick={onBrowseDeals}>
              Explore nearby meals <ArrowRight size={15} />
            </button>
          </div>
        </article>
      </div>

      {docked && (
        <div className="hero-carousel-controls" aria-label="Banner slide controls">
          <button
            type="button"
            className="hero-carousel-arrow"
            aria-label="Previous banner"
            onClick={() => setSlide((current) => (current - 1 + TOTAL_SLIDES) % TOTAL_SLIDES)}
          >
            <ArrowLeft size={15} />
          </button>
          <div className="hero-carousel-dots" role="tablist" aria-label="Banner slides">
            {["Cravings", "Shared order", "Features & free delivery"].map((label, index) => (
              <button
                key={label}
                type="button"
                role="tab"
                aria-selected={activeSlide === index}
                aria-label={`Show ${label} banner`}
                className={"hero-carousel-dot" + (activeSlide === index ? " is-active" : "")}
                onClick={() => setSlide(index)}
              />
            ))}
          </div>
          <button
            type="button"
            className="hero-carousel-arrow"
            aria-label="Next banner"
            onClick={() => setSlide((current) => (current + 1) % TOTAL_SLIDES)}
          >
            <ArrowRight size={15} />
          </button>
        </div>
      )}
    </section>
  );
}
