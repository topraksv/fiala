/**
 * The only file allowed to hold a literal colour, size or duration. Everything
 * else names one of these; `tests/ui/design-system-contract.test.ts` enforces
 * both the values and the monopoly.
 *
 * It imports React and never React Native, so the contract test runs in Node.
 */

import { createContext, useContext } from "react";
import { type Palette, type PaletteId, PALETTES, type ThemePreference } from "../kit/ui/theme";

export * from "../kit/ui/theme";

export const DEFAULT_PALETTE_ID: PaletteId = "sage";

/**
 * The mark drawing itself (`src/ui/brand.tsx`), on the brand kit's timeline
 * (its `motion/fiala-motion.json`): the staff is traced,
 * the thread's turns follow `every` apart, then the three leaves open from
 * their stems `every` apart, each swinging in by `turn` degrees. Milliseconds
 * from the first frame.
 */
export const brandMark = {
  staff: { at: 0, for: 900 },
  turns: { at: 180, every: 60, for: 300 },
  leaves: { at: 900, every: 70, for: 220, turn: 8 },
  /**
   * A cold start's name under the mark (owner, 2026-10-02): it starts writing
   * as the staff is half drawn and finishes with the last leaf. Its cap height
   * is the kit's wordmark file's own, not the lockup's 1.6 scaled to the
   * splash mark, which would make the name wider than the screen.
   */
  wordAt: 450,
  wordCap: 44,
  /** A cold start's mark: the same timeline stretched to `draw`; what follows is the kit's `launchMelt`. */
  launch: { draw: 2000 },
  /** The side leaves' ink, the kit's, the same on every palette; the thread and
   *  the middle leaf take the palette's accent, as Helix's and Gital's marks do. */
  sage: "#8B9583",
} as const;

/** A screenshot on a report (SPEC 4.1): enough to tell one from another. `edge` is what is sent, where print must read. */
export const screenshot = { thumb: 84, edge: 1600 } as const;

interface Theme {
  palette: Palette;
  scheme: "light" | "dark";
  paletteId: PaletteId;
  /** What the person chose; `scheme` is what it resolved to. */
  preference: ThemePreference;
}

export const ThemeContext = createContext<Theme>({
  palette: PALETTES[DEFAULT_PALETTE_ID].light,
  scheme: "light",
  paletteId: DEFAULT_PALETTE_ID,
  preference: "system",
});

export function useTheme(): Theme {
  return useContext(ThemeContext);
}

/**
 * A photo on a person's, a product's or a box's page: about a third of a phone's height, whatever
 * its proportions. With none, the ways to bring one in are frames `source`
 * tall, each with its icon on a disc.
 */
export const photoPreview = { height: 220, source: 108, disc: 44, icon: 22 } as const;

/**
 * A person's colour (`PERSON_COLORS` in `src/parts/schema.ts`): the disc of their
 * mark, with the scheme's surface as its initial's ink. Deep in light, bright
 * in dark, each 4.5:1 from every family's surface, so the initial reads.
 */
export const personColors = {
  light: { red: "#B42318", orange: "#B54708", yellow: "#8A6100", green: "#067647", teal: "#0E7490", blue: "#1D4ED8", purple: "#6D28D9", pink: "#BE185D" },
  dark: { red: "#F97066", orange: "#FD853A", yellow: "#FAC515", green: "#47CD89", teal: "#22CCEE", blue: "#84ADFF", purple: "#B692F6", pink: "#F670C7" },
} as const;

/** The first-open tour's drawings (Gital's): the frame, the text's height, a skeleton line, a row's block, a mark, the step dots. */
export const tour = { art: 122, text: 66, line: 5, block: 20, mark: 30, dot: { width: 6, active: 18 } } as const;

/** A person's mark: a disc with their photo or their initial on their colour. */
export const personMark = { size: 32, large: 72 } as const;
