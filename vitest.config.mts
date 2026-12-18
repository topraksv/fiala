import { defineConfig } from "vitest/config";
import { COVERAGE_EXEMPT } from "./src/parts/coverage-parts";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    coverage: {
      provider: "v8",
      // The layers that decide what a record means, what gets written and what
      // leaves the device (services). A
      // glob rather than a list: a new file there is gated the day it lands,
      // with nobody having to remember to add it. Screens, tokens and the
      // React and device bindings in `src/kit/ui` are not here: Playwright's
      // flows and the contract tests own them (decision 87). Of the app's own
      // `src/db`, only its ids: the rest is drizzle-kit's migrations and, in
      // Helix, a constant table of foreign keys.
      include: ["src/domain/**/*.ts", "src/services/**/*.ts", "src/kit/services/**/*.ts", "src/data/**/*.ts", "src/db/ids.ts", "src/auth/**/*.ts", "src/sync/**/*.ts", "src/kit/domain/**/*.ts", "src/kit/data/**/*.ts", "src/kit/db/**/*.ts", "src/kit/auth/**/*.ts", "src/kit/sync/**/*.ts", "src/parts/sync-parts.ts", "src/parts/write-parts.ts", "src/parts/reset-parts.ts", "src/parts/reminder-parts.ts", "src/parts/db-parts.ts", "src/parts/session-parts.ts"],
      // React's binding over the live stores: one hook call per store, and
      // what it would decide is `live-query.ts`, which is gated. `supabase.ts`
      // only builds the client, which every test replaces.
      exclude: ["src/data/hooks.ts", "src/kit/sync/supabase.ts", ...COVERAGE_EXEMPT],
      reportsDirectory: "coverage",
      reporter: ["text", "json-summary"],
      // Every gated file at 100% (decision 87): a new branch fails until a test drives it or it is deleted.
      thresholds: {
        perFile: true,
        branches: 100,
        functions: 100,
        lines: 100,
        statements: 100,
      },
    },
  },
});
