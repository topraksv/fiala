/** Files `vitest.config.mts` leaves out of the coverage floors. */
export const COVERAGE_EXEMPT: string[] = [
  // No corrupt copy set aside (`null`), and session parts that only list functions gated where they live.
  "src/parts/db-parts.ts",
  "src/parts/session-parts.ts",
];
