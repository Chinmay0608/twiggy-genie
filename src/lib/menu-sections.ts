const dishFamilies = [
  { label: "Dosa", pattern: /\bdosas?\b/i },
  { label: "Idli", pattern: /\bidlis?\b/i },
  { label: "Vada", pattern: /\bvadas?\b(?!\s+pav\b)/i },
  { label: "Biryani", pattern: /\bbiryanis?\b/i },
];

export function groupMenuDishes<T extends { name: string }>(dishes: readonly T[]) {
  const sections = new Map<string, { id: string; label: string; dishes: T[] }>();

  for (const dish of dishes) {
    const name = dish.name.trim().replace(/\s*\((?:combo|large|regular|special|coastal)\)$/i, "").trim();
    const label = dishFamilies.find(({ pattern }) => pattern.test(name))?.label ?? name;
    const key = label.toLowerCase().replace(/\s+/g, " ");
    let section = sections.get(key);
    if (!section) {
      const id = key.replaceAll(" ", "-");
      section = { id, label, dishes: [] };
      sections.set(key, section);
    }
    section.dishes.push(dish);
  }

  return [...sections.values()].sort((a, b) => a.label.localeCompare(b.label, "en-IN"));
}
