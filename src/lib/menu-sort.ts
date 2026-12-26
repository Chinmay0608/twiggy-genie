export type MenuSortOption = "recommended" | "eta" | "price_asc" | "price_desc" | "spice_asc";

export interface SortableDish {
  id: string;
  name: string;
  price: number;
  eta_minutes: number;
  spice_level: number;
}

export const MENU_SORT_OPTIONS: ReadonlyArray<{ id: MenuSortOption; label: string }> = [
  { id: "recommended", label: "Recommended" },
  { id: "eta", label: "Delivery time: Fastest" },
  { id: "price_asc", label: "Price: Low to High" },
  { id: "price_desc", label: "Price: High to Low" },
  { id: "spice_asc", label: "Spice: Mild to Spicy" },
];

/**
 * Returns a human-readable spice tier label for a dish's numeric spice level.
 */
export function spiceLabel(spiceLevel: number): string {
  if (spiceLevel <= 1) return "Mild";
  if (spiceLevel === 2) return "Medium";
  if (spiceLevel === 3) return "Spicy";
  return "Extra spicy";
}

/**
 * Sorts a restaurant's safe dishes without mutating the input array.
 */
export function sortMenuDishes<T extends SortableDish>(dishes: readonly T[], sortBy: MenuSortOption): T[] {
  if (sortBy === "recommended") return [...dishes];
  return [...dishes].sort((a, b) => {
    if (sortBy === "eta") {
      return a.eta_minutes - b.eta_minutes || a.price - b.price || a.name.localeCompare(b.name);
    }
    if (sortBy === "price_asc") {
      return a.price - b.price || a.eta_minutes - b.eta_minutes || a.name.localeCompare(b.name);
    }
    if (sortBy === "price_desc") {
      return b.price - a.price || a.eta_minutes - b.eta_minutes || a.name.localeCompare(b.name);
    }
    return a.spice_level - b.spice_level || a.price - b.price || a.name.localeCompare(b.name);
  });
}
