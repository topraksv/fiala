import { describe, expect, it } from "vitest";

import { files, graph, layerOf, runtime, show } from "../module-graph";

/** Each import that leaves `from` for a layer `allowed` refuses, as `a → b`. */
const crossings = (from: (layer: string) => boolean, allowed: (layer: string) => boolean) =>
  files
    .filter((file) => from(layerOf(file)))
    .flatMap((file) => (graph.get(file) ?? []).filter((target) => !allowed(layerOf(target))).map((target) => `${show(file)} → ${show(target)}`));

describe("module graph", () => {
  it("has no import cycles", () => {
    const state = new Map<string, 1 | 2>();
    const stack: string[] = [];
    const cycles: string[] = [];
    const visit = (node: string): void => {
      state.set(node, 1);
      stack.push(node);
      for (const next of runtime.get(node) ?? []) {
        if (!runtime.has(next)) continue;
        if (state.get(next) === 1) cycles.push([...stack.slice(stack.indexOf(next)), next].map(show).join(" → "));
        else if (!state.has(next)) visit(next);
      }
      stack.pop();
      state.set(node, 2);
    };
    for (const file of files) if (!state.has(file)) visit(file);
    expect(cycles).toEqual([]);
  });

  it("keeps the domain layer pure: testable by a plain call, with no database, renderer or network", () => {
    expect(crossings((layer) => layer === "domain", (layer) => layer === "domain" || layer === "i18n")).toEqual([]);
  });

  it("keeps routes as leaves: a shared thing in a route file cannot move without breaking a URL", () => {
    expect(crossings((layer) => layer !== "app", (layer) => layer !== "app")).toEqual([]);
  });
});
