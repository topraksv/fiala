/**
 * Absence checks over the source: what a rendered test cannot prove, that a
 * prop appears nowhere. `e2e/a11y.spec.ts` owns what the browser draws.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PERSON_COLORS } from "../../src/parts/schema";
import { maxFontScale, PALETTES, personColors } from "../../src/ui/theme";
import { sourceFiles } from "../source-corpus";

const source = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("system text size is never opted out of", () => {
  // A ceiling is allowed only at the shared 200% WCAG 1.4.4 asks for, on a box that
  // cannot grow with its text; opting out, or a literal below 2, costs a user their size.
  it("no component disables font scaling", () => {
    // A digit strip needs its row's exact height, so it multiplies the size by the system's scale itself, up to the same ceiling.
    const offenders = sourceFiles("src", { atLeast: 100 }).filter((file) =>
      source(file).split("\n").some((line) => /allowFontScaling\s*=\s*\{?\s*false/.test(line) && !line.includes("glyphs.text")),
    );
    expect(offenders).toEqual([]);
    expect(source("src/kit/ui/figure.tsx")).toContain("const size = written.fontSize * Math.min(fontScale, maxFontScale.measuredBox);");
  });

  it("caps the font multiplier only at the shared token", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles("src", { atLeast: 100 })) {
      for (const [index, line] of source(file).split("\n").entries()) {
        if (!line.includes("maxFontSizeMultiplier")) continue;
        if (line.includes("maxFontSizeMultiplier={maxFontScale.measuredBox}")) continue;
        offenders.push(`${file}:${index + 1}`);
      }
    }
    expect(offenders, "a text ceiling that is not the shared 200% token").toEqual([]);
  });

  it("keeps the shared ceiling at the 200% WCAG 1.4.4 asks for", () => {
    expect(maxFontScale.measuredBox).toBe(2);
  });
});

describe("password-manager metadata on the sign-in form", () => {
  // `/(auth)/sign-in` is unreachable from the e2e workspace, which is local-only and so
  // signed in, so this stays a source check; a real device verifies the autofill itself.
  it("declares email, mode-correct password and one-time-code autofill hints", () => {
    const signIn = source("src/app/(auth)/sign-in.tsx");
    expect(signIn).toContain('autoComplete={creating ? "new-password" : "current-password"}');
    expect(signIn).toContain('textContentType={creating ? "newPassword" : "password"}');
    // Only sign-in asks for the current password; sign-up and reset make a new one.
    expect(signIn).toMatch(/signIn: \{[^\n]*password: "current"/);
    expect(signIn).toMatch(/signUp: \{[^\n]*password: "new"/);
    expect(signIn).toMatch(/reset: \{[^\n]*password: "new"/);
    // The e-mail and the e-mailed code take the shared field props.
    expect(signIn).toContain("{...EMAIL_FIELD}");
    expect(signIn).toContain("<CodeField");
    const fields = source("src/kit/ui/fields.tsx");
    expect(fields).toMatch(/EMAIL_FIELD = \{[\s\S]*?autoComplete: "email"[\s\S]*?textContentType: "emailAddress"/);
    expect(fields).toMatch(/CODE_FIELD = \{[\s\S]*?autoComplete: "one-time-code"[\s\S]*?textContentType: "oneTimeCode"/);
  });
});

/** WCAG 2.2 relative luminance of a `#RRGGBB` colour. */
function luminance(hex: string): number {
  const [r, g, b] = (hex.match(/[0-9a-f]{2}/gi) ?? []).map((pair) => {
    const c = Number.parseInt(pair, 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

describe("a person's colour", () => {
  it("is drawn for every colour a person may be given, and its initial reads on it in every family", () => {
    for (const scheme of ["light", "dark"] as const) {
      expect(Object.keys(personColors[scheme]), scheme).toEqual([...PERSON_COLORS]);
      for (const [name, fill] of Object.entries(personColors[scheme])) {
        for (const [family, palette] of Object.entries(PALETTES)) {
          const [light, dark] = [luminance(fill), luminance(palette[scheme].surface)].sort((x, y) => y - x) as [number, number];
          expect((light + 0.05) / (dark + 0.05), `${family} ${scheme} ${name}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });
});
