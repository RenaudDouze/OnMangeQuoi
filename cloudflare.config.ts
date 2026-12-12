import { bindings, defineConfig, exports } from "cf/config";

export default defineConfig({
  worker: {
    name: "onmangequoi",
    compatibilityDate: "2025-09-01",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "worker/index.ts",
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
    },
    env: {
      MEAL_IMAGES: bindings.r2({ name: "onmangequoi-meal-images" }),
      MEAL_ROOM: bindings.durableObject({ worker: "onmangequoi", exportName: "MealRoom" }),
      CREATE_LIST_RATE_LIMITER: bindings.rateLimit({ namespace: "1001", simple: { limit: 30, period: 60 } }),
      READ_LIST_RATE_LIMITER: bindings.rateLimit({ namespace: "1002", simple: { limit: 120, period: 60 } }),
      IMAGE_WRITE_RATE_LIMITER: bindings.rateLimit({ namespace: "1003", simple: { limit: 20, period: 60 } }),
    },
    // Remplace les `migrations` de l'ancien wrangler.json. La classe existe déjà
    // en production avec un stockage SQLite : ne jamais changer `storage`, ni
    // retirer l'entrée sans tombstone (les données seraient perdues).
    exports: {
      MealRoom: exports.durableObject({ storage: "sqlite" }),
    },
  },
});
