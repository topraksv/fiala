import { defineConfig } from "vitest/config";
import { BaseSequencer } from "vitest/node";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    exclude: [
      // Scans every file under `src/` for colour and size literals. Stryker
      // runs against an instrumented copy whose mutant ids are quoted strings
      // ("1a", "2f"), which read as an alpha channel, so the dry run dies. It
      // guards `src/ui`, which is not mutated, and stays in the normal gate.
      "tests/ui/design-system-contract.test.ts",
      // Gital's: re-hashes gital-fiyat's build in `src/engine`, which Stryker's copy
      // rewrites (`disableTypeChecks` prepends `// @ts-nocheck` under `src/`).
      // Nothing it reads is mutated; it stays in the normal gate.
      "tests/repo/engine-stamp.test.ts",
      // Reads mutation-baseline.json, so a member's first record could never
      // pass the dry run; it tests `scripts/`, which no scope mutates.
      "tests/repo/mutation-ratchet.test.ts",
    ],
    environment: "node",
    // Stryker stops a mutant at its first failing test, and Vitest's order puts
    // the slowest file first, so a mutant a unit test kills at once still
    // waited for the benchmark. Fastest first lets the cheap kill come first.
    sequence: {
      sequencer: class FastestFirst extends BaseSequencer {
        override async sort(files: Parameters<BaseSequencer["sort"]>[0]) {
          return (await super.sort(files)).reverse();
        }
      },
    },
    // Instrumentation, not the tests, makes Vitest's 5-second default too
    // short; the normal gate keeps the default.
    testTimeout: 60_000,
  },
});
