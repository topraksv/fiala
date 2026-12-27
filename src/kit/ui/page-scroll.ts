/** What a page's scroll offset means, apart from the views it moves: `Screen` draws it, and this says how far. */

import { header, pull } from "../../ui/theme";

/** How far the large title has collapsed, 0 at rest to 1 gone. Where motion is reduced it is one or the other. */
export function headerProgress(scrollY: number, reduced: boolean): number {
  const progress = Math.min(1, Math.max(0, scrollY / header.collapse));
  return reduced ? Math.floor(progress) : progress;
}

/** The small title's opacity at that progress: it waits until the large one is mostly gone, so the two are never read together. */
export function smallTitle(progress: number): number {
  return Math.max(0, (progress - header.smallFrom) / (1 - header.smallFrom));
}

/**
 * `draw` of the header's progress as an interpolation of the scroll offset, since the native driver takes points
 * and not a function. Straight lines join them, so they are every offset where the drawing turns.
 */
export function headerCurve(draw: (progress: number) => number, reduced: boolean) {
  const inputRange = reduced ? [header.collapse - 1, header.collapse] : [0, header.collapse * header.smallFrom, header.collapse];
  return { inputRange, outputRange: inputRange.map((y) => draw(headerProgress(y, reduced))), extrapolate: "clamp" as const };
}

/** `ready` refreshes if it is let go now; `refresh` is one that was. */
export type PullState = "rest" | "pull" | "ready" | "refresh";

/** `offset` is how many points the page has been pulled past its top. */
export function pullState(offset: number, releasing: boolean): PullState {
  const past = offset >= pull.threshold;
  if (releasing) return past ? "refresh" : "rest";
  if (past) return "ready";
  return offset > 0 ? "pull" : "rest";
}
