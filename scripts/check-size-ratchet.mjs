// Fails when the code or its tests hold more lines than size-baseline.json records. Lint, coverage and the
// mutation gate only ever push a tree upward; this is the one gate that pushes back, so a fix or a cleanup
// that grows the tree is seen as growth. `--record` adopts the count: lowering needs nothing, raising needs
// `--reason "<the feature, as SPEC names it>"`, kept in the baseline's `raised` list.
// Counts non-blank lines of code git would carry; generated files (migrations, Supabase types, declarations, the
// bundled price engine) and fixtures in other languages are not anybody's writing.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const BASELINE = "size-baseline.json";
const CODE = /\.(?:ts|tsx|js|mjs|cjs)$/;
const GENERATED = /(?:^|\/)(?:migrations|engine)\/|database\.types\.ts$|\.d\.ts$/;
const PARTS = { src: ["src"], tests: ["tests", "e2e"] };

/** Non-blank lines of each part's tracked code. */
export function measure(files, read) {
  const counts = {};
  for (const [part, dirs] of Object.entries(PARTS)) {
    counts[part] = files
      .filter((file) => dirs.some((dir) => file.startsWith(`${dir}/`)) && CODE.test(file) && !GENERATED.test(file))
      .reduce((sum, file) => sum + read(file).split("\n").filter((line) => line.trim()).length, 0);
  }
  return counts;
}

/** What grew past the baseline, and what fell below it. */
export function evaluate(measured, baseline) {
  const problems = [];
  const improvements = [];
  for (const [part, count] of Object.entries(measured)) {
    const was = baseline[part];
    if (was === undefined) problems.push(`${part} has no recorded size.`);
    else if (count > was) problems.push(`${part} grew ${was} -> ${count} (+${count - was}).`);
    else if (count < was) improvements.push(`${part}: ${was} -> ${count}`);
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
  console.log(Object.entries(measured).map(([part, count]) => `${part} ${count} (was ${baseline[part] ?? "unrecorded"})`).join(", "));
  if (process.argv.includes("--record")) {
    const at = process.argv.indexOf("--reason");
    const reason = at === -1 ? undefined : process.argv[at + 1];
    // A first record has nothing to grow from.
    const grows = "src" in baseline && problems.length > 0;
    if (grows && !reason) {
      console.error(`Raising the size needs --reason "<the feature, as SPEC names it>":\n  ${problems.join("\n  ")}`);
      process.exit(1);
    }
    const raised = [...(baseline.raised ?? [])];
    if (grows) raised.push({ on: new Date().toISOString().slice(0, 10), ...measured, reason });
    writeFileSync(BASELINE, `${JSON.stringify({ ...measured, raised }, null, 2)}\n`);
    console.log(`Recorded in ${BASELINE}.`);
    process.exit(0);
  }
  if (improvements.length > 0) console.log(`Smaller: ${improvements.join(", ")}. \`npm run size:record\` keeps it so.`);
  if (problems.length > 0) {
    console.error(
      `\n${problems.join("\n")}\nA fix or a cleanup leaves the tree no larger: delete what the change made redundant.\n` +
        `A feature that needs the lines records them: npm run size:record -- --reason "<the feature, as SPEC names it>".`,
    );
    process.exit(1);
  }
}
