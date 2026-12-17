import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

import { CI_EXECUTED_SCRIPTS, classify } from "../../scripts/classify-changes.mjs";
import { APP } from "../../src/parts/identity";

const root = join(import.meta.dirname, "../..");
const classifier = join(root, "scripts/classify-changes.mjs");

/** A scratch repository with one committed file; the caller removes it. */
function repositoryWith(file: string) {
  const repository = mkdtempSync(join(tmpdir(), `${APP}-classifier-`));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repository, encoding: "utf8" }).trim();
  git("init", "--quiet");
  git("config", "user.email", "classifier@example.invalid");
  git("config", "user.name", "Classifier Test");
  mkdirSync(join(repository, file, ".."), { recursive: true });
  writeFileSync(join(repository, file), "export const shipped = true;\n");
  git("add", ".");
  git("commit", "--quiet", "-m", "base");
  return { repository, base: git("rev-parse", "HEAD"), git };
}

// A member lacks some of these directories, so a missing one is empty.
function filesUnder(directory: string): string[] {
  const absolute = join(root, directory);
  if (!existsSync(absolute)) return [];
  return readdirSync(absolute).flatMap((entry) => {
    const path = join(absolute, entry);
    return statSync(path).isDirectory() ? filesUnder(relative(root, path)) : [relative(root, path).replaceAll("\\", "/")];
  });
}

const run = (repository: string, ...refs: string[]) =>
  execFileSync(process.execPath, [classifier, ...refs], { cwd: repository, encoding: "utf8" });

describe("classify-changes", () => {
  it("keeps the light gate as the minimum for a no-impact push", () => {
    expect(
      classify([
        "README.md",
        "docs/BACKLOG.md",
        "assets/screenshots/dashboard-dark.png",
        ".gitignore",
        "CHANGELOG.md",
        ".mcp.json",
        "AGENTS.md",
        ".claude/hooks/stop-gate.sh",
      ]),
    ).toMatchObject({
      full_gate: false,
      run_web_build: false,
      run_e2e: false,
      deploy_web: false,
      deploy_mobile: false,
      reason: "no application impact; light gate retained",
    });
  });

  it("runs and ships everything when no diff is available", () => {
    expect(classify(null)).toMatchObject({
      full_gate: true,
      run_web_build: true,
      run_e2e: true,
      deploy_web: true,
      deploy_mobile: true,
      reason: "no diff available; fail-open full gate and dual deploy",
    });
  });

  it("escalates an unrecognised path instead of guessing", () => {
    expect(classify(["babel.config.js", "somewhere/new.ts"])).toMatchObject({
      full_gate: true,
      run_web_build: true,
      run_e2e: true,
      deploy_web: true,
      deploy_mobile: true,
    });
  });

  it.each([
    ["a record's meaning moved", ["src/domain/lists.ts"], true],
    ["the local database moved", ["src/db/migrations/0001_items.sql"], true],
    ["the root layout moved", ["src/app/_layout.tsx"], true],
    ["a screen moved", ["src/app/privacy.tsx"], false],
    ["a token moved", ["src/ui/theme.ts"], false],
    ["an interface string moved", ["src/i18n/tr.ts"], false],
    ["nothing moved", [], false],
  ])("full gate when %s", (_, files, full) => {
    expect(classify(files).full_gate).toBe(full);
  });

  it.each([
    ["coverage policy", "vitest.config.mts", false],
    ["mutation policy", "stryker.config.mjs", false],
    ["a test behind the coverage floors", "tests/domain/lists.test.ts", false],
    ["the tests' shared harness", "tests/helpers.ts", false],
    ["database configuration", "drizzle.config.ts", false],
    ["Supabase migration", "supabase/migrations/0001_init.sql", false],
    ["dependency lock", "package-lock.json", true],
    ["Babel configuration", "babel.config.js", true],
    ["routing infrastructure", "src/app/(tabs)/_layout.tsx", true],
    ["HTML security shell", "src/app/+html.tsx", true],
    ["delivery workflow", ".github/workflows/ci.yml", true],
    ["native config plugin", "plugins/with-native-name.js", false],
  ])("treats %s as high risk", (_, file, shipping) => {
    const result = classify([file]);
    expect(result.full_gate, file).toBe(true);
    expect(result.deploy_mobile, file).toBe(shipping);
  });

  it("keeps every current UI module, interface string, and route leaf on the light tier", () => {
    const routeLeaves = filesUnder("src/app").filter(
      (file) => file.endsWith(".tsx") && !file.endsWith("/_layout.tsx") && !file.endsWith("/+html.tsx"),
    );
    const lightFiles = [...filesUnder("src/ui"), ...filesUnder("src/i18n"), ...routeLeaves];

    // Smallest member: the empty app, 13.
    expect(lightFiles.length).toBeGreaterThanOrEqual(10);
    for (const file of lightFiles) {
      expect(classify([file]), file).toMatchObject({
        full_gate: false,
        run_web_build: true,
        run_e2e: true,
        deploy_web: true,
        deploy_mobile: true,
      });
    }
  });

  it("treats every current correctness-sensitive source module as high risk", () => {
    const areas = ["domain", "data", "db", "sync", "auth", "services"];
    // A member without an area still has the rule: a path nothing in the tree holds.
    const highRiskFiles = [...areas.flatMap((area) => filesUnder(`src/${area}`)), ...areas.map((area) => `src/${area}/new.ts`)];

    // Smallest member: the empty app, 8 plus the 6 above.
    expect(highRiskFiles.length).toBeGreaterThanOrEqual(10);
    for (const file of highRiskFiles) {
      expect(classify([file]).full_gate, file).toBe(true);
    }
  });

  it("treats every route layout as high risk regardless of nesting depth", () => {
    const layouts = filesUnder("src/app").filter((file) => file.endsWith("/_layout.tsx"));

    // Smallest member: the empty app, 2 (the root and the tabs).
    expect(layouts.length).toBeGreaterThanOrEqual(2);
    for (const file of [...layouts, "src/app/(tabs)/a/b/_layout.tsx"]) {
      expect(classify([file]).full_gate, file).toBe(true);
    }
  });

  it.each([
    ["no diff could be taken", null, true],
    ["a screen moved", ["src/app/privacy.tsx"], true],
    ["a picture moved", ["public/og-cover.jpg"], true],
    ["the dependency tree moved", ["package-lock.json"], true],
    ["only the database moved", ["supabase/migrations/0002_lists.sql"], false],
  ])("publishes the web when %s", (_, files, publishes) => {
    expect(classify(files).deploy_web).toBe(publishes);
  });

  it.each([
    ["a screen moved", ["src/app/privacy.tsx"], true],
    ["a picture the app bundles moved", ["assets/icon.png"], true],
    ["the dependency tree moved", ["package-lock.json"], true],
    ["only the web's own files moved", ["public/og-cover.jpg", "scripts/check-web-budget.mjs"], false],
  ])("publishes to Expo Go when %s", (_, files, publishes) => {
    expect(classify(files).deploy_mobile).toBe(publishes);
  });

  // The whole suite, on every push that can change what it renders or how it
  // is tested, on either tier.
  it.each([
    ["a screen moved", ["src/app/privacy.tsx"], true],
    ["the server it drives moved", ["scripts/serve-web-export.mjs"], true],
    ["only the database moved", ["supabase/migrations/0002_lists.sql"], false],
  ])("runs the browser suite when %s", (_, files, runs) => {
    expect(classify(files).run_e2e).toBe(runs);
  });

  it("escalates a mixed push by its riskiest path", () => {
    expect(classify(["docs/UI.md", "src/i18n/tr.ts", "src/data/lists.ts"])).toMatchObject({
      full_gate: true,
      deploy_web: true,
      deploy_mobile: true,
      reason: "high risk: src/data/lists.ts",
    });
  });

  it("verifies tests and non-delivery tooling without publishing unchanged application bytes", () => {
    // A changed browser test runs the browser suite, on the light tier: the
    // push that changed a test is the one that runs it.
    for (const [file, e2e] of [
      ["tests/ui/selection.test.ts", false],
      ["tests/repo/lint-ratchet.test.ts", false],
      ["e2e/core-flow.spec.ts", true],
      ["e2e/native/01-launch.yaml", false],
    ] as const) {
      expect(classify([file]), file).toMatchObject({
        full_gate: false,
        run_e2e: e2e,
        deploy_web: false,
        deploy_mobile: false,
      });
    }
    expect(classify(["scripts/check-web-budget.mjs"])).toMatchObject({
      full_gate: true,
      run_web_build: true,
      deploy_web: false,
    });
    // Web ships only when one shipped file is also a web input, not when one
    // file is shipped and another is an input.
    expect(classify(["scripts/check-web-budget.mjs", "eas.json"]).deploy_web).toBe(false);
    // A Node bump exports once, through the browser suite, and ships nothing.
    expect(classify([".nvmrc"])).toMatchObject({
      full_gate: true,
      run_web_build: false,
      run_e2e: true,
      deploy_web: false,
      deploy_mobile: false,
    });
  });

  /**
   * Every `node scripts/...` one workflow can reach, followed rather than
   * listed: its `run:` lines, the `npm run` targets they name, the hooks
   * `npm ci` runs, and the configs those commands load (`playwright.config.ts`
   * starts the web server, `stryker.config.mjs` loads the runner; neither is a
   * `run:`). A script named in a comment is not run, so only `node scripts/…`
   * and a quoted `./scripts/…` count.
   *
   * One workflow at a time: only `ci.yml` decides what a push must prove before
   * it deploys.
   */
  function scriptsReachableFrom(workflow: string): Set<string> {
    const scripts: Record<string, string> = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).scripts;
    const configFor: Record<string, string[]> = {
      "playwright test": ["playwright.config.ts"],
      "stryker run": ["stryker.config.mjs", "stryker.ci.config.mjs"],
    };
    const reached = new Set<string>();
    const visited = new Set<string>();
    const walk = (text: string) => {
      for (const [, path] of text.matchAll(/(?:node |"\.\/)(scripts\/[\w.-]+\.mjs)/g)) reached.add(path!);
      for (const [command, configs] of Object.entries(configFor)) {
        if (!text.includes(command)) continue;
        for (const config of configs) {
          if (visited.has(config)) continue;
          visited.add(config);
          walk(readFileSync(join(root, config), "utf8"));
        }
      }
      for (const [, name, noHooks] of text.matchAll(/npm (?:run )?([\w:-]+)( --ignore-scripts)?/g)) {
        const targets = name === "ci" ? (noHooks ? [] : ["preinstall", "install", "postinstall", "prepare"]) : [name!];
        for (const target of targets) {
          if (visited.has(target) || scripts[target] == null) continue;
          visited.add(target);
          walk(scripts[target]!);
        }
      }
    };
    walk(readFileSync(join(root, ".github/workflows", workflow), "utf8"));
    return reached;
  }

  it("escalates exactly the scripts the delivery gate can run, and no more", () => {
    const reached = scriptsReachableFrom("ci.yml");

    // A scan that found nothing would make every claim below vacuous.
    expect(reached.size).toBeGreaterThan(3);
    // A new gate step whose script nobody listed would ship unproven.
    for (const script of reached) {
      expect(classify([script]).full_gate, `${script} is run by CI`).toBe(true);
    }
    // And nothing listed that CI does not run, so the list cannot creep back to the directory.
    expect([...CI_EXECUTED_SCRIPTS].sort()).toEqual([...reached].sort());
  });

  // A script only a tag or a schedule runs must not buy coverage, mutation and
  // a sharded browser run on every push that touches it.
  it("leaves a script only an off-delivery workflow runs on the light tier", () => {
    const gate = scriptsReachableFrom("ci.yml");
    for (const [workflow, script] of [
      ["release.yml", "scripts/release-notes.mjs"],
      ["security.yml", "scripts/check-advisories.mjs"],
    ] as const) {
      expect([...scriptsReachableFrom(workflow)], `${workflow} must still run ${script}`).toContain(script);
      expect(gate.has(script), `${script} is reachable from the delivery gate after all`).toBe(false);
      expect(classify([script]).full_gate, script).toBe(false);
    }
  });

  it("keeps a local tool and a workflow this gate does not read on the light tier", () => {
    for (const file of [
      "scripts/local-tool.mjs",
      ".github/workflows/nightly.yml",
      ".github/workflows/security.yml",
      // Tag-triggered, so it cannot change what a push to main proves.
      ".github/workflows/release.yml",
      ".github/dependabot.yml",
    ]) {
      expect(classify([file]), file).toMatchObject({
        full_gate: false,
        run_web_build: false,
        run_e2e: false,
        deploy_web: false,
        deploy_mobile: false,
      });
    }
  });

  it("rebuilds and republishes both surfaces after delivery-control changes", () => {
    for (const file of [".github/workflows/ci.yml", "scripts/classify-changes.mjs", "scripts/check-published.mjs"]) {
      expect(classify([file]), file).toMatchObject({
        full_gate: true,
        run_web_build: true,
        deploy_web: true,
        deploy_mobile: true,
        reason: `delivery control changed: ${file}; full gate and dual republish`,
      });
    }
  });

  it("publishes public files only to web and shipped assets to both targets", () => {
    expect(classify(["public/sw.js"])).toMatchObject({ full_gate: false, deploy_web: true, deploy_mobile: false });
    for (const file of ["assets/icon.png", "assets/fonts/Regular.ttf"]) {
      expect(classify([file]), file).toMatchObject({ full_gate: false, deploy_web: true, deploy_mobile: true });
    }
  });

  it("ships application brand symbols while leaving README-only lockups alone", () => {
    expect(classify(["assets/brand/splash-blank.png"])).toMatchObject({
      full_gate: false,
      run_web_build: true,
      deploy_web: true,
      deploy_mobile: true,
    });
    for (const file of ["assets/brand/horizontal-light.png", "assets/brand/horizontal-dark.png"]) {
      expect(classify([file]), file).toMatchObject({
        full_gate: false,
        run_web_build: false,
        deploy_web: false,
        deploy_mobile: false,
      });
    }
  });

  it("never deploys web without producing the checked artifact in the same run", () => {
    const samples = [
      [],
      ["README.md"],
      ["tests/ui/selection.test.ts"],
      ["src/app/privacy.tsx"],
      ["src/domain/money.ts"],
      ["public/sw.js"],
      ["some/new/thing.ts"],
    ];
    for (const files of samples) {
      const result = classify(files);
      if (result.deploy_web) expect(result.run_web_build, files.join(", ") || "no diff").toBe(true);
    }
  });

  it("classifies both sides of a rename so a shipped removal cannot disappear", () => {
    const { repository, base, git } = repositoryWith("src/ui/removed.ts");
    try {
      mkdirSync(join(repository, "docs"), { recursive: true });
      git("mv", "src/ui/removed.ts", "docs/removed.ts");
      git("commit", "--quiet", "-m", "move");
      const output = run(repository, base, git("rev-parse", "HEAD"));

      expect(output).toContain("run_web_build=true");
      expect(output).toContain("deploy_web=true");
      expect(output).toContain("deploy_mobile=true");
    } finally {
      rmSync(repository, { recursive: true, force: true });
    }
  }, 30_000);

  // A diff that resolved and came back empty is an answer, not a missing one:
  // a commit touching only Git-ignored paths must ship nothing. A deliberate
  // republish is what `workflow_dispatch` is for.
  it("ships nothing for a resolved diff that is empty, and fails open only without one", () => {
    const { repository, base, git } = repositoryWith("src/app.ts");
    try {
      git("commit", "--quiet", "--allow-empty", "-m", "ignored paths only");
      const head = git("rev-parse", "HEAD");

      const empty = run(repository, base, head);
      expect(empty).toContain("full_gate=false");
      expect(empty).toContain("deploy_web=false");
      expect(empty).toContain("deploy_mobile=false");

      for (const unknown of [run(repository, "0".repeat(40), head), run(repository, "not-a-commit", head)]) {
        expect(unknown).toContain("full_gate=true");
        expect(unknown).toContain("deploy_web=true");
        expect(unknown).toContain("deploy_mobile=true");
      }
    } finally {
      rmSync(repository, { recursive: true, force: true });
    }
  }, 30_000);

  // `check-published.mjs green` owns the one query, unfiltered and paged: its
  // note says which run search answered weeks stale, and what that cost.
  it("asks for the newest green run through one paged query", () => {
    for (const name of ["ci.yml", "nightly.yml", "release.yml"]) {
      const text = readFileSync(join(root, ".github/workflows", name), "utf8");
      expect(text, name).not.toContain("/runs?");
      expect(text, name).toContain("node scripts/check-published.mjs green");
    }
  });
});
