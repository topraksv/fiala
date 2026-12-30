/**
 * The family's design tokens and palettes, the same in every app; an app's own additions are in `src/ui/theme.ts`,
 * which re-exports these. It imports nothing: `tokens.mjs` loads it in Node as it stands and writes `tokens.css`
 * from it, so what is not an Expo app draws from the same definition.
 */

export interface Palette {
  background: string;
  surface: string;
  surfaceAlt: string;
  surfaceStrong: string;
  border: string;
  controlBorder: string;

  textStrong: string;
  text: string;
  textSecondary: string;
  textMuted: string;

  primary: string;
  primarySoft: string;
  accentText: string;
  primaryText: string;
  onPrimary: string;

  secondary: string;
  secondarySoft: string;
  secondaryText: string;
  onSecondary: string;
  tertiary: string;
  tertiarySoft: string;
  tertiaryText: string;

  shadow: string;
  shadowStrong: string;
  scrim: string;

  destructive: string;
  onDestructive: string;
  error: string;
  errorText: string;
  success: string;
  successText: string;
  warning: string;
  warningText: string;
  focus: string;
}

type Accent = Pick<Palette,
  | "primary" | "primarySoft" | "accentText" | "onPrimary" | "focus"
  | "secondary" | "secondarySoft" | "secondaryText" | "onSecondary"
  | "tertiary" | "tertiarySoft" | "tertiaryText"
>;
type Body = Omit<Palette, keyof Accent>;

/**
 * Every palette is drawn on one neutral body; a palette changes only its accent group and its ground's folds.
 * A fill, a hairline and a control's edge are an ink at an alpha, so each tints whatever it lies on (the pane,
 * the flat card, the ground). They are written `#RRGGBBAA`, the one translucent form `interaction.ts` reads as
 * a base, and an alpha is never appended to one. Status keeps its meaning in every palette: done is green, an
 * error red.
 */
const lightBody: Body = {
  background: "#EEF0EE",
  // A card reads as one from 1.14:1 off its page, and this is 1.144. The design base's `#FDFCFA` stood at 1.12, and
  // no even grey short of pure white reaches it.
  surface: "#FFFFFD",
  // The smallest alphas that step 1.14:1 from the card and then from each other; the design base's .06 and .12
  // stepped 1.11 and 1.13.
  surfaceAlt: "#182C4212",
  surfaceStrong: "#182C4224",
  border: "#1422321C",
  // The design base's .45 ring read 2.55:1 on the light pane. This is the smallest alpha that reads 3:1 on the
  // page, the card, a fill and every palette's pane: 3.003 at worst, on sage's.
  controlBorder: "#1422328E",
  textStrong: "#1B1F24",
  text: "#1B1F24",
  // Text also lies on a tinted fill, on the pane or straight on the ground. Each ink here and in dark is the nearest
  // to the design base's that still reads 4.5:1 on every such pair the kit draws, over every palette's folds.
  textSecondary: "#3D4550",
  textMuted: "#3D4550",
  primaryText: "#1B1F24",
  shadow: "rgba(28, 37, 42, 0.06)",
  shadowStrong: "rgba(28, 37, 42, 0.18)",
  scrim: "rgba(0, 0, 0, 0.4)",
  destructive: "#9E2820",
  onDestructive: "#FBF4F1",
  error: "#9E2820",
  errorText: "#84211B",
  success: "#166134",
  successText: "#12512C",
  warning: "#8A4A00",
  warningText: "#6D3A00",
};

const darkBody: Body = {
  background: "#0F1419",
  surface: "#1B2127",
  surfaceAlt: "#FFFFFF13",
  surfaceStrong: "#FFFFFF26",
  border: "#FFFFFF1A",
  // By the same search as in light: the design base's .4 read 2.98:1 on sage's pane, and this reads 3.006.
  controlBorder: "#FFFFFF70",
  textStrong: "#F2F4F6",
  text: "#F2F4F6",
  textSecondary: "#C2C9D1",
  textMuted: "#C2C9D1",
  primaryText: "#F2F4F6",
  shadow: "rgba(0, 0, 0, 0.30)",
  shadowStrong: "rgba(0, 0, 0, 0.52)",
  scrim: "rgba(0, 0, 0, 0.55)",
  destructive: "#FF8A80",
  onDestructive: "#3A2726",
  error: "#FF8A80",
  // Paler than the error fill, whose red reads 4.25:1 as text on sage's pane.
  errorText: "#F0ADA7",
  success: "#6FD08C",
  successText: "#8ED9A5",
  warning: "#FFB340",
  warningText: "#FFB340",
};

/** A palette's accent group. The focus ring is the accent itself. */
function accent(group: Omit<Accent, "focus">): Accent {
  return { ...group, focus: group.primary };
}

// Clay: terracotta, olive and aged brass.
const clayLight = accent({
  primary: "#A55335",
  primarySoft: "#EED8CC",
  accentText: "#753726",
  onPrimary: "#FBF4EF",
  secondary: "#6C7047",
  secondarySoft: "#E2E1C9",
  secondaryText: "#555937",
  onSecondary: "#FAF8F0",
  tertiary: "#91672F",
  tertiarySoft: "#EDDFC5",
  tertiaryText: "#775624",
});

const clayDark = accent({
  primary: "#D88967",
  primarySoft: "#3C2A22",
  accentText: "#EAAC93",
  onPrimary: "#2C1D17",
  secondary: "#A3A774",
  secondarySoft: "#3A3B2B",
  secondaryText: "#CED1A5",
  onSecondary: "#25261B",
  tertiary: "#CAA05F",
  tertiarySoft: "#443824",
  tertiaryText: "#E3C187",
});

// Ocean: petrol blue and a small coral counterweight.
const oceanLight = accent({
  primary: "#315F78",
  primarySoft: "#DCE8EE",
  accentText: "#284F65",
  onPrimary: "#F7FAFB",
  secondary: "#5B7973",
  secondarySoft: "#DFE9E6",
  secondaryText: "#44645D",
  onSecondary: "#F6FAF8",
  tertiary: "#A8604C",
  tertiarySoft: "#F0E0DA",
  tertiaryText: "#7E4434",
});

const oceanDark = accent({
  primary: "#7FAAC2",
  primarySoft: "#263842",
  accentText: "#AFCCE0",
  onPrimary: "#1B2A32",
  secondary: "#91B1A9",
  secondarySoft: "#2D3D39",
  secondaryText: "#C2D7D1",
  onSecondary: "#202C29",
  tertiary: "#D08C79",
  tertiarySoft: "#44312D",
  tertiaryText: "#EDB9AA",
});

// Sage: a grey green, with brass and a dusty rose. Its `accentText` is the accent's ink as the design base derives
// one: `color-mix(in oklab, primary 78%, #000)` in light, `color-mix(in oklab, primary 70%, #fff)` in dark.
const sageLight = accent({
  primary: "#4B6A45",
  primarySoft: "#DFE7E1",
  accentText: "#334A2F",
  onPrimary: "#F4F7F1",
  secondary: "#987F4D",
  secondarySoft: "#ECE5D5",
  secondaryText: "#66532F",
  onSecondary: "#1A1A12",
  tertiary: "#885966",
  tertiarySoft: "#EADDE0",
  tertiaryText: "#69414C",
});

const sageDark = accent({
  primary: "#A9C29D",
  primarySoft: "#2B3830",
  accentText: "#C2D4BA",
  onPrimary: "#141B12",
  secondary: "#B1AA76",
  secondarySoft: "#403D2C",
  secondaryText: "#D9D4A6",
  onSecondary: "#29271B",
  tertiary: "#BE8E95",
  tertiarySoft: "#443335",
  tertiaryText: "#DFC0C4",
});

/** The living ground's four fold colours, in the order its shader takes them. */
type Folds = readonly [string, string, string, string];

/** A colour family: its roles in each scheme, and the folds its ground is drawn from, which the shader mixes over its own base. */
export interface PaletteFamily {
  light: Palette;
  dark: Palette;
  ground: { light: Folds; dark: Folds };
}

export type PaletteId = "clay" | "ocean" | "sage";

export const PALETTES: Record<PaletteId, PaletteFamily> = {
  clay: {
    light: { ...lightBody, ...clayLight },
    dark: { ...darkBody, ...clayDark },
    ground: { light: ["#E2AA8C", "#D6C4AA", "#C4A69A", "#F0CEA0"], dark: ["#462217", "#302820", "#38221C", "#402F1A"] },
  },
  ocean: {
    light: { ...lightBody, ...oceanLight },
    dark: { ...darkBody, ...oceanDark },
    ground: { light: ["#96B6CA", "#C4D2DA", "#B0C4D0", "#E8C8B4"], dark: ["#183040", "#1C2830", "#22323C", "#482E28"] },
  },
  sage: {
    light: { ...lightBody, ...sageLight },
    dark: { ...darkBody, ...sageDark },
    ground: { light: ["#7EACBE", "#9EBA94", "#B0CED6", "#F0C496"], dark: ["#173948", "#293925", "#183849", "#482B1C"] },
  },
};

/**
 * The ground under every pane, as its shader draws it: a gradient from `base[0]` at the bottom up to `base[1]`, with
 * a palette's folds mixed in up to `fold`. `calm` thins them: at 1 a fold keeps `calmed` of its strength.
 * `live` is the ground in motion and `still` the one frame drawn where it does not move.
 */
export const ground = {
  base: { light: ["#E2E9F0", "#F7F4EF"], dark: ["#090E14", "#14181D"] },
  fold: { light: 0.62, dark: 0.7 },
  calm: { light: { live: 0, still: 0.3 }, dark: { live: 0.35, still: 0.7 } },
  calmed: 0.42,
} as const;

/** How much of a fold's strength is left at `calm`: the shader's `mix(1, calmed, calm)`. */
export function groundStrength(calm: number): number {
  return 1 + (ground.calmed - 1) * calm;
}

/**
 * A palette the family no longer draws, and the one a stored choice of it reads as. The store keeps the old
 * id: a cached older build on the same device still finds a palette it knows.
 */
const RETIRED: Record<string, PaletteId> = { forest: "sage" };

/** A stored preference that names no palette falls back to the app's own default rather than blanking the theme. */
export function resolvePaletteId(value: string | null, fallback: PaletteId): PaletteId {
  // `hasOwn`, not `in`: "constructor" is `in` every object.
  const id = value != null && Object.hasOwn(RETIRED, value) ? RETIRED[value] : value;
  return id != null && Object.hasOwn(PALETTES, id) ? (id as PaletteId) : fallback;
}

export function isThemePreference(value: string | null): value is ThemePreference {
  return value === "system" || value === "light" || value === "dark";
}

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

/**
 * Optical offsets under the grid: a caption tucked under its title, a hairline
 * rule. The 4-point grid spaces blocks; these place a line against its partner.
 */
export const offset = { hair: 1, tight: 2, tuck: 3 } as const;

/** How wide a screen's column may grow, named by what the screen holds. */
export const contentWidth = {
  focus: 560,
  form: 860,
  workspace: 1180,
  wide: 1560,
} as const;

export type ContentWidth = keyof typeof contentWidth;

export const radius = { sm: 8, md: 10, lg: 14, xl: 18, full: 999 } as const;

export function circle(size: number): number {
  return size / 2;
}

/** A tile: a rounded square whose corner grows with it (`docs/UI.md` section 2). */
export function tileRadius(size: number): number {
  return size / 3;
}

/**
 * `minimumTarget` is the 44-point floor every pressable box keeps, because the
 * web ignores `hitSlop`; `compact` is the chip painted inside it; `check` is
 * the ring a chosen row shows, Gital's `itemRow.check`.
 */
export const controlSize = { check: 26, compact: 36, minimumTarget: 44, regular: 48 } as const;

export const iconSize = { compact: 15, control: 17, tile: 22, headerBack: 24 } as const;

/** lucide's stroke, heavier than its default so a small mark holds its weight beside text. */
export const iconStroke = { regular: 2.2, mark: 2.5, quiet: 1.8 } as const;

export const density = {
  list: { sectionGap: spacing.lg, cardPadding: spacing.md, rowGap: spacing.sm },
} as const;

/** The ease of a thing that moves while nobody waits on it: a row under a pointer, a field's floating label. */
const SOFT_EASE = "cubic-bezier(0.4, 0, 0.2, 1)";

export const motion = {
  /** A pointer arriving on a control: slower than a press, so a passing pointer does not flicker. */
  hover: 170,
  /** Light to dark: the one moment the whole window changes, so it is the longest. */
  theme: 600,
  /** The same change drawn as a circle opening from the control that asked: it crosses the whole window, so it outlasts the dissolve. */
  themeCircle: 650,
  /** A phone's circle: it covers the page, which changes under it, and lifts off the changed page. Together about the browser's one. */
  themeCover: 340,
  themeLift: 260,
  /** Before the tabs behind take the new look: past the whole change, so none of their drawing falls into it. */
  themeRest: 1200,
  /** Held past a CSS fade before its layer unmounts, so the unmount cannot cut the last frame. */
  fadeTail: 50,
  /** A dragged-away bar leaving: quick, because the finger already said where it goes. */
  feedback: 120,
  /** A row making room or closing a gap. */
  standard: 220,
  /** The tour's row of slides moving by one: a whole panel's width, so longer than a row. */
  tour: 420,
  /** A switch's thumb crossing its track: at about 100 ms the change still reads as the finger's own. */
  toggle: 100,
  /** The selection travelling between tabs: it stretches on its way, so it takes the expressive end of M3's default spring (152 to 174). */
  tabIndicator: 174,
  /** A sheet enters in M3's time for a thing arriving and leaves faster: nothing waits on an exit. */
  sheet: { enter: 250, exit: 200 },
  /** How long the undo bar waits to be used before it leaves on its own. */
  undoHold: 6000,
  /** The same bar with nothing to take back. */
  noticeHold: 3600,
  /** A delete that cannot be taken back fills under a held finger: long enough that a brush never deletes. Let go early and it drains in `standard`. */
  holdToDelete: 1200,
  /** A figure counting to its value. */
  figure: 900,
  /** A changed figure rolls digit by digit on `spring.digit`, each column starting this long after the one to its right. */
  digitStagger: 40,
  /** A pulse fading off a row that changed. */
  settle: 420,
  /** The ease-out every web CSS transition uses. */
  webEase: "cubic-bezier(0.22, 1, 0.36, 1)",
  spring: {
    /** Reaches 95% in about 220 ms: under M3's slow, full-screen spring and faster than every Apple preset. */
    entrance: { damping: 18, stiffness: 170, mass: 1 },
    /** Stiffer than an arrival: a held control answers the finger at once, 95% in about 110 ms as M3's fast spring does. */
    press: { damping: 20, stiffness: 420, mass: 1 },
    /** A rolling digit overshoots its place by about 5% before it rests. */
    digit: { damping: 15, stiffness: 120, mass: 1 },
    /** The empty state's picture coming back upright once the finger or the phone stops leaning it: loose, so it sways past and returns. */
    lean: { damping: 10, stiffness: 90, mass: 1 },
  },
  /** How long CSS runs each spring's sampled curve: a spring has no duration, so each is cut where it has come to rest. */
  springWindow: { entrance: 730, press: 600, digit: 700, lean: 1000 },
  /**
   * How small a held control gets, `docs/UI.md` section 6. A round one up to `roundUpTo` across takes `round`:
   * 0.97 moves a 44-point edge 0.66 points, too little to see.
   */
  press: { scale: 0.97, round: 0.92, roundUpTo: 58 },
  /**
   * How far a thing travels as it arrives. A block rising into empty space
   * lifts a little; the undo bar comes up off the edge near where it lands; a
   * phone-width sheet is pulled up off the screen's edge and needs the longer
   * travel to read as one.
   */
  travel: { rise: 10, bar: 24, sheet: 40 },
  /** A row flying to another tab shrinks to `shrink` on the way; the tab's icon lands at `bounce` and springs home. */
  landing: { shrink: 0.2, bounce: 1.3 },
  /** A wait shows nothing before this, so a quick one never flashes (`docs/UI.md` section 20). */
  reveal: 350,
  /** An account operation's medallion breathing in and out. */
  operation: { breath: 1100 },
  /**
   * The skeleton. Where motion is allowed a band of light `sheen.width` wide, leaning
   * `sheen.angle`, crosses it once every `sheen.duration`: the person is only waiting, and a pass this
   * slow reads as waiting, never as progress. Its middle is the pane's own tint at `sheen.shine`.
   */
  skeleton: { lines: ["60%", "40%"] as const, sheen: { width: "36%", angle: "18deg", duration: 1600, shine: { light: 0.75, dark: 0.1 } } },
  /**
   * The light a touch leaves on a card: a disc `size` across, the pane's own tint at `shine` in its middle and
   * clear by `reach` of its radius, opening from `from` to `to` of itself as it fades from `opacity`. The finger
   * has already gone, so nothing waits on its half second. Where motion is reduced the disc only fades, from
   * `still.opacity` over `still.duration`.
   */
  touchLight: { size: 120, shine: { light: 0.95, dark: 0.62 }, reach: 0.68, from: 0.15, to: 1.7, opacity: 0.75, duration: 560, still: { opacity: 0.5, duration: 400 } },
  /**
   * A row under a pointer rises `rise`, its figure slides `value` aside and a chevron arrives from `chevron` away,
   * over a wash of the accent at `tint`. A resting pointer is reading, not waiting, so the travel takes
   * `duration` on a soft ease; the wash and the shadow come in `fade`, ahead of it.
   */
  hoverLift: { rise: 2, duration: 500, ease: SOFT_EASE, value: 22, chevron: 16, tint: 0.09, fade: 300 },
  /** The show-password eye shuts to `squash` of its height and opens again, each way in `half`: the person tapped to read the password and is not kept from it. */
  blink: { half: 170, squash: 0.08 },
  /** A refused field moves through these offsets over `settle`, each smaller than the last, and is still before its error line is read. */
  shake: [12, -10, 7, -4, 2, 0] as const,
} as const;

/**
 * One alpha of the palette's own ink over whatever a control sits on, so a
 * hover is the same size in every theme. It and `composite` live here rather
 * than in `interaction.ts` because the contract test measures what they paint
 * and cannot import React Native.
 */
export const INTERACTION_ALPHA = { hover: 0.04, pressed: 0.11 } as const;

/** `alpha` of `tint` over an opaque `base`, both `#RRGGBB`. */
export function composite(base: string, tint: string, alpha: number): string {
  const channel = (hex: string, at: number) => parseInt(hex.slice(at, at + 2), 16);
  return `#${[1, 3, 5]
    .map((at) => Math.round(channel(base, at) * (1 - alpha) + channel(tint, at) * alpha))
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("")}`;
}

/** WCAG 1.4.4's 200%, applied only where a box cannot grow with its text. */
export const maxFontScale = { measuredBox: 2 } as const;

/**
 * `selected` is a chosen tile's ring: constant weight, so choosing never
 * re-wraps the row. `outline` edges the appearance card's miniatures.
 */
export const borderWidth = { outline: 1, control: 1.5, selected: 2 } as const;

/** A tick and a choice are both the accent, the app's identity: one fill for every check mark. */
export const checkMark = { fill: "primary", ink: "onPrimary" } as const satisfies Record<string, keyof Palette>;

/** What catches light on a pane by day and by night: a sheen, the light a touch leaves, a knob's own fill. */
export const shine = "#FFFFFF";

/**
 * A card is a pane of glass over the living ground: `tint` at `alpha` is its fill, `rim` the light its edge
 * catches. By night the fill is a dark neutral: a white film would raise the ground's bright lines behind the text
 * (secondary read 3.84:1 over Adaçayı's folds, measured). `frost` is the browser's backdrop filter, which only the light pane needs. `solid` is the same card
 * where nothing may show through (reduced transparency, or a browser with no backdrop filter): the palette's
 * `surface`. `bar` is that stand-in for a floating bar, and the fill of the thumb that travels in one. `thick` is
 * the denser pane of what opens over the page (a sheet, a menu, an alert, the undo bar), and `overlayFrost` the
 * backdrop filter under it: the page behind has to stop being read.
 */
export const glass = {
  light: {
    tint: "#FFFFFF",
    alpha: 0.32,
    rim: "inset 0 0 0 0.5px rgba(255, 255, 255, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.95), 0 0 0 0.5px rgba(20, 34, 50, 0.12), 0 12px 30px -20px rgba(28, 48, 70, 0.4)",
    frost: "blur(6px) saturate(1.7) brightness(1.04)",
    solid: lightBody.surface,
    bar: "#F4F5F4",
    barTint: { tint: "#FFFFFF", alpha: 0.3 },
    thick: { tint: "#F6F8F9", alpha: 0.74 },
    overlayFrost: "blur(26px) saturate(1.6) brightness(0.99)",
  },
  dark: {
    tint: "#262E37",
    alpha: 0.55,
    rim: "inset 0 0 0 0.5px rgba(255, 255, 255, 0.1), inset 0 1px 0 rgba(255, 255, 255, 0.1)",
    frost: "none",
    solid: darkBody.surface,
    bar: darkBody.surface,
    barTint: { tint: "#1E262E", alpha: 0.38 },
    thick: { tint: "#181E25", alpha: 0.72 },
    overlayFrost: "blur(26px) saturate(1.6) brightness(1.06)",
  },
} as const;

/** Alpha channels appended to an opaque palette hex, so a softened edge or tint is written once. */
export const alpha = { edge: "70", controlEdge: "90", selectedTint: "14", doneEdge: "66", noticeTint: "16", disabledEdge: "73" } as const;

/**
 * The screen's one action while it cannot be pressed: the stronger fill under a hairline of the accent at 45%, so
 * it still reads as that action. The design base draws it
 * `.button.main:disabled{background-color:var(--fill-2);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 45%,transparent);color:var(--soft)}`.
 */
export const disabledPrimary = {
  fill: "surfaceStrong",
  label: "textSecondary",
  edge: "primary",
  edgeAlpha: alpha.disabledEdge,
  edgeWidth: borderWidth.outline,
} as const satisfies { fill: keyof Palette; label: keyof Palette; edge: keyof Palette; edgeAlpha: string; edgeWidth: number };

/** `still` is a held control where motion is reduced: it dims instead of shrinking. */
export const stateOpacity = { pressed: 0.85, still: 0.8 } as const;

/** Weights of the platform's own font. No token names a family, so no font file has to ship. */
export const weight = { regular: "400", medium: "500", semibold: "600", bold: "700" } as const;

/** Every text size is one of these (`docs/UI.md` section 2). */
export const typeLadder = [11, 12, 13, 15, 17, 20, 24, 34] as const;

const TABULAR = ["tabular-nums"] as "tabular-nums"[];

// A role is a size, a weight and a line box. Running text leads at 1.35 and a title tightens as it grows (1.2 at
// 20, 1.12 at 34). No role sits under 1.1, where ç, ğ and İ would be clipped.
export const type = {
  /** The greeting size: the sign-in's welcome on a wide window. */
  display: { fontSize: 34, fontWeight: weight.bold, lineHeight: 38, letterSpacing: 0.34 },
  title: { fontSize: 34, fontWeight: weight.bold, lineHeight: 38, letterSpacing: 0.34 },
  heading: { fontSize: 17, fontWeight: weight.semibold, lineHeight: 23 },
  /** A field's name above it. */
  label: { fontSize: 13, fontWeight: weight.semibold, lineHeight: 18 },
  sectionTitle: { fontSize: 20, fontWeight: weight.bold, lineHeight: 24 },
  field: { fontSize: 17, fontWeight: weight.regular, lineHeight: 23 },
  body: { fontSize: 17, fontWeight: weight.regular, lineHeight: 23 },
  button: { fontSize: 15, fontWeight: weight.semibold, lineHeight: 20 },
  buttonCompact: { fontSize: 13, fontWeight: weight.semibold, lineHeight: 18 },
  small: { fontSize: 12, fontWeight: weight.regular, lineHeight: 16 },
  caption: { fontSize: 11, fontWeight: weight.regular, lineHeight: 15 },
  /** The calculator: a key's glyph, sized to the pad rather than to prose, and the display's figure. */
  keypad: { fontSize: 24, fontWeight: weight.medium, lineHeight: 32, fontVariant: TABULAR },
  /** A sum that heads a card without being the screen's one figure. */
  figure: { fontSize: 24, fontWeight: weight.semibold, lineHeight: 32, fontVariant: TABULAR },
  amount: { fontSize: 34, fontWeight: weight.semibold, lineHeight: 38, fontVariant: TABULAR },
} as const;

/** Prose leading, applied on web only: RN Web's `font` shorthand resets it to ~1.21. */
export const proseLeading = 1.5;

export const themeShadow = {
  card: (palette: Palette) => ({ boxShadow: `0 8px 24px ${palette.shadow}` } as const),
  overlay: (palette: Palette) => ({ boxShadow: `0 16px 40px ${palette.shadowStrong}` } as const),
  /** The switch's thumb: it reads as a lens on the track rather than a flat dot. */
  toggleThumb: (palette: Palette) => ({ boxShadow: `0 1px 3px ${palette.shadowStrong}` } as const),
} as const;

/** The floating tab bar, measured from `tab-bar.tsx`. */
export const TAB_BAR = {
  height: 62,
  /** Web once needed the taller bar, so ç and ğ were not clipped; at this height both are one. */
  webHeight: 62,
  minBottomGap: 24,
  sideInset: 16,
  gap: 10,
  maxWidth: 560,
  /** The bar's own inset; the selection slides inside it. */
  padding: 4,
  /** The travelling selection's height: the bar less its inset above and below. */
  thumb: 54,
  /** A little under the half circle: the foot of a long name's first letter clears it. */
  corner: 24,
  /** The white of the selection by day; by night the tab bar hands its knob the opaque surface instead. */
  thumbAlpha: [0.72, 0.08],
  icon: 24,
  /** At 24 points a tab's icon is drawn in the quiet stroke; the regular one crowds it. */
  iconStroke: iconStroke.quiet,
  iconBox: { width: 30, height: 26 },
  labelGap: 1,
} as const;

export function tabBarHeight(isWeb: boolean): number {
  return isWeb ? TAB_BAR.webHeight : TAB_BAR.height;
}

/** How far the bar's bottom edge sits above the screen's: over the home indicator, never around it. */
export function tabBarBottomOffset(bottomInset: number): number {
  return Math.max(bottomInset, TAB_BAR.minBottomGap);
}

/** Space a tab scene leaves under its content; the bar floats over the scene. */
export function navigationInset({ bottomInset, isWeb }: { bottomInset: number; isWeb: boolean }): { bottom: number } {
  return { bottom: tabBarHeight(isWeb) + tabBarBottomOffset(bottomInset) + TAB_BAR.gap };
}

/**
 * The bar is a veil over the page, not a lid. Web can be thinner because a
 * real backdrop blur removes the detail behind an 11px label; native has no
 * blur in Expo Go, so its fill is dense enough that a row passing under the bar is not read through the labels.
 */
export const NAV_GLASS = {
  webAlpha: "70",
  mobileWebAlpha: "80",
  nativeAlpha: "EB",
  blur: "blur(20px) saturate(180%)",
} as const;

export function navigationMaterial(surface: string, { glass, isWeb, compact = false }: { glass: boolean; isWeb: boolean; compact?: boolean }): string {
  if (!glass) return surface;
  return surface + (isWeb ? compact ? NAV_GLASS.mobileWebAlpha : NAV_GLASS.webAlpha : NAV_GLASS.nativeAlpha);
}

/**
 * The switch, drawn the same on every platform, so its geometry is one contract. The thumb is wider than it is
 * tall, crosses `travel` and grows to `held` under a finger.
 */
export const toggleSize = {
  width: 52,
  height: 32,
  radius: 16,
  padding: 2,
  glyph: 11,
  glyphInset: 7,
  thumb: { width: 32, height: 28, radius: 14 },
  travel: 16,
  held: 1.12,
} as const;

/**
 * A photo opened full screen (`src/kit/ui/photo-viewer.native.tsx`). Black in every
 * scheme, as a photo is looked at on black: a themed scrim would tint it, and
 * a translucent one would show the page through it. The zoom runs from the
 * whole photo to `maxZoom`; a double tap goes to `doubleTapZoom` and back.
 */
export const photoViewer = {
  backdrop: "#000000",
  ink: "#FFFFFF",
  chip: "rgba(255, 255, 255, 0.16)",
  minZoom: 1,
  maxZoom: 4,
  doubleTapZoom: 2.5,
} as const;

/** The waiting page for an account operation: a halo breathing round a medallion. */
export const operationWait = {
  halo: 128,
  medallion: 96,
  icon: 34,
  maxWidth: 440,
  haloOpacity: [0.35, 0.9],
  haloScale: [0.82, 1],
  haloTint: "12",
  medallionTint: "1A",
  medallionEdge: "3A",
} as const;

/** A share drawn as a filled track: the thin one under a list row, the taller one under a summary figure, the tallest for a budget. */
export const progressBar = { height: 6, tall: 8, budget: 12 } as const;

/** The share of a budget at which its bar turns to the warning colour, and to the error colour. */
export const budget = { warn: 0.8, over: 1 } as const;

/**
 * `breath` is the empty state's picture where motion is allowed: a glow `glowSize` across swelling between
 * `glow` at `glowOpacity`, a ring, and a tile that rises `lift` and grows to `scale`, all on one `period`. It is
 * ambient: the screen has nothing else to show, so the breath is as slow as a resting one. A finger or the
 * phone leans the picture up to `lean` degrees seen from `perspective`, its layers `depth` apart, and
 * `motion.spring.lean` rights it. The glow is the accent at `glowAlpha`.
 */
export const emptyState = {
  disc: 56,
  icon: 26,
  breath: {
    period: 3600,
    glowSize: 230,
    glow: [0.92, 1.08],
    glowOpacity: [0.75, 1],
    ring: 128,
    tile: 78,
    tileRadius: 24,
    tileIcon: 36,
    lift: 6,
    scale: 1.06,
    lean: 6,
    perspective: 640,
    glowAlpha: 0.34,
    depth: [6, 11, 17],
  },
} as const;

/**
 * The dialog. `keyboardGap` is the air kept between the caret and a
 * native keyboard, capped at a share of the window so a short phone keeps
 * the sheet on screen.
 */
export const dialog = {
  maxWidth: 400,
  /** A multi-line prompt's field: six lines show, the rest scroll inside it. */
  multilineHeight: 160,
  handle: { width: 38, height: 5 },
  /** How far a sheet's held header overlaps its body: two surfaces meeting on a fractional pixel left a hairline of scrim between them. */
  seam: 1,
  /** How far a sheet is pulled down by its handle before it lets go and closes. */
  dragAway: 96,
  keyboardGap: 140,
  keyboardGapShare: 0.22,
} as const;

/** The notice sheet and consent box (`src/kit/ui/legal-notice.tsx`). */
export const legalNotice = {
  maxWidth: 560,
  /** The text scrolls inside a bounded surface, so the close control never leaves a phone's screen. */
  sheetHeightShare: 0.88,
  boxHeightShare: 0.86,
  marker: 18,
  box: 20,
  acceptBox: 22,
  boxIcon: 14,
  boxStroke: 3,
  chevron: 16,
} as const;

/** The app's mark beside a greeting: the sign-in's and the settings'. */
export const authHero = {
  mark: 40,
} as const;

export const undoBar = {
  mark: 26,
  markIcon: 15,
  actionIcon: 14,
  minHeight: 48,
  radius: 24,
  /** The line along the bar's bottom edge that drains while it waits. */
  line: 3,
  spinner: 16,
  /**
   * More than one bar: up to `max` stand behind each other, each `offset` higher and `shrink` smaller, and
   * `open` apart once opened. A new one rises `enter` over `enterMs` on the entrance spring: the person has just
   * acted and is looking where it lands, and nothing waits on it.
   */
  stack: { max: 3, offset: 10, shrink: 0.05, open: 62, enter: 60, enterMs: 500 },
  /**
   * Dragged aside, the bar fades by up to `fade` across `over` points. Let go past `past` points, or flicked at
   * `flick` points a millisecond, it leaves in `motion.feedback`.
   */
  dismiss: { fade: 0.7, over: 260, past: 80, flick: 0.6 },
} as const;

/** The appearance card: each tile is a small screen in the scheme or palette it chooses. */
export const appearanceTile = {
  height: 68,
  /** Room the mock card leaves on its right for the palette's dot. */
  cardRight: 32,
  lineGap: 5,
  lines: [
    { width: "62%", height: 5, radius: 3 },
    { width: "84%", height: 3, radius: 2 },
    { width: "70%", height: 3, radius: 2 },
  ],
  dot: 24,
  checkIcon: 12,
  checkStroke: 3,
} as const;

export type ThemePreference = "system" | "light" | "dark";

/** What a brand mark's mask shows through, and what it hides: luminance, never opacity, which a native mask may not read. */
export const maskInk = { reveal: "#FFFFFF", conceal: "#000000" } as const;

/** The main button as the design base draws it: a pill with a line of light along its top edge. */
export const pillButton = { radius: 22, padX: 18, topLight: "inset 0 1px 0 rgba(255, 255, 255, 0.3)" } as const;

/**
 * A button that works and then says so. While it works a spinner turns once every `turn`, for as long as the
 * answer takes. The label leaves and the tick arrives across `travel`, the tick from `enterScale`; the tick
 * stays `doneHold`, long enough to be read as the answer, and the label is back in `labelBack`.
 */
export const buttonWork = { minWidth: 132, spinner: 18, stroke: 2.5, turn: 800, travel: 14, enterScale: 0.5, doneHold: 1500, labelBack: 400, ring: 320 } as const;

/**
 * The button held to delete (`motion.holdToDelete`): it fills from the left in the error colour at `fillAlpha`,
 * and the row it deleted leaves at `leaveScale`. Where motion is reduced the hold counts down from `countdown`
 * in equal steps instead of filling.
 */
export const holdButton = { fillAlpha: 0.24, leaveScale: 0.96, countdown: 3 } as const;

/**
 * The page header: a bar `bar` high. The large title shrinks by `shrink` across the first `collapse` points of
 * scroll, and the small one appears from `smallFrom` of the way.
 */
export const header = { bar: 44, collapse: 50, shrink: 0.2, smallFrom: 0.6 } as const;

/**
 * Pull to refresh. The list follows the finger at `factor` up to `max`, refreshes when let go past `threshold`
 * and rests at `busy` while it does. The pill sits `pill.top` from the top, shifted from `pill.travel` above to
 * `pill.rest` below as the pull reaches the threshold, and has faded in by `fade` points of pull.
 */
export const pull = { factor: 0.6, max: 96, threshold: 64, busy: 56, fade: 40, pill: { width: 150, height: 36, top: 8, travel: 52, rest: 12 } } as const;

/**
 * A page pulled past its top stretches like a sheet of rubber held there: a card a whole window down goes `stretch`
 * of the pull further than the page does, a card nearer the top in its proportion, so the gaps open as it is pulled
 * and close as it is let go. An iPhone's page only; Android stretches its own.
 */
export const elastic = { stretch: 0.25 } as const;

/**
 * The mark a finished action leaves, drawn in a box `box` across: a ring of radius `r` (`ring` is its length)
 * closes in `ringMs`, the tick (`tick` long) is drawn through it in `tickMs`, the mark swells to `pulse` and
 * `particles` specks, `dot` across, fly from `from` to `to` points off the centre in `particleMs`, down to
 * `shrink` of themselves. The person has just let go
 * of the button and is looking at it: ring and tick together stay under two thirds of a second, and the specks
 * are ambient.
 */
export const successMark = {
  box: 76,
  r: 33,
  ring: 207.4,
  ringStroke: 2.5,
  tick: 34,
  path: "M26.5 39 34.5 47 50 31",
  stroke: 4.5,
  ringMs: 340,
  tickMs: 300,
  pulse: 1.12,
  particles: 8,
  dot: 8,
  from: 32,
  to: 68,
  shrink: 0.6,
  particleMs: 560,
} as const;

/**
 * A text field. `multiline` is the least height of one that takes sentences, about three lines. `float` is the one
 * whose label starts inside it: on focus or text the label rises `lift` and shrinks to `scale` over `duration`, on
 * the soft ease. Typing never waits for it, so it can take half a second.
 */
export const field = {
  height: 52,
  multiline: 88,
  radius: 14,
  padX: 14,
  float: { height: 56, padTop: 22, padBottom: 6, labelTop: 17, lift: 10, scale: 0.76, duration: 500, ease: SOFT_EASE },
} as const;

/** The calculator pad: a key's height and the display's, which three lines never resize. */
export const calculatorPad = { keyHeight: 56, displayHeight: 128 } as const;

/** The tick a field shows once what is in it is valid: it arrives from `from` of its size. */
export const fieldTick = { size: 24, from: 0.4 } as const;

/** A password's strength as segments: one changes colour over `duration` while the person goes on typing, so nothing waits on it. */
export const strengthMeter = { height: 6, gap: 6, radius: 3, duration: 300 } as const;

/**
 * One digit of a code. The box in focus carries a ring `ring` wide and a halo `halo` wide of the accent at
 * `haloAlpha`. A typed digit lands from `pop` of its size at `popOpacity` over `popMs`; the next key is never
 * held for it.
 */
export const codeBox = { width: 44, height: 52, radius: 12, gap: 8, ring: 2, halo: 3, haloAlpha: 0.22, pop: 1.35, popOpacity: 0.4, popMs: 500 } as const;

export const chip = { height: 44, padX: 14, radius: 22 } as const;

/**
 * A choice drawn as a tile: the chosen one carries a ring of the accent and its tint. A tile laid out as a row adds
 * the tick at its trailing end, whose room is always kept, and one with a picture above its label the disc of
 * `appearanceTile` in its corner. One that stacks words alone has no tick: it would cover them.
 */
export const optionTile = { radius: 16, minHeight: 52, ring: 2, tick: 18 } as const;

/** A sheet floats `inset` off the screen's edges; `padding` is its top, sides and bottom. Its grabber is the dialog's handle. */
export const sheet = { inset: 8, radius: 40, padding: [8, 18, 22], grab: { ...dialog.handle, radius: 3, opacity: 0.5 } } as const;

/** An alert; `padding` is its top, sides and bottom. */
export const alertBox = { width: 290, radius: 30, padding: [20, 18, 14] } as const;

/**
 * A sheet under a finger, measured on one that travels `travel` points: it rests open, `half` down, or closed.
 * As it opens, the page behind recedes by `recede` and dims by `dim`. Pulled past open it follows at
 * `overdrag`; a flick of `flick` points a millisecond goes to the next rest. Let go, the dim follows over
 * `dimFade`, behind the thing the person is watching.
 */
export const sheetDrag = { half: 130, travel: 310, recede: 0.06, dim: 0.35, dimFade: 400, overdrag: 0.3, flick: 0.6 } as const;

/**
 * A row's menu. It opens from `from` of its size on the entrance spring and leaves in `exitMs` at `exitScale`:
 * the choice is made by then, so nothing waits on its going.
 */
export const menu = { minWidth: 172, padding: 6, radius: 16, item: { height: 44, radius: 10 }, from: 0.5, exitMs: 160, exitScale: 0.6 } as const;

/**
 * A control opening into the panel it leads to. The panel grows out of the control's own box on the entrance
 * spring, from an opacity of `from`, while the control shrinks to `sourceHide`. What is inside fades in over
 * `contentMs` after `contentDelay`, once the box can hold it. It closes in `closeMs`: going back is quicker
 * than arriving.
 */
export const morph = { closeMs: 380, contentDelay: 120, contentMs: 200, from: 0.5, sourceHide: 0.6 } as const;

/**
 * A row's mark carried into the screen its press opens, as one layer. `within` is how long after the press that
 * screen's mark may still take off: long enough for a slow phone's first commit, and past it the page is already
 * there and a mark would rise out of nowhere.
 */
export const sharedLayer = { within: 400 } as const;

/**
 * The segmented control: a knob travelling inside a track. `knobAlpha` is the white of the knob in light and in
 * dark; where nothing may show through, the knob is the flat card in light and `knobSolidDark` in dark. The track is
 * `surfaceAlt` in light and `trackDark`, black at 14%, in dark: on a white fill a name under a pointer reads 4.04:1.
 */
export const segmented = { padding: 3, radius: 20, minHeight: 44, knob: { height: 34, radius: 17 }, knobAlpha: [0.55, 0.12], knobSolidDark: "#454D55", trackDark: "#00000024" } as const;

/**
 * How a travelling knob or thumb stretches. Held, it swells to `held` (across, tall), and its speed stretches it
 * further by `velocity` a point a millisecond, to `peak.max` at most. A drag is the knob's after `claim` points
 * sideways and the page's after `vertical` points up or down; past either end it follows at `rubber`. `peak`,
 * `overshoot` and `land` shape the travel from one place to the next, and a let-go lands where
 * `project` milliseconds of its speed would carry it.
 */
export const stretch = {
  held: [1.08, 1.16],
  peak: { base: 0.1, step: 0.06, max: 0.22 },
  overshoot: { share: 0.08, max: 8 },
  land: [0.94, 1.05],
  claim: 6,
  vertical: 10,
  rubber: 0.3,
  velocity: 0.3,
  project: 120,
} as const;

/**
 * A tab's icon. Under a pointer it rises `hoverLift`; held, it shrinks to `held`. Chosen, it
 * plays once, after the choice is already made, so none of it is waited on: every icon comes to rest from its own
 * pose in `from`, held at `at`, on the one spring and in the one time `ms`.
 */
export const tabIcon = {
  hoverLift: 3,
  held: 0.84,
  ms: 700,
  from: {
    turn: { rotate: -150 },
    swing: { rotate: -34, at: "top" },
    drop: { translateY: -10 },
    slide: { translateX: -10 },
    rise: { scaleY: 0.3, at: "bottom" },
    unroll: { scaleY: 0.3, at: "top" },
    door: { scaleX: 0.3, at: "left" },
    open: { scaleX: 0.2 },
    beat: { scale: 0.5 },
    deal: { scaleY: 0.5, translateY: 8, at: "bottom" },
  },
} as const;

/** A row swiped aside: the drag is the row's after `slop` points, and the action fires past `threshold`, where its icon grows to `iconLift`. */
export const rowSwipe = { slop: 10, threshold: 88, iconLift: 1.25, crossMs: 260, holdMs: 350 } as const;

/** A row lifted to be reordered grows to `scale` over `lift`, while the finger is still holding it in place, and rides above the others at `layer`. */
export const drag = { scale: 1.03, layer: 10, lift: 300 } as const;

/** A new row grows into its place from this share of its size, where it is drawn `within` this long of the press that added it. */
export const rowBirth = { from: 0.2, within: 1000 } as const;

/**
 * A figure whose digits roll (`motion.spring.digit`, `motion.digitStagger`). A column is `row` of the font size
 * tall. The old digit leaves in `leave.ms`, `leave.shift` of that away at `leave.scale`; the new one arrives
 * over `enter.ms` from `enter.shift` at `enter.scale`. The figure has already changed, so nobody waits on the
 * roll, and the leaving digit is gone before the arriving one rests.
 */
export const digit = { row: 1.15, leave: { ms: 320, shift: 0.45, scale: 0.5 }, enter: { ms: 600, shift: 0.5, scale: 0.4 } } as const;

/**
 * A chart under a finger. A chosen slice moves `sliceOut` out of the pie over `sliceMs` on `sliceEase`, which runs a
 * little past and returns. A point's reading is a line above the chart and not a bubble at the finger: with several
 * series it is longer than a bubble holds, and a finger covers what sits under it.
 */
export const chartTouch = { sliceOut: 14, sliceMs: 620, sliceEase: "cubic-bezier(0.5, 0, 0.3, 1.25)" } as const;

/**
 * The mark as glass (`brand-mark.tsx`), from `from` points up: under that a rim is thinner than a pixel. `stops` are
 * where each tone's three colours lie and how much of the ground they let through; the rim is white, brightest where
 * the light falls and again at the foot, and thinner on a basket's strands (`thin`). `room` is how far a mask reaches past the drawing.
 */
export const markGlass = {
  /** Amber's colours on every palette (the owner, 2026-12-30): the mark is one thing wherever it stands. */
  palette: "clay" as PaletteId,
  from: 56,
  light: "#ffffff",
  stops: [[0, 0.94], [0.46, 0.92], [1, 0.95]],
  rim: { width: 2.4, thin: { w: 1.4, h: 0.5 } as Record<string, number>, stops: [[0, 0.85], [0.4, 0.08], [0.8, 0.04], [1, 0.5]] },
  shine: 0.5,
} as const;

/**
 * A mark beside words while the page is seen: a leaf sways `leaf` degrees each way in `ms`, each `lag` behind the one
 * before it, and a mark that hangs rocks by `rock`. Slow and small, since it stands beside what is read. When it is
 * touched, or a sync asked for beside it ends, it answers once: its leaves fold and open again, and a hanging one
 * dips. It is still where motion is reduced and where *Canlı zemin* is off.
 */
export const markSway = {
  ms: 2200,
  lag: 330,
  leaf: 5,
  rock: 2.6,
  answer: { ms: 1100, lag: 60, turn: 38, back: -7, fold: 0.86, swell: 1.05, wide: 1.05, low: 0.95 },
} as const;

/** The name under a cold start's mark: its cap height, how far under, and the share of the drawing done when it starts to write itself. */
export const markName = { cap: 34, gap: 24, from: 0.4, edge: 0.5 } as const;

/**
 * The launch screen melting into the first screen: the one wait the app imposes itself, so all of it is `ms`, no
 * longer than the pause and the fade it replaced (300 + 400). The cover holds for `hold` of that and fades. The
 * mark stays for `mark.fadeFrom` of `mark.ms`, then grows to `mark.to` and goes, a ring opening round it from
 * `ring.from` to `ring.to`; the first screen grows from `home` over the second half. Where
 * motion is reduced the cover only holds for `still`: a mark gone sooner is a flicker.
 */
export const launchMelt = {
  ms: 700,
  hold: 0.45,
  mark: { to: 1.6, fadeFrom: 0.3, ms: 640 },
  ring: { from: 0.4, to: 2.6, opacity: 0.7 },
  home: 0.96,
  still: 400,
} as const;

/**
 * The light on glass follows the phone, across the card over `range` degrees of tilt either way, and leans by up to
 * `turn` as it goes, as a gleam does. `light` is its
 * strength, kept to where an error's words still read under it.
 */
export const tilt = { range: 45, turn: 16, light: { light: 0.224, dark: 0.042 } } as const;
