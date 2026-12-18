import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { evaluate as evaluateMutation, recordedFrom, scoreOf, scoresFromReport, shardOfScope, weigherOf } from "../../scripts/check-mutation-ratchet.mjs";
import { selectMutationScope } from "../../stryker.ci.config.mjs";

const root = join(import.meta.dirname, "../..");

describe("mutation ratchet", () => {
  const present = () => true;

  it("counts a timeout as detected and an uncovered mutant against the total", () => {
    expect(scoreOf([{ status: "Killed" }, { status: "Timeout" }, { status: "Survived" }, { status: "NoCoverage" }])).toBe(50);
    expect(scoreOf([{ status: "CompileError" }])).toBe(100);
    expect(scoresFromReport({ files: { "a.ts": { mutants: [{ status: "Killed" }, { status: "Survived" }] } } })).toEqual({ "a.ts": 50 });
  });

  it("holds a file to its recorded score, half a point of runner drift aside", () => {
    expect(evaluateMutation({ "a.ts": 91.4 }, { files: { "a.ts": { score: 91.8 } } }, present).problems).toEqual([]);
    expect(evaluateMutation({ "a.ts": 91.2 }, { files: { "a.ts": { score: 91.8 } } }, present).problems[0]).toMatch(/^WORSE a\.ts: 91\.80 -> 91\.20\./);
    // A rise is reported, not failed, so it can be recorded.
    expect(evaluateMutation({ "a.ts": 95 }, { files: { "a.ts": { score: 91.8 } } }, present)).toEqual({ problems: [], improvements: ["a.ts: 91.80 -> 95.00"] });
  });

  it("records the counts behind each score, what they cost, and the tree it was measured on, only if that tree holds the code", () => {
    const mutants = ["Killed", "Timeout", "Survived", "NoCoverage", "CompileError"].map((status, index) => ({ status, ...(index < 3 && { testsCompleted: 10 * (index + 1), duration: 100.4 * (index + 1) }) }));
    const atHead = () => "x";
    expect(recordedFrom({ files: { "a.ts": { source: "x", mutants } } }, "abc", "2026-10-08", atHead)).toEqual({
      "a.ts": { score: 50, killed: 1, timeout: 1, survived: 1, noCoverage: 1, cost: 60, ms: 602, measuredOn: "abc", measuredDate: "2026-10-08" },
    });
    expect(() => recordedFrom({ files: { "a.ts": { source: "x", mutants }, "b.ts": { source: "y", mutants } } }, "abc", "2026-10-08", atHead)).toThrow("Commit first: abc does not hold the code measured in b.ts.");
  });

  /**
   * The delivery gate runs in shards (`ci.yml`). What has to hold is that
   * together they are exactly the scope (nothing mutated twice, nothing left
   * out) and that every runner deals the same hand from the same tree.
   */
  it("deals every file of the scope to exactly one shard, heaviest first", () => {
    const sizes: Record<string, number> = { "a.ts": 900, "b.ts": 500, "c.ts": 400, "d.ts": 300, "e.ts": 100 };
    const files = Object.keys(sizes);
    const sizeOf = (file: string) => sizes[file]!;
    const shards = [1, 2, 3].map((shard) => shardOfScope(files, `${shard}/3`, sizeOf));
    expect(shards).toEqual([["a.ts"], ["b.ts", "e.ts"], ["c.ts", "d.ts"]]);
    expect(shardOfScope(files, undefined, sizeOf)).toBe(files);
    expect(shardOfScope(["only.ts"], "3/3", () => 1)).toEqual([]);
    for (const spec of ["0/3", "4/3", "1/0", "2", "a/b"]) {
      expect(() => shardOfScope(files, spec, sizeOf), spec).toThrow(/MUTATION_SHARD/);
    }
  });

  it("weighs a file by its recorded time, an older entry's test runs at the timed rate, and an unrecorded one by bytes", () => {
    const sizes: Record<string, number> = { "timed.ts": 100, "plain.ts": 300, "old.ts": 100, "new.ts": 200 };
    const sizeOf = (file: string) => {
      if (!(file in sizes)) throw new Error(`ENOENT ${file}`);
      return sizes[file]!;
    };
    const recorded = { "timed.ts": { cost: 100, ms: 3000 }, "plain.ts": { cost: 100, ms: 1000 }, "old.ts": { cost: 50 }, "gone.ts": { cost: 5 } };
    const weightOf = weigherOf(recorded, sizeOf);
    expect(["timed.ts", "plain.ts", "old.ts", "new.ts", "gone.ts", "missing.ts"].map(weightOf)).toEqual([3000, 1000, 1000, 2000, 100, 0]);
    expect(weigherOf({ "old.ts": { cost: 50 } }, sizeOf)("new.ts"), "untimed floors keep test runs as the unit").toBe(100);
    expect(weigherOf({}, sizeOf)("new.ts")).toBe(200);
  });

  // A push that touches nothing in scope mutates the sentinels; an unrecorded
  // one fails that push for a reason it did not cause.
  it("has a recorded floor for every sentinel, with the counts that derive it", () => {
    const recorded = JSON.parse(readFileSync(join(root, "mutation-baseline.json"), "utf8")).files;
    const sentinels = selectMutationScope({ base: "", head: "", eventName: "workflow_dispatch", cwd: root });
    expect(sentinels.filter((file: string) => recorded[file] === undefined)).toEqual([]);
    for (const [file, entry] of Object.entries(recorded) as [string, Record<string, number>][]) {
      const detected = entry.killed! + entry.timeout!;
      const valid = detected + entry.survived! + entry.noCoverage!;
      expect(valid === 0 ? 100 : Number(((detected / valid) * 100).toFixed(2)), file).toBe(entry.score);
      expect(entry.measuredOn, file).toMatch(/^[0-9a-f]{40}$/);
      expect(entry.measuredDate, file).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("refuses a file nobody measured and an entry whose file is gone", () => {
    const { problems } = evaluateMutation({ "new.ts": 99 }, { files: { "gone.ts": { score: 80 } } }, (file) => file !== "gone.ts");
    expect(problems.map((problem) => problem.split(" ")[0])).toEqual(["UNRECORDED", "STALE"]);
  });

  it("runs a mutant's covering tests by name, and a static one by the tests that load its file", async () => {
    const { strykerPlugins } = await import("../../scripts/stryker-vitest-files.mjs");
    const calls: { testIds?: string[]; testFiles?: string[]; relatedFiles?: string[] }[] = [];
    const upstream = {
      run: (options: { testIds?: string[]; testFiles?: string[]; relatedFiles?: string[] }) => calls.push(options),
      // The upstream shape: a mutant run is a run of its covering tests, none named for a static mutant.
      mutantRun(this: { run: (options: object) => unknown }, options: { testFilter?: string[]; sandboxFileName: string }) {
        return this.run({ testIds: options.testFilter, relatedFiles: [options.sandboxFileName] });
      },
    };
    const injector = { provideValue: () => ({ injectClass: () => upstream }) };
    // `run` is the upstream runner's own method, not part of Stryker's `TestRunner` contract.
    const runner = strykerPlugins[0]!.factory(injector) as unknown as {
      run: (options: object) => void;
      mutantRun: (options: object) => Promise<unknown>;
    };
    runner.run({ testIds: ["tests/a.test.ts#suite > one"], relatedFiles: ["x"] });
    runner.run({ relatedFiles: ["x"] });
    expect(calls).toEqual([{ testIds: ["tests/a.test.ts#suite > one"], relatedFiles: ["x"] }, { relatedFiles: ["x"] }]);

    calls.length = 0;
    const loader = resolve(process.cwd(), "scripts/stryker-vitest-files.mjs");
    await runner.mutantRun({ sandboxFileName: loader });
    expect(calls[0]?.testFiles).toEqual(expect.arrayContaining([resolve(process.cwd(), "tests/repo/mutation-ratchet.test.ts")]));
    expect(calls[0]?.testFiles?.every((file) => file.endsWith(".test.ts"))).toBe(true);
    // A dry run, and a mutant with covering tests, are not narrowed by the graph.
    await runner.mutantRun({ testFilter: ["tests/a.test.ts#one"], sandboxFileName: loader });
    expect(calls[1]).toEqual({ testIds: ["tests/a.test.ts#one"], relatedFiles: [loader] });
    runner.run({ relatedFiles: [loader] });
    expect(calls[2]).toEqual({ relatedFiles: [loader] });
  });
});
