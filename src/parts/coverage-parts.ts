/**
 * Files `vitest.config.mts` leaves out of the coverage floors: below them when services joined the gated layers.
 * Each line goes when its tests reach the floor.
 */
export const COVERAGE_EXEMPT = [
  "src/kit/services/pdf-text.ts",
  "src/kit/services/picked-file.ts",
  "src/services/export-import.ts",
  "src/services/guide.ts",
];
