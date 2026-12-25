import fs from "node:fs";
import path from "node:path";

for (const envFile of [".env.local", ".env"]) {
  const full = path.resolve(process.cwd(), envFile);
  if (fs.existsSync(full) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(full);
  }
}

import { getStore } from "../src/lib/db";

async function main() {
  const store = getStore();
  await store.ensureSeeded();
  const restaurants = await store.getAllRestaurants();
  const dishes = await store.getAllDishes();
  console.log(
    `Seed verified (${process.env.MONGODB_URI ? "MongoDB" : "Memory"}): ${restaurants.length} restaurants, ${dishes.length} dishes.`,
  );
  process.exit(0);
}

main().catch((err) => {
  console.error("Seed failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
