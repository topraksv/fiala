/** What only Fiala's notice holds: health consent apart from it, and Yardım's licence list. */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { tr } from "../../src/i18n/tr";
import { OPEN_SOURCE } from "../../src/ui/open-source";

const root = join(import.meta.dirname, "..", "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

describe("health consent", () => {
  it("asks for health data apart from the notice, before the first box or document is written, and says how to take it back", () => {
    for (const [file, write] of [["src/app/add-box.tsx", "await addPackage("], ["src/app/add-document.tsx", "await addDocument("]]) {
      const form = read(file!);
      expect(form.indexOf("hasHealthConsent(")).toBeGreaterThan(-1);
      expect(form.indexOf("giveHealthConsent()")).toBeLessThan(form.indexOf(write!));
    }
    expect(tr.legal.purposes.find((purpose) => /sağlık verisi/.test(purpose))).toMatch(/KVKK m\. 6/);
    expect(tr.legal.selfService.join(" ")).toMatch(/rızayı geri almak[\s\S]*Verileri Sıfırla → Dolap/);
    expect(tr.addBox.consentBody).toMatch(/Verileri Sıfırla → Dolap/);
  });
});

describe("Yardım's licence list", () => {
  it("names every dependency under the licence its package declares, and every bundled typeface under the OFL", () => {
    const { "SIL OFL 1.1": fonts, ...packages } = OPEN_SOURCE;
    const named = Object.entries(packages).flatMap(([licence, names]) => names.map((name) => [name, licence] as const));
    expect(named.map(([name]) => name).sort()).toEqual(Object.keys(JSON.parse(read("package.json")).dependencies).sort());
    for (const [name, licence] of named) expect(JSON.parse(read(`node_modules/${name}/package.json`)).license, name).toBe(licence);
    const ofl = readdirSync(join(root, "assets/fonts")).filter((file) => file.endsWith("-OFL.txt"));
    expect(fonts).toHaveLength(ofl.length);
    for (const file of ofl) expect(read(`assets/fonts/${file}`)).toContain("SIL Open Font License, Version 1.1");
  });
});
