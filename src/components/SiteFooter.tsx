"use client";

import { MapPin, Sparkles } from "lucide-react";
import { Brand } from "./FoodDesign";

export default function SiteFooter({
  cities, onHome, onBrowse, onGenie, account, pending = false,
}: {
  cities: readonly string[];
  onHome: () => void;
  onBrowse: () => void;
  onGenie: () => void;
  account: { label: string; onClick: () => void };
  pending?: boolean;
}) {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div className="site-footer-main">
          <div className="site-footer-brand"><Brand onHome={onHome} /></div>
          <nav aria-label="Footer navigation">
            <h2>Quick links</h2>
            <ul className="site-footer-links">
              <li><button type="button" onClick={onBrowse} disabled={pending}>Browse restaurants</button></li>
              <li><button type="button" onClick={onGenie} aria-haspopup="dialog" disabled={pending}><Sparkles size={15} aria-hidden="true" /> Ask Genie</button></li>
              <li><button type="button" onClick={account.onClick} disabled={pending}>{account.label}</button></li>
            </ul>
          </nav>
          <section aria-label="Delivery cities">
            <h2><MapPin size={19} aria-hidden="true" /> Delivering in</h2>
            <ul className="site-footer-cities">
              {cities.map((city) => <li key={city}>{city}</li>)}
            </ul>
          </section>
        </div>
        <div className="site-footer-bottom"><small>© Twiggy Genie</small></div>
      </div>
    </footer>
  );
}
