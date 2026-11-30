// Fails when the code or its tests hold more than size-baseline.json records. Lint, coverage and the mutation
// gate only ever push a tree upward; this is the one gate that pushes back, so a fix or a cleanup that grows
// the tree is seen as growth. Size is non-whitespace characters, not lines: no formatter fixes a member's
// layout, so lines fall by joining them (a 2026-12-01 fix passed by merging two comment lines) while
// characters fall only by deleting. Lines are printed beside them for reading.
// A smaller tree lowers the baseline on the spot, outside CI, so the next change cannot spend what a cleanup
// saved; raising needs `npm run size:record -- --reason "<the feature, as SPEC names it>"`, kept in `raised`.
// Counts what git would carry; generated files (migrations, Supabase types, declarations, the bundled price
// engine) and fixtures in other languages are not anybody's writing.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const BASELINE = "size-baseline.json";
const CODE = /\.(?:ts|tsx|js|mjs|cjs)$/;
const GENERATED = /(?:^|\/)(?:migrations|engine)\/|database\.types\.ts$|\.d\.ts$/;
const PARTS = { src: ["src"], tests: ["tests", "e2e"] };

/** Non-whitespace characters and non-blank lines of each part's code. */
export function measure(files, read) {
  const sizes = {};
  for (const [part, dirs] of Object.entries(PARTS)) {
    const texts = files.filter((file) => dirs.some((dir) => file.startsWith(`${dir}/`)) && CODE.test(file) && !GENERATED.test(file)).map(read);
    sizes[part] = texts.reduce((sum, text) => sum + text.replace(/\s/g, "").length, 0);
    sizes[`${part}Lines`] = texts.reduce((sum, text) => sum + text.split("\n").filter((line) => line.trim()).length, 0);
  }
  return sizes;
}

/** What grew past the baseline, and what fell below it, in characters. */
export function evaluate(measured, baseline) {
  const problems = [];
  const improvements = [];
  for (const part of Object.keys(PARTS)) {
    const [now, was] = [measured[part], baseline[part]];
    if (was === undefined) problems.push(`${part} has no recorded size.`);
    else if (now > was) problems.push(`${part} grew ${was} -> ${now} characters (+${now - was}).`);
    else if (now < was) improvements.push(`${part}: ${was} -> ${now}`);
  }
  return { problems, improvements };
}

if (import.meta.main) {
  // Untracked files count too: a record taken before the commit must see what the commit will carry.
  const files = execFileSync("git", ["ls-files", "-coz", "--exclude-standard", ...Object.values(PARTS).flat()], { encoding: "utf8" })
    .split("\0")
    .filter((file) => file && existsSync(file));
  const measured = measure(files, (file) => readFileSync(file, "utf8"));
  let baseline = {};
  try {
    baseline = JSON.parse(readFileSync(BASELINE, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const { problems, improvements } = evaluate(measured, baseline);
  console.log(Object.keys(PARTS).map((part) => `${part} ${measured[part]} characters in ${measured[`${part}Lines`]} lines (was ${baseline[part] ?? "unrecorded"})`).join(", "));
  const write = (entry) => writeFileSync(BASELINE, `${JSON.stringify({ ...measured, raised: baseline.raised ?? [], ...entry }, null, 2)}\n`);
  if (process.argv.includes("--record")) {
    const at = process.argv.indexOf("--reason");
    const reason = at === -1 ? undefined : process.argv[at + 1];
    // A first record, or one in a new unit, has nothing to grow from.
    const grows = typeof baseline.src === "number" && "srcLines" in baseline && problems.length > 0;
    if (grows && !reason) {
      console.error(`Raising the size needs --reason "<the feature, as SPEC names it>":\n  ${problems.join("\n  ")}`);
      process.exit(1);
    }
    write(grows ? { raised: [...(baseline.raised ?? []), { on: new Date().toISOString().slice(0, 10), ...measured, reason }] } : {});
    console.log(`Recorded in ${BASELINE}.`);
    process.exit(0);
  }
  if (problems.length > 0) {
    console.error(
      `\n${problems.join("\n")}\nA fix or a cleanup leaves the tree no larger: delete what the change made redundant.\n` +
        `A feature that needs the room records it: npm run size:record -- --reason "<the feature, as SPEC names it>".`,
    );
    process.exit(1);
  }
  if (improvements.length > 0 && !process.env.CI) {
    write({});
    console.log(`Smaller, so ${BASELINE} is lowered: ${improvements.join(", ")}. Commit it with the change.`);
  }
}
