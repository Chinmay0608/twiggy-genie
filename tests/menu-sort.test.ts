import { describe, expect, it } from "vitest";
import { MENU_SORT_OPTIONS, sortMenuDishes, spiceLabel, type SortableDish } from "@/lib/menu-sort";

const SAMPLE_MENU: SortableDish[] = [
  { id: "d1", name: "Fiery Vindaloo", price: 320, eta_minutes: 34, spice_level: 5 },
  { id: "d2", name: "Butter Paneer", price: 240, eta_minutes: 28, spice_level: 1 },
  { id: "d3", name: "Express Idli", price: 140, eta_minutes: 16, spice_level: 1 },
  { id: "d4", name: "Pepper Noodles", price: 210, eta_minutes: 22, spice_level: 3 },
];

describe("menu-sort helpers", () => {
  it("exposes all expected menu sort choices", () => {
    expect(MENU_SORT_OPTIONS.map((o) => o.id)).toEqual([
      "recommended",
      "eta",
      "price_asc",
      "price_desc",
      "spice_asc",
    ]);
  });

  it("keeps original order on recommended sort without mutating input", () => {
    const sorted = sortMenuDishes(SAMPLE_MENU, "recommended");
    expect(sorted.map((d) => d.id)).toEqual(["d1", "d2", "d3", "d4"]);
    expect(sorted).not.toBe(SAMPLE_MENU);
  });

  it("sorts dishes by delivery time ascending", () => {
    expect(sortMenuDishes(SAMPLE_MENU, "eta").map((d) => d.id)).toEqual(["d3", "d4", "d2", "d1"]);
  });

  it("sorts dishes by price low-to-high and high-to-low", () => {
    expect(sortMenuDishes(SAMPLE_MENU, "price_asc").map((d) => d.id)).toEqual(["d3", "d4", "d2", "d1"]);
    expect(sortMenuDishes(SAMPLE_MENU, "price_desc").map((d) => d.id)).toEqual(["d1", "d2", "d4", "d3"]);
  });

  it("sorts dishes from mild to spicy with deterministic price tie-breaking", () => {
    expect(sortMenuDishes(SAMPLE_MENU, "spice_asc").map((d) => d.id)).toEqual(["d3", "d2", "d4", "d1"]);
  });

  it("formats readable spice tiers across all levels", () => {
    expect(spiceLabel(0)).toBe("Mild");
    expect(spiceLabel(1)).toBe("Mild");
    expect(spiceLabel(2)).toBe("Medium");
    expect(spiceLabel(3)).toBe("Spicy");
    expect(spiceLabel(4)).toBe("Extra spicy");
  });
});
