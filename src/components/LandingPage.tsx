"use client";

import { ArrowRight, MapPin, Search, Sparkles } from "lucide-react";
import { useState } from "react";
import { Brand, FOOD_CATEGORIES, FoodImage } from "./FoodDesign";
import SiteFooter from "./SiteFooter";

export const DELIVERY_CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];

export function LandingPage({
  city, pending, error, onCity, onExplore, onGenie, onAuth,
}: {
  city: string;
  pending: boolean;
  error: string;
  onCity: (city: string) => void;
  onExplore: (query: string, cuisine?: string) => void;
  onGenie: () => void;
  onAuth: (mode: "login" | "signup") => void;
}) {
  const [query, setQuery] = useState("");
  const scrollHome = () => window.scrollTo({ top: 0, behavior: "instant" });

  return <div className="landing">
    <header className="landing-header">
      <Brand />
      <nav aria-label="Account">
        <button type="button" className="landing-login" onClick={() => onAuth("login")}>Log in</button>
        <button type="button" className="button primary" onClick={() => onAuth("signup")}>Sign up <ArrowRight size={15} /></button>
      </nav>
    </header>

    <main className="landing-content">
      <section className="landing-hero" aria-labelledby="landing-heading">
        <div className="landing-hero-copy">
          <label className="landing-city"><MapPin size={17} />
            <span>Delivering in</span>
            <select aria-label="Delivery city" value={city} onChange={(event) => onCity(event.target.value)}>
              {DELIVERY_CITIES.map((option) => <option key={option}>{option}</option>)}
            </select>
          </label>
          <h1 id="landing-heading">Find your<br /><em>next bite.</em></h1>
          <p>Find your favourites nearby, from crispy dosas to late-night biryani.</p>
          <form className="landing-search" role="search" onSubmit={(event) => { event.preventDefault(); onExplore(query.trim()); }}>
            <Search size={21} aria-hidden="true" />
            <input aria-label="Search dishes or restaurants" placeholder="Try dosa, biryani, or a restaurant" value={query} onChange={(event) => setQuery(event.target.value)} />
            <button type="submit" className="button primary" disabled={pending}>Explore <ArrowRight size={16} /></button>
          </form>
          <button className="landing-genie-link" type="button" onClick={onGenie} disabled={pending}><Sparkles size={18} /> Ask Genie to find a meal</button>
          {pending && <p className="landing-status" role="status">Opening your local menu…</p>}
          {error && <p className="feedback is-error" role="alert">{error}</p>}
        </div>

        <div className="landing-hero-photo">
          <FoodImage src="/food/landing-dosa.webp" alt="Masala dosa with sambar and coconut chutney" priority sizes="(max-width: 760px) 100vw, 48vw" />
          <button className="landing-photo-link" type="button" onClick={() => onExplore("dosa", "South Indian")} disabled={pending}>
            <span><b>Masala dosa</b><small>Explore South Indian</small></span><ArrowRight size={19} />
          </button>
        </div>
      </section>

      <section className="landing-cravings" aria-labelledby="cravings-heading">
        <div className="section-heading"><h2 id="cravings-heading">Pick a craving</h2>
          <button className="text-button" type="button" disabled={pending} onClick={() => onExplore("")}>Browse restaurants <ArrowRight size={16} /></button></div>
        <div className="landing-craving-grid">
          {FOOD_CATEGORIES.map(({ title, slug }) => <button className="landing-craving" key={slug} type="button"
            disabled={pending} onClick={() => onExplore("", title)}>
            <span className="landing-craving-photo"><FoodImage src={"/food/" + slug + ".webp"} sizes="(max-width: 735px) 44vw, 200px" /></span>
            <span className="landing-craving-title">{title}<ArrowRight size={15} /></span>
          </button>)}
        </div>
      </section>
    </main>
    <SiteFooter cities={DELIVERY_CITIES} onHome={scrollHome} pending={pending}
      onBrowse={() => { scrollHome(); onExplore(""); }}
      onGenie={() => { scrollHome(); onGenie(); }}
      account={{ label: "Log in", onClick: () => onAuth("login") }} />
  </div>;
}
