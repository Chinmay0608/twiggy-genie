"use client";

import { Search, X } from "lucide-react";
import { useEffect, useId, useState } from "react";

export default function DishSearch({
  query,
  dishes,
  onSearch,
  onFocusChange,
  onDraftChange,
  className = "",
  placeholder = "Search dishes or spots",
}: {
  query: string;
  dishes: readonly string[] | null;
  onSearch: (value: string) => void;
  onFocusChange?: (focused: boolean) => void;
  onDraftChange?: (hasDraft: boolean) => void;
  className?: string;
  placeholder?: string;
}) {
  const listId = useId();
  const [draft, setDraft] = useState(query);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  useEffect(() => {
    setDraft(query);
    setOpen(false);
    setActive(-1);
  }, [query]);

  const term = draft.trim().toLowerCase();
  const words = term.split(/\s+/);
  const matches = open && term.length >= 3 && dishes ? dishes.filter((dish) =>
    words.every((word) => dish.toLowerCase().includes(word)),
  ).sort((a, b) => Number(b.toLowerCase().startsWith(term)) - Number(a.toLowerCase().startsWith(term)) || a.localeCompare(b)).slice(0, 7) : [];
  const highlighted = matches[active];

  function submit(value: string) {
    const search = value.trim();
    setDraft(search);
    setOpen(false);
    setActive(-1);
    onDraftChange?.(Boolean(search));
    onSearch(search);
  }

  return <div className={"hero-search-panel" + (className ? " " + className : "")}>
    <form className="hero-search" role="search" onSubmit={(event) => { event.preventDefault(); submit(highlighted ?? draft); }}>
      <Search size={20} aria-hidden="true" />
      <input
        aria-label="Search restaurants and dishes" placeholder={placeholder} value={draft}
        role="combobox" aria-autocomplete="list" aria-controls={listId} aria-expanded={matches.length > 0}
        aria-activedescendant={highlighted ? listId + "-" + active : undefined}
        onChange={(event) => {
          const next = event.target.value;
          setDraft(next);
          setOpen(true);
          setActive(-1);
          onDraftChange?.(Boolean(next.trim()));
        }}
        onFocus={() => {
          onFocusChange?.(true);
          if (draft.trim() !== query) setOpen(true);
        }}
        onBlur={() => {
          onFocusChange?.(false);
          setOpen(false);
          setActive(-1);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter") {
            event.preventDefault();
            submit(highlighted ?? draft);
            return;
          }
          if (event.key === "Escape" && open) {
            event.preventDefault();
            setOpen(false);
            setActive(-1);
          }
          if (matches.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            const index = active + (event.key === "ArrowDown" ? 1 : -1);
            const next = index < 0 ? matches.length - 1 : index % matches.length;
            setActive(next);
            document.getElementById(listId + "-" + next)?.scrollIntoView({ block: "nearest" });
          }
        }}
      />
      {draft && <button type="button" className="icon-button" aria-label="Clear search" onClick={() => submit("")}><X size={17} /></button>}
      <button className="button primary search-submit" type="submit">Search</button>
    </form>
    <ul id={listId} role="listbox" aria-label="Matching dishes" className="dish-suggestions" hidden={matches.length === 0}>
      {matches.map((dish, index) => <li
        role="option" aria-selected={active === index} id={listId + "-" + index} key={dish}
        onMouseDown={(event) => event.preventDefault()} onClick={() => submit(dish)}
      ><Search size={15} aria-hidden="true" /><span>{dish}</span></li>)}
    </ul>
  </div>;
}
