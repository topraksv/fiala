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
      // Both assert the exact source text of `src/`: the kit's reads every
      // key-value write, Helix's `parts/reminder-parts.ts` and `auth/session.ts`.
      // Stryker's instrumented copy never matches, and no mutant can make them
      // fail. The behavioural tests for `domain/privacy.ts` stay.
      "tests/repo/privacy-wiring.test.ts",
      "tests/repo/account-wiring.test.ts",
      // Helix's: mutating process workers do not reliably apply mid-test TZ
      // changes; calendar behaviour stays covered by deterministic date inputs.
      "tests/domain/locale-timezone.test.ts",
      // Helix's: instrumentation turns the 100k-row release-budget suite into a
      // benchmark that exhausts the test timeout.
      "tests/domain/performance.test.ts",
    ],
    environment: "node",
    // Stryker stops a mutant at its first failing test, and Vitest's order puts
    // the slowest file first, so a mutant a unit test kills at once still
    // waited for the benchmark. Fastest first lets the cheap kill come first;
    // the file that just failed stays first, as the next mutant sits beside the
    // last (gital-fiyat decide.ts 178-302: 400 -> 369 s, the same 167 kills).
    sequence: {
      sequencer: class FastestFirst extends BaseSequencer {
        override async sort(files: Parameters<BaseSequencer["sort"]>[0]) {
          const failed = (f: (typeof files)[number]) => (this.ctx.cache.getTestSpecificationResult(f)?.failed ? 0 : 1);
          return (await super.sort(files)).reverse().sort((a, b) => failed(a) - failed(b));
        }
      },
    },
    // Instrumentation, not the tests, makes Vitest's 5-second default too
    // short (Helix's `utf8ByteLength` over a maximum-size backup); the normal
    // gate keeps the default.
    testTimeout: 60_000,
  },
});
