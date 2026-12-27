import { describe, expect, it } from "vitest";
import catalogDishes from "@/data/dishes.json";
import restaurants from "@/data/restaurants.json";
import { groupMenuDishes } from "@/lib/menu-sections";

describe("restaurant dish sections", () => {
  it("groups Chaat Hub 1's idli, dosa, and vada variants separately", () => {
    const restaurant = restaurants.find(({ name }) => name === "Chaat Hub 1")!;
    const visibleDishes = catalogDishes.filter((dish) => dish.restaurant_id === restaurant.id && dish.veg_type === "veg");
    const sections = groupMenuDishes(visibleDishes);

    expect(sections.map(({ label }) => label)).toEqual(["Dosa", "Idli", "Lemon Rice", "Rava Upma", "Vada"]);
    for (const [label, pattern] of [
      ["Dosa", /\bdosa\b/i], ["Idli", /\bidli\b/i], ["Vada", /\bvada\b/i],
    ] as const) {
      expect(sections.find((section) => section.label === label)?.dishes).toEqual(
        visibleDishes.filter((dish) => pattern.test(dish.name)),
      );
    }
  });

  it("keeps distinct dishes separate and preserves the menu sort within a section", () => {
    const dishes = ["Vada Pav", "Medu Vada", "Idli Sambar (Special)", "Idli Sambar", "Pani Puri (Large)", "Pani Puri"]
      .map((name, id) => ({ name, id }));
    const sections = groupMenuDishes(dishes);
    expect(sections.map(({ label }) => label)).toEqual(["Idli", "Pani Puri", "Vada", "Vada Pav"]);
    expect(sections[0].dishes).toEqual([dishes[2], dishes[3]]);
    expect(sections[1].dishes).toEqual([dishes[4], dishes[5]]);
    expect(groupMenuDishes([])).toEqual([]);
  });

  it("shows each catalog dish once under a section in every restaurant", () => {
    for (const restaurant of restaurants) {
      const dishes = catalogDishes.filter((dish) => dish.restaurant_id === restaurant.id);
      const sections = groupMenuDishes(dishes);
      expect(new Set(sections.map(({ id }) => id)).size).toBe(sections.length);
      expect(sections.flatMap((section) => section.dishes.map(({ id }) => id)).sort())
        .toEqual(dishes.map(({ id }) => id).sort());
    }
  });
});
