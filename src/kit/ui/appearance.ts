/** The chosen look: kept on the device, and told to the root, which draws it. `theme-transition` is how it changes. */

import { APPEARANCE_KEYS, kv } from "../services/kv";
import type { PaletteId, ThemePreference } from "../../ui/theme";

export interface Appearance {
  theme: ThemePreference;
  palette: PaletteId;
}

/** A place in the window, in its own points. */
export interface Origin {
  x: number;
  y: number;
}

const listeners = new Set<(next: Partial<Appearance>) => void>();

export function subscribeAppearance(listener: (next: Partial<Appearance>) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Keeps the choice; what it returns shows it, once. */
export function choose(next: Partial<Appearance>): () => void {
  // A write the keychain refuses still leaves the choice applied for this run.
  if (next.theme) kv.set(APPEARANCE_KEYS.theme, next.theme).catch(() => {});
  if (next.palette) kv.set(APPEARANCE_KEYS.palette, next.palette).catch(() => {});
  let shown = false;
  return () => {
    if (shown) return;
    shown = true;
    for (const listener of listeners) listener(next);
  };
}
