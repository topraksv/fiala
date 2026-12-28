import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { sourceFiles } from "../source-corpus";
// The kit's theme itself, not the app's re-export: this file runs in every app that takes the kit's palettes.
import {
  alpha,
  checkMark,
  composite,
  digit,
  disabledPrimary,
  glass,
  ground,
  groundStrength,
  holdButton,
  INTERACTION_ALPHA,
  PALETTES,
  menu,
  motion,
  NAV_GLASS,
  navigationInset,
  radius,
  resolvePaletteId,
  segmented,
  shine,
  spacing,
  TAB_BAR,
  tilt,
  type,
  typeLadder,
  type Palette,
} from "../../src/kit/ui/theme";

type RGB = readonly number[];
type Scheme = "light" | "dark";

/** A `#RRGGBB` colour's channels, 0 to 255. Anything else throws, so a translucent role is never measured as its bare ink. */
function rgb(hex: string): RGB {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`not an opaque colour: ${hex}`);
  return [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
}

/** `alpha` of `top` over `under`. */
function mix(under: RGB, top: RGB, alpha: number): RGB {
  return under.map((channel, i) => channel * (1 - alpha) + top[i]! * alpha);
}

/** A role as it is drawn on `under`: `#RRGGBBAA` is laid over it, `#RRGGBB` covers it. */
function over(under: RGB, colour: string): RGB {
  return colour.length === 9 ? mix(under, rgb(colour.slice(0, 7)), Number.parseInt(colour.slice(7), 16) / 255) : rgb(colour);
}

/** WCAG 2.2 relative luminance. */
function luminance(colour: RGB): number {
  const [r, g, b] = colour.map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: RGB, b: RGB): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

/** `fg` against `bg` as both are drawn: a translucent fill lies on the card, and a translucent ink on that fill. */
function ratio<K extends string>(p: Record<K | "surface", string>, fg: K, bg: K): number {
  const under = over(rgb(p.surface), p[bg]);
  return contrast(over(under, p[fg]), under);
}

const schemes: [string, Palette, Scheme, readonly string[]][] = Object.entries(PALETTES).flatMap(([id, { light, dark, ground: folds }]) => [
  [`${id} light`, light, "light", folds.light],
  [`${id} dark`, dark, "dark", folds.dark],
]);

const HEX = /^#[0-9A-F]{6}$/;

// Depth roles are rgba by nature. An ink at an alpha is eight digits; every other role is a flat colour.
const DEPTH_ROLES = new Set(["shadow", "shadowStrong", "scrim"]);
const TRANSLUCENT_ROLES = ["surfaceAlt", "surfaceStrong", "border", "controlBorder"];

// SC 1.4.3 for text, SC 1.4.11 for a control's edge or a focus ring.
const TEXT = 4.5;
const NON_TEXT = 3;

// One neutral body under every palette: the design base draws all of them on it.
const BODY = {
  light: {
    background: "#EEF0EE", surface: "#FFFFFD", surfaceAlt: "#182C4212", surfaceStrong: "#182C4224", border: "#1422321C", controlBorder: "#1422328E",
    textStrong: "#1B1F24", text: "#1B1F24", primaryText: "#1B1F24", textSecondary: "#3D4550", textMuted: "#3D4550",
    shadow: "rgba(28, 37, 42, 0.06)", shadowStrong: "rgba(28, 37, 42, 0.18)", scrim: "rgba(0, 0, 0, 0.4)",
    destructive: "#9E2820", onDestructive: "#FBF4F1", error: "#9E2820", errorText: "#84211B",
    success: "#166134", successText: "#12512C", warning: "#8A4A00", warningText: "#6D3A00",
  },
  dark: {
    background: "#0F1419", surface: "#1B2127", surfaceAlt: "#FFFFFF13", surfaceStrong: "#FFFFFF26", border: "#FFFFFF1A", controlBorder: "#FFFFFF70",
    textStrong: "#F2F4F6", text: "#F2F4F6", primaryText: "#F2F4F6", textSecondary: "#C2C9D1", textMuted: "#C2C9D1",
    shadow: "rgba(0, 0, 0, 0.30)", shadowStrong: "rgba(0, 0, 0, 0.52)", scrim: "rgba(0, 0, 0, 0.55)",
    destructive: "#FF8A80", onDestructive: "#3A2726", error: "#FF8A80", errorText: "#F0ADA7",
    success: "#6FD08C", successText: "#8ED9A5", warning: "#FFB340", warningText: "#FFB340",
  },
} as const;

// What a palette changes: its accent, the ink and the soft fill drawn from it.
const ACCENT: Record<string, Partial<Palette>> = {
  "clay light": { primary: "#A55335", primaryStrong: "#88432D", primarySoft: "#EED8CC", accentText: "#753726", onPrimary: "#FBF4EF" },
  "clay dark": { primary: "#D88967", primaryStrong: "#BE6B4A", primarySoft: "#3C2A22", accentText: "#EAAC93", onPrimary: "#2C1D17" },
  "ocean light": { primary: "#315F78", primaryStrong: "#244C63", primarySoft: "#DCE8EE", accentText: "#284F65", onPrimary: "#F7FAFB" },
  "ocean dark": { primary: "#7FAAC2", primaryStrong: "#628FA8", primarySoft: "#263842", accentText: "#AFCCE0", onPrimary: "#1B2A32" },
  "sage light": { primary: "#4B6A45", primaryStrong: "#2E4938", primarySoft: "#DFE7E1", accentText: "#334A2F", onPrimary: "#F4F7F1" },
  "sage dark": { primary: "#A9C29D", primaryStrong: "#739078", primarySoft: "#2B3830", accentText: "#C2D4BA", onPrimary: "#141B12" },
};

describe("the palette set", () => {
  it("is clay, ocean and sage", () => {
    expect(Object.keys(PALETTES)).toEqual(["clay", "ocean", "sage"]);
  });

  it("reads a stored choice: a palette as itself, the retired Servi as sage, anything else as the app's default", () => {
    for (const id of Object.keys(PALETTES)) expect(resolvePaletteId(id, "ocean")).toBe(id);
    expect(resolvePaletteId("forest", "clay")).toBe("sage");
    for (const stored of ["sand", "constructor", "", null]) expect(resolvePaletteId(stored, "ocean")).toBe("ocean");
  });

  it("gives every family the four folds its ground is drawn from, in each scheme", () => {
    for (const [id, { ground: folds }] of Object.entries(PALETTES)) {
      for (const scheme of [folds.light, folds.dark]) {
        expect(scheme, id).toHaveLength(4);
        for (const fold of scheme) expect(fold, id).toMatch(HEX);
      }
    }
  });

  it.each(schemes)("draws %s on the shared body, with its own accent as the focus ring", (label, p, scheme) => {
    expect(p).toMatchObject(BODY[scheme]);
    expect(p).toMatchObject(ACCENT[label]!);
    expect(p.focus).toBe(p.primary);
  });

  it("calms the ground further where it stands still, and never to nothing", () => {
    for (const calm of Object.values(ground.calm)) expect(calm.still).toBeGreaterThan(calm.live);
    expect(groundStrength(0)).toBe(1);
    expect(groundStrength(1)).toBeCloseTo(ground.calmed);
  });
});

describe.each(["light", "dark"] as const)("the shared body, %s", (scheme) => {
  const body = BODY[scheme];

  it.each([
    ["text", "background"],
    ["text", "surface"],
    ["textStrong", "surface"],
    ["textSecondary", "background"],
    ["textSecondary", "surface"],
    ["textSecondary", "surfaceAlt"],
    ["textMuted", "background"],
    ["textMuted", "surface"],
    ["onDestructive", "destructive"],
    ["successText", "surface"],
    ["errorText", "surface"],
    ["warningText", "surface"],
  ] as const)("%s on %s reaches 4.5:1", (fg, bg) => {
    expect(ratio(body, fg, bg)).toBeGreaterThanOrEqual(TEXT);
  });

  it.each([
    ["controlBorder", "background"],
    ["controlBorder", "surface"],
    ["controlBorder", "surfaceAlt"],
  ] as const)("%s on %s reaches 3:1", (fg, bg) => {
    expect(ratio(body, fg, bg)).toBeGreaterThanOrEqual(NON_TEXT);
  });

  // A card has to read as a card on its page: separation at every join, with
  // the dark floor lower because ratios compress among charcoals.
  it.each([
    ["background", "surface"],
    ["surface", "surfaceAlt"],
    ["surfaceAlt", "surfaceStrong"],
  ] as const)("keeps %s distinguishable from the %s on it", (lower, upper) => {
    const floor = luminance(rgb(body.background)) < 0.05 ? 1.1 : 1.14;
    const card = rgb(body.surface);
    expect(contrast(over(card, body[lower]), over(card, body[upper]))).toBeGreaterThanOrEqual(floor);
  });

  it("keeps status green green and error red", () => {
    const [sr, sg, sb] = rgb(body.success) as [number, number, number];
    expect(sg).toBeGreaterThan(Math.max(sr, sb));
    const [er, eg, eb] = rgb(body.error) as [number, number, number];
    expect(er).toBeGreaterThan(Math.max(eg, eb));
  });

  // Where nothing may show through a card it is the flat surface, so every pair above holds there too.
  it("stands the flat card in for the pane where nothing may show through", () => {
    expect(glass[scheme].solid).toBe(body.surface);
    expect(glass[scheme].bar).toMatch(HEX);
  });
});

describe.each(schemes)("%s", (_, p, scheme, folds) => {
  const flat = Object.entries(p).filter(([role]) => !DEPTH_ROLES.has(role));

  it("writes every flat role as hex, six digits or the eight of an ink at an alpha, so every ratio below is computable", () => {
    for (const [role, value] of flat) expect(value, role).toMatch(TRANSLUCENT_ROLES.includes(role) ? /^#[0-9A-F]{8}$/ : HEX);
  });

  it("holds no pure black or pure white", () => {
    for (const [role, value] of flat) expect(["#000000", "#FFFFFF"], role).not.toContain(value);
  });

  it.each([
    ["accentText", "surface"],
    ["primaryText", "primarySoft"],
    // A list's tile: its initial on one of three soft tones.
    ["accentText", "primarySoft"],
    ["secondaryText", "secondarySoft"],
    ["tertiaryText", "tertiarySoft"],
    ["onPrimary", "primary"],
    // The mark in a ticked item's circle, and any text drawn on `secondary`
    // later.
    ["onSecondary", "secondary"],
  ] as const)("%s on %s reaches 4.5:1", (fg, bg) => {
    expect(ratio(p, fg, bg)).toBeGreaterThanOrEqual(TEXT);
  });

  it.each([
    ["focus", "surface"],
    ["focus", "surfaceAlt"],
    ["primary", "surface"],
    // A tinted icon button's edge on its own fill.
    ["primary", "primarySoft"],
    // A ticked item's circle: a graphic, not text.
    ["secondary", "surface"],
  ] as const)("%s on %s reaches 3:1", (fg, bg) => {
    expect(ratio(p, fg, bg)).toBeGreaterThanOrEqual(NON_TEXT);
  });

  // What the text of a screen lies on: the shader's base with a fold mixed in as far as the moving ground takes it,
  // bare or under a material, and the same where the shader's rim and string light cross it (`RIM_LIGHT`).
  describe("over every fold", () => {
    const { tint, alpha: cardAlpha, bar, barTint, thick } = glass[scheme];
    const reach = ground.fold[scheme] * groundStrength(ground.calm[scheme].live);
    // The most `rim * .13 + strings * .07` (by day .16 and .13) adds to a channel in the shader, on the fold's own line.
    const RIM_LIGHT = { light: 0.182, dark: 0.142 }[scheme] * groundStrength(ground.calm[scheme].live) * 255;
    const grounds = folds
      .flatMap((fold) => ground.base[scheme].map((end) => mix(rgb(end), rgb(fold), reach)))
      .flatMap((at) => [at, at.map((channel) => Math.min(255, channel + RIM_LIGHT)) as unknown as RGB]);
    const panes = grounds.map((under) => mix(under, rgb(tint), cardAlpha));
    const page = [...grounds, ...panes];
    const under = {
      ground: grounds,
      pane: panes,
      bar: page.flatMap((at) => [mix(at, rgb(barTint.tint), barTint.alpha), over(at, bar + NAV_GLASS.nativeAlpha)]),
      thick: page.map((at) => mix(at, rgb(thick.tint), thick.alpha)),
      tilted: panes.map((at) => mix(at, rgb(shine), tilt.light[scheme])),
      track: page.map((at) => over(at, scheme === "dark" ? segmented.trackDark : p.surfaceAlt)),
    };
    /** The least `ink` reads anywhere on `place`, bare or on `fill`, under the `wash` of ink a pointer adds. */
    const worst = (place: keyof typeof under, ink: string, fill?: string, wash = 0) =>
      Math.min(
        ...under[place].map((at) => {
          const bg = mix(fill ? over(at, fill) : at, rgb(p.textStrong), wash);
          return contrast(over(bg, ink), bg);
        }),
      );
    const { hover } = INTERACTION_ALPHA;
    const least = (pairs: Record<string, number>, floor: number) => {
      for (const [pair, read] of Object.entries(pairs)) expect(read, pair).toBeGreaterThanOrEqual(floor);
    };

    it.each(["text", "textSecondary", "textMuted", "accentText", "successText", "errorText", "warningText"] as const)("%s reaches 4.5:1 on the pane", (role) => {
      expect(worst("pane", p[role])).toBeGreaterThanOrEqual(TEXT);
    });

    it.each(["controlBorder", "focus", "primary"] as const)("%s reaches 3:1 on the pane", (role) => {
      expect(worst("pane", p[role])).toBeGreaterThanOrEqual(NON_TEXT);
    });

    // A chip stands on the bare ground too, where no pane pales what its edge is read against.
    it("controlBorder reaches 3:1 on the bare ground", () => {
      expect(worst("ground", p.controlBorder)).toBeGreaterThanOrEqual(NON_TEXT);
    });

    // A switch's knob is one white by day and by night, which the pale track of a switch that is off by day (1.3:1)
    // and a pale accent by night (1.9:1) would swallow. Its edge reads where the knob or its ring parts from the
    // track, or the ring from the knob it is drawn on.
    it("shows the edge of a switch's knob at 3:1, off and on", () => {
      const knob = rgb(shine);
      const edge = (track: RGB, ring: RGB) => Math.max(contrast(knob, track), contrast(ring, track), contrast(ring, knob));
      const off = (place: "ground" | "pane") => Math.min(...under[place].map((at) => over(at, p.surfaceStrong)).map((track) => edge(track, over(track, p.controlBorder))));
      least({ "off on the ground": off("ground"), "off on a pane": off("pane"), on: edge(rgb(p.primary), rgb(p.onPrimary)) }, NON_TEXT);
    });

    // A segment's and a tab's knob is a paler glass on a pale track (1.14:1 where nothing shows through), so its ring
    // is the edge.
    it("shows the edge of a segment's and a tab's knob at 3:1", () => {
      const at = scheme === "light" ? 0 : 1;
      const edge = (place: "track" | "bar", white: number) =>
        Math.min(
          ...under[place].map((track) => {
            const knob = mix(track, rgb(shine), white);
            const ring = over(knob, p.controlBorder);
            return Math.max(contrast(knob, track), contrast(ring, track), contrast(ring, knob));
          }),
        );
      least({ segment: edge("track", segmented.knobAlpha[at]), tab: edge("bar", TAB_BAR.thumbAlpha[at]) }, NON_TEXT);
    });

    // Inactive controls are left out (SC 1.4.3), the disabled main button among them. So is the instant of a press,
    // whose denser ink reads 4.13:1 at worst: an ink that passed there would leave no step between text and secondary.
    it.each(["ground", "pane"] as const)("text on a tinted fill reaches 4.5:1 on the %s, and hovered where it is a control", (place) => {
      const selected = p.primary + alpha.selectedTint;
      least(
        {
          "secondary on a fill": worst(place, p.textSecondary, p.surfaceAlt),
          "text on a fill": worst(place, p.text, p.surfaceAlt, hover),
          "strong on a choice": worst(place, p.textStrong, selected, hover),
          "secondary on a choice": worst(place, p.textSecondary, selected, hover),
          "error notice": worst(place, p.errorText, p.error + alpha.noticeTint),
          "success notice": worst(place, p.successText, p.success + alpha.noticeTint),
          "warning notice": worst(place, p.warningText, p.warning + alpha.noticeTint),
        },
        TEXT,
      );
      expect(worst(place, p.errorText, p.surfaceAlt, hover), "a delete's icon on a fill").toBeGreaterThanOrEqual(NON_TEXT);
    });

    it("text straight on the ground, a consent's and a row's hover, and a held delete reach 4.5:1", () => {
      // The hold's fill over the button's own tint of the same red, as the one alpha the two make.
      const held = Math.round(255 - (255 - Number.parseInt(alpha.noticeTint, 16)) * (1 - holdButton.fillAlpha)).toString(16);
      least(
        {
          "secondary on the ground": worst("ground", p.textSecondary),
          "accent on the ground": worst("ground", p.accentText),
          "field error on the ground": worst("ground", p.errorText),
          "consent, done": worst("pane", p.successText, p.success + alpha.selectedTint, hover),
          "consent, action": worst("pane", p.accentText, p.success + alpha.selectedTint, hover),
          "secondary on a hovered row": worst("pane", p.textSecondary, undefined, hover),
          "accent on a hovered ghost": worst("ground", p.accentText, undefined, hover),
          "secondary on a hovered tile": worst("pane", p.textSecondary, p.surfaceAlt, hover),
          "a delete to be held, hovered": worst("pane", p.errorText, p.error + alpha.noticeTint, hover),
          "a delete while it is held": worst("pane", p.text, p.error + held),
        },
        TEXT,
      );
    });

    // A state's pill stands on the solid surface under its tint, so neither the ground nor a row's hover moves it.
    it("a row says its state, its hover and the tilt's light without losing its words", () => {
      const pill = (role: "error" | "success" | "warning") => contrast(rgb(p[`${role}Text`]), rgb(composite(p.surface, p[role], Number.parseInt(alpha.noticeTint, 16) / 255)));
      const wash = p.primary + Math.round(motion.hoverLift.tint * 255).toString(16).padStart(2, "0");
      least(
        {
          "error pill": pill("error"),
          "success pill": pill("success"),
          "warning pill": pill("warning"),
          "secondary on the row's wash": worst("pane", p.textSecondary, wash),
          "accent on the row's wash": worst("pane", p.accentText, wash),
          "secondary under the tilt": worst("tilted", p.textSecondary),
          "error under the tilt": worst("tilted", p.errorText),
        },
        TEXT,
      );
    });

    it("a tab's name reads on the bar, at rest and chosen", () => {
      const thumb = `${tint}${Math.round(TAB_BAR.thumbAlpha[scheme === "light" ? 0 : 1] * 255).toString(16).padStart(2, "0")}`;
      least({ "at rest": worst("bar", p.text), chosen: worst("bar", p.accentText, thumb) }, TEXT);
    });

    // A pointer's wash is ink laid over the track, never the track grown denser: in dark that one is black. The name
    // under it takes the text ink, since the secondary one reads 4.21:1 there on sage's light ground.
    it("a segment's name reads on its track, at rest and under a pointer", () => {
      least({ "at rest": worst("track", p.textSecondary), "under a pointer": worst("track", p.text, undefined, hover) }, TEXT);
    });

    it("a tab's label reads on the bar, and what an overlay says reads on the thick pane", () => {
      least(
        {
          "bar label": worst("bar", p.textSecondary),
          "overlay text": worst("thick", p.text),
          "overlay body": worst("thick", p.textSecondary),
          "overlay action": worst("thick", p.accentText),
          "overlay error": worst("thick", p.errorText),
        },
        TEXT,
      );
      least({ "bar focus": worst("bar", p.focus), "overlay focus": worst("thick", p.focus), "overlay edge": worst("thick", p.controlBorder) }, NON_TEXT);
    });
  });

  // A tick and a choice share the accent; the screen's one action is still read while it cannot be pressed. Its
  // faint accent edge is not measured: SC 1.4.11 leaves an inactive control out.
  it("draws a check mark and a disabled main button in roles that read", () => {
    expect(ratio(p, checkMark.ink, checkMark.fill)).toBeGreaterThanOrEqual(TEXT);
    expect(ratio(p, checkMark.fill, "surface")).toBeGreaterThanOrEqual(NON_TEXT);
    expect(ratio(p, disabledPrimary.label, disabledPrimary.fill)).toBeGreaterThanOrEqual(TEXT);
  });

  // One alpha is what makes a hover the same size in every theme (hand-picked tokens measured spreading
  // 1.25–1.56:1): the palette's own ink over the fill, opaque or translucent.
  it("says hover quietly and pressed louder, on every surface a control sits on", () => {
    const card = rgb(p.surface);
    const lit = (fill: string, alpha: number) => mix(over(card, fill), rgb(p.textStrong), alpha);
    for (const fill of [p.surface, p.surfaceAlt, p.primarySoft]) {
      const hovered = contrast(over(card, fill), lit(fill, INTERACTION_ALPHA.hover));
      const held = contrast(over(card, fill), lit(fill, INTERACTION_ALPHA.pressed));
      expect(hovered).toBeGreaterThan(1.05);
      expect(hovered).toBeLessThan(1.25);
      expect(held).toBeGreaterThan(hovered);
    }
  });
});

describe("scales", () => {
  it("spacing sits on the 4-point grid and only grows", () => {
    const steps = Object.values(spacing);
    for (const step of steps) expect(step % 4).toBe(0);
    expect(steps.every((v, i) => i === 0 || v > steps[i - 1]!)).toBe(true);
  });

  // The platform's own font: a role names a weight and never a family. Its
  // line box leaves a tenth over the size, or ç, ğ and İ are clipped.
  it("draws every text size on the ladder, body and field at 17, in a weight of the platform's font", () => {
    expect(typeLadder).toEqual([11, 12, 13, 15, 17, 20, 24, 34]);
    expect([type.body.fontSize, type.field.fontSize]).toEqual([17, 17]);
    for (const [role, style] of Object.entries(type)) {
      expect(typeLadder, role).toContain(style.fontSize);
      expect(style, role).not.toHaveProperty("fontFamily");
      expect(style.fontWeight, role).toMatch(/^[4-7]00$/);
      expect(style.lineHeight, role).toBeGreaterThanOrEqual(style.fontSize * 1.1);
    }
  });

  it("sets a figure in tabular digits, so a changing amount does not shift", () => {
    for (const role of [type.amount, type.keypad]) expect(role.fontVariant).toContain("tabular-nums");
  });

  // `docs/UI.md` section 6: a held control shrinks, and answers the finger
  // faster than a thing arriving on screen settles. 0.97 moves a 44-point
  // edge 0.66 points, so a round control shrinks further.
  it("shrinks a held control to 0.97, a round one up to 58 points to 0.92, on a spring stiffer than an arrival", () => {
    expect(motion.press).toEqual({ scale: 0.97, round: 0.92, roundUpTo: 58 });
    expect(motion.spring.press.stiffness).toBeGreaterThan(motion.spring.entrance.stiffness);
  });

  it("holds the undo bar 6 s, a notice 3.6 s and a delete 1.2 s under the finger", () => {
    expect(motion).toMatchObject({ undoHold: 6000, noticeHold: 3600, holdToDelete: 1200 });
  });

  it("answers faster than it arrives, and leaves faster than it enters", () => {
    expect(motion.toggle).toBeLessThanOrEqual(motion.feedback);
    expect(motion.tabIndicator).toBeLessThan(motion.sheet.enter);
    expect(motion.sheet.exit).toBeLessThan(motion.sheet.enter);
    // A menu opens and a new undo bar rises on the entrance spring; each is gone in less than that took.
    expect(menu.exitMs).toBeLessThan(motion.springWindow.entrance);
    expect(digit.leave.ms).toBeLessThan(digit.enter.ms);
    // A figure rolls as one: the next column starts long before the last has come to rest.
    expect(motion.digitStagger).toBeLessThan(motion.springWindow.digit);
    expect(motion.themeCircle).toBeGreaterThan(motion.theme);
  });

  // `tokens.mjs` samples each spring over its window into a CSS curve.
  it("gives every spring the window CSS runs it over", () => {
    expect(Object.keys(motion.springWindow)).toEqual(Object.keys(motion.spring));
  });

  it("rounds nothing past the pill", () => {
    const corners = Object.values(radius);
    expect(corners.every((v, i) => i === 0 || v > corners[i - 1]!)).toBe(true);
  });
});

describe("the pane", () => {
  it("is a translucent tint in each scheme, frosted by the browser in light alone", () => {
    for (const pane of [glass.light, glass.dark]) {
      expect(pane.tint).toMatch(HEX);
      expect(pane.solid).toMatch(HEX);
      expect(pane.alpha).toBeGreaterThan(0);
      expect(pane.alpha).toBeLessThan(0.6);
    }
    expect(glass.light.frost).toMatch(/^blur\(/);
    expect(glass.dark.frost).toBe("none");
  });

  it("names the accent for every check mark, and a one-point accent edge for a disabled main button", () => {
    expect(checkMark).toEqual({ fill: "primary", ink: "onPrimary" });
    expect(disabledPrimary).toEqual({ fill: "surfaceStrong", label: "textSecondary", edge: "primary", edgeAlpha: "73", edgeWidth: 1 });
  });
});

describe("the floating tab bar", () => {
  it("leaves room for itself, its gap and the home indicator under every scene", () => {
    expect(navigationInset({ bottomInset: 34, isWeb: false }).bottom).toBe(TAB_BAR.height + 34 + TAB_BAR.gap);
    // No indicator: the bar still floats its minimum gap off the edge.
    expect(navigationInset({ bottomInset: 0, isWeb: true }).bottom).toBe(TAB_BAR.webHeight + TAB_BAR.minBottomGap + TAB_BAR.gap);
  });
});

describe("theme.ts holds the only literals", () => {
  // The app's theme and the family's core it re-exports (`src/kit/ui/theme.ts`).
  // `brand-art.ts` is generated from the brand kit: its widths are pen weights in the drawing's own units.
  const sources = sourceFiles("src", { atLeast: 100 }).filter((path) => path !== join("src", "ui", "theme.ts") && path !== join("src", "kit", "ui", "theme.ts") && path !== join("src", "ui", "brand-art.ts"));

  // A pair of hex digits appended to a palette colour is an alpha channel; a
  // quoted pair alone is not, or every "01" and "20" in a parser would be one.
  const COLOUR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\(|\+\s*"[0-9a-f]{2}"|\}[0-9a-f]{2}`/i;
  // `\w*` before Width and Height, so a stroke or border weight is a size too.
  const RAW_SIZE =
    /\b(?:margin|padding|gap|top|bottom|left|right|\w*[wW]idth|\w*[hH]eight|size|fontSize|lineHeight|borderRadius|duration)\w*\s*[:=]\s*\{?-?(?:[1-9]|0\.\d)/;
  // An ink at an alpha is already eight digits, so two more make no colour at all, and nothing says so.
  const SECOND_ALPHA = new RegExp(`\\.(?:${TRANSLUCENT_ROLES.join("|")})(?:\\s*\\+\\s*(?:\\(|alpha\\.|["'\`])|\\}(?:\\$\\{|[0-9a-fA-F]{2}))`);

  it.each([
    ["colour literal", COLOUR],
    ["raw size literal", RAW_SIZE],
    ["alpha appended to a translucent role", SECOND_ALPHA],
  ])("no %s outside src/ui/theme.ts", (_, pattern) => {
    const offenders = sources.flatMap((path) =>
      readFileSync(join(process.cwd(), path), "utf8")
        .split("\n")
        .map((line, i) => (pattern.test(line) ? `${path}:${i + 1}: ${line.trim()}` : null))
        .filter((hit): hit is string => hit !== null),
    );
    expect(offenders).toEqual([]);
  });
});

describe("the error screen", () => {
  it("catches every route under the root layout", () => {
    expect(readFileSync(join(process.cwd(), "src/app/_layout.tsx"), "utf8")).toMatch(/<ErrorBoundary[^>]*>\s*<Routes/);
  });
});
