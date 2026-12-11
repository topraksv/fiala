// The module graph of `src`, read from import specifiers: what the architecture tests walk.
import { readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

import { sourceFiles } from "./source-corpus";

const ROOT = process.cwd();
const SRC = join(ROOT, "src");

/**
 * Static, side-effect and dynamic specifiers alike: a lazy `import()` or a bare `import "./x"` is still a dependency.
 * `typesToo: false` leaves out `import type`, which the compiler erases.
 */
function importSpecifiers(source: string, typesToo: boolean): string[] {
  return [
    ...source.matchAll(typesToo ? /(?:^|\n)\s*(?:import|export)[\s\S]*?from\s*["']([^"']+)["']/g : /(?:^|\n)\s*(?:import|export)(?!\s+type\b)[\s\S]*?from\s*["']([^"']+)["']/g),
    ...source.matchAll(/(?:^|\n)\s*import\s*["']([^"']+)["']/g),
    ...source.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g),
  ].map((match) => match[1] ?? "");
}

function resolveLocal(fromFile: string, specifier: string): string | null {
  if (!specifier.startsWith(".")) return null;
  const base = resolve(dirname(fromFile), specifier);
  for (const candidate of [`${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx"), base]) {
    try {
      if (statSync(candidate).isFile()) return candidate;
    } catch {
      // Not this extension; keep looking.
    }
  }
  return null;
}

// Anything near zero means the walk, not the codebase, changed.
export const files = sourceFiles("src", { atLeast: 60 }).map((path) => join(ROOT, path));
const graphOf = (typesToo: boolean) =>
  new Map<string, string[]>(files.map((file) => [file, importSpecifiers(readFileSync(file, "utf8"), typesToo).flatMap((specifier) => resolveLocal(file, specifier) ?? [])]));
/** Every import, types included: a layer is crossed by a type as by a value. */
export const graph = graphOf(true);
/** What runs: a cycle only of types decides no load order. */
export const runtime = graphOf(false);
/** A kit file belongs to the layer it mirrors: `src/kit/domain` is domain. */
export const layerOf = (file: string): string => relative(SRC, file).replace(/^kit\//, "").split("/")[0] ?? "";
export const show = (file: string): string => relative(ROOT, file);
