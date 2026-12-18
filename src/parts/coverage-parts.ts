/** Files `vitest.config.mts` leaves out of the coverage floors. */
export const COVERAGE_EXEMPT: string[] = [
  // No corrupt copy (`null`); session parts list functions gated where they live, and `frozen`, restated in the session fixture.
  "src/parts/db-parts.ts",
  "src/parts/session-parts.ts",
];
