import { describe, expect, it } from "vitest";

import { evaluate, measure } from "../../scripts/check-size-ratchet.mjs";

describe("size ratchet", () => {
  it("counts non-whitespace characters of code, so joining lines changes nothing, and leaves generated files out", () => {
    const files = { "src/a.ts": "a b\n\n  c\n", "src/b.ts": "ab c", "src/db/migrations/m.js": "x\n", "src/sync/database.types.ts": "x\n", "tests/a.test.ts": "t\n", "tests/f.html": "h\n" };
    expect(measure(Object.keys(files), (file: string) => files[file as keyof typeof files])).toEqual({ src: 6, srcLines: 3, tests: 1, testsLines: 1 });
  });

  it("fails growth and an unrecorded part, and reports a drop without failing", () => {
    expect(evaluate({ src: 11, tests: 5 }, { src: 10 }).problems).toEqual(["src grew 10 -> 11 characters (+1).", "tests has no recorded size."]);
    expect(evaluate({ src: 9, tests: 5 }, { src: 10, tests: 5 })).toEqual({ problems: [], improvements: ["src: 10 -> 9"] });
  });
});
