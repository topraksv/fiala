/**
 * What every member's brand mark is made of, the same on both platforms: the
 * shapes of its timeline, the mask inks, and the lazy chunk its drawing is.
 * The moving parts are in `mark-intro`, one file per platform.
 */

import { useEffect, useState } from "react";

import { maskInk } from "../../ui/theme";

/** A path traced under a mask: its width covers the ink it reveals, `length` is its own. */
export type Stroke = { d: string; width: number; length: number };

/** A part's window on the kit's timeline, in its milliseconds; an intro stretches it evenly to its own length. */
export type Span = { at: number; for: number };

/** The name's outlines and their box in font units, y down from the cap line. */
export type Wordmark = { d: string; box: readonly [number, number, number, number]; cap: number };

/** What a mask shows through, and what it hides (`maskInk` in the theme). */
export const REVEAL = maskInk.reveal;
export const CONCEAL = maskInk.conceal;

/** The CSS twin of the kit's ease, `Easing.bezier(0, 0, 0.58, 1)`. */
export const EASE = [0, 0, 0.58, 1] as const;

/** Decoration: hidden from assistive technology on a wrapper, since an SVG drops the props that would hide it. */
export const MARK_HIDDEN = {
  "aria-hidden": true,
  accessible: false,
  accessibilityElementsHidden: true,
  importantForAccessibility: "no-hide-descendants",
  pointerEvents: "none",
} as const;

/** `onDrawn` a frame after the mark at rest is committed. Apart from the clock's effect, whose cleanup would take the frame back. */
export function useFrameAfter(done: boolean, onDrawn: (() => void) | undefined): void {
  useEffect(() => {
    if (!done || !onDrawn) return;
    const frame = requestAnimationFrame(onDrawn);
    return () => cancelAnimationFrame(frame);
  }, [done, onDrawn]);
}

/**
 * The drawing as a lazy chunk, so the first screen does not wait for it.
 * `preload` settles once it can be drawn: the launch screen waits on it, so
 * its first frame after the native splash is the mark and never a blank box.
 */
export function lazyArt<Art>(load: () => Promise<Art>): { preload: () => Promise<Art>; useArt: () => Art | undefined } {
  let art: Art | undefined;
  let pending: Promise<Art> | undefined;
  const preload = () => (pending ??= load().then((module) => (art = module)));
  function useArt(): Art | undefined {
    const [, setArrived] = useState(art !== undefined);
    useEffect(() => {
      if (art) return;
      let live = true;
      void preload().then(() => live && setArrived(true));
      return () => {
        live = false;
      };
    }, []);
    return art;
  }
  return { preload, useArt };
}
