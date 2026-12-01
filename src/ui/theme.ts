/**
 * The only file allowed to hold a literal colour, size or duration. Everything
 * else names one of these; `tests/ui/design-system-contract.test.ts` enforces
 * both the values and the monopoly.
 *
 * It imports React and never React Native, so the contract test runs in Node.
 */

import { createContext, useContext } from "react";
import { type Palette, type ThemePreference, amberDark, amberLight, darkSemanticColors, lightSemanticColors, petrolDark, petrolLight, serviDark, serviLight } from "./kit/theme";

export * from "./kit/theme";

// Adaçayı — Fiala's own: sage-washed linen, the kit's deep teal, olive and a
// warm clay counterweight. The brand kit names one accent, `#3F6B62`; the ramp
// is built on it as the family builds its three.
const sageLight: Palette = {
  background: "#E9EDE8",
  surface: "#FCFDFB",
  surfaceAlt: "#DDE4DF",
  surfaceStrong: "#BAC6BF",
  border: "#7A8780",
  controlBorder: "#5C6962",
  textStrong: "#212A27",
  text: "#2D3633",
  textSecondary: "#56625D",
  textMuted: "#5C6863",
  primary: "#3F6B62",
  primaryStrong: "#30564E",
  primarySoft: "#D9E6E1",
  accentText: "#335A52",
  primaryText: "#212A27",
  onPrimary: "#F3F8F6",
  secondary: "#66705E",
  secondaryStrong: "#596352",
  secondarySoft: "#E4E8DF",
  secondaryText: "#4F5948",
  onSecondary: "#F6F8F3",
  tertiary: "#9A6A55",
  tertiaryStrong: "#7E5543",
  tertiarySoft: "#EEDFD7",
  tertiaryText: "#714B3B",
  onTertiary: "#FBF5F2",
  shadow: "rgba(33, 42, 39, 0.06)",
  shadowStrong: "rgba(33, 42, 39, 0.18)",
  scrim: "rgba(28, 34, 32, 0.50)",
  ...lightSemanticColors,
};

const sageDark: Palette = {
  background: "#0B0D0D",
  surface: "#161A19",
  surfaceAlt: "#212625",
  surfaceStrong: "#3F4745",
  border: "#6C7975",
  controlBorder: "#88948F",
  textStrong: "#EEF3F1",
  text: "#DFE7E4",
  textSecondary: "#B6C4BF",
  textMuted: "#96A6A0",
  primary: "#7FB0A4",
  primaryStrong: "#64978B",
  primarySoft: "#243734",
  accentText: "#B3D5CC",
  primaryText: "#EEF3F1",
  onPrimary: "#1F302C",
  secondary: "#AEB79F",
  secondaryStrong: "#929C83",
  secondarySoft: "#363C30",
  secondaryText: "#D3DAC6",
  onSecondary: "#262A21",
  tertiary: "#C99A84",
  tertiaryStrong: "#AF806B",
  tertiarySoft: "#46342C",
  tertiaryText: "#E6C4B4",
  onTertiary: "#2F221C",
  shadow: "rgba(0, 0, 0, 0.30)",
  shadowStrong: "rgba(0, 0, 0, 0.52)",
  scrim: "rgba(5, 6, 5, 0.70)",
  ...darkSemanticColors,
};

export type PaletteId = "sage" | "clay" | "ocean" | "forest";

export const DEFAULT_PALETTE_ID: PaletteId = "sage";

export const PALETTES: Record<PaletteId, { light: Palette; dark: Palette }> = {
  sage: { light: sageLight, dark: sageDark },
  clay: { light: amberLight, dark: amberDark },
  ocean: { light: petrolLight, dark: petrolDark },
  forest: { light: serviLight, dark: serviDark },
};

/** A stored preference that names no palette falls back rather than blanking the theme. */
export function resolvePaletteId(value: string | null): PaletteId {
  // `hasOwn`, not `in`: "constructor" is `in` every object.
  return value != null && Object.hasOwn(PALETTES, value) ? (value as PaletteId) : DEFAULT_PALETTE_ID;
}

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
  /**
   * A cold start's mark: the same timeline stretched to `draw`, the finished
   * mark held for `rest`, then a fade. At the kit's own 1120 ms and a 120 ms
   * fade it was gone before it was seen (owner, 2026-10-02).
   */
  launch: { draw: 2000, rest: 300, fade: 400 },
  /** The side leaves' ink, the kit's, the same on every palette; the thread and
   *  the middle leaf take the palette's accent, as Helix's and Gital's marks do. */
  sage: "#8B9583",
  /** What a mask shows through, and what it hides: luminance, never opacity, which a native mask may not read. */
  reveal: "#FFFFFF",
  conceal: "#000000",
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
 * A person's colour (`PERSON_COLORS` in `src/db/schema.ts`): the disc of their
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
