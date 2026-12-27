/** What only Fiala's notice holds: health consent apart from it, and Yardım's licence list. */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { tr } from "../../src/i18n/tr";
import { OPEN_SOURCE } from "../../src/ui/open-source";

const root = join(import.meta.dirname, "..", "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

describe("health consent", () => {
  it("asks for health data apart from the notice, before the first box or document is written, and says how to take it back", () => {
    const forms = [["add-box", "await addPackage("], ["add-document", "await addDocument("], ["dose-plan", "await addDosePlan("]] as const;
    for (const [form, write] of forms) {
      const source = read(`src/app/${form}.tsx`);
      expect(source.indexOf("await askHealthConsent()"), form).toBeGreaterThan(-1);
      expect(source.indexOf("await askHealthConsent()"), form).toBeLessThan(source.indexOf(write));
    }
    // A member let into a household changes its records without having added one.
    expect(read("src/ui/named-choices.tsx")).toMatch(/function record\([^\n]*\n\s*try \{\n\s*if \(await askHealthConsent\(\)\) await write\(\);/);
    for (const screen of ["box/[id]", "document/[id]", "product/[id]"]) expect(read(`src/app/${screen}.tsx`), screen).toMatch(/await record\(\(?async |await record\(\(\) =>/);
    expect(read("src/ui/named-choices.tsx")).toMatch(/if \(!\(await appConfirm\(tr\.addBox\.consentTitle[^\n]*return false;\n\s*await giveHealthConsent\(\);/);
    expect(tr.legal.purposes.find((purpose) => /sağlık verisi/.test(purpose))).toMatch(/KVKK m\. 6/);
    expect(tr.legal.selfService.join(" ")).toMatch(/rızayı geri almak[\s\S]*Verileri Sıfırla → Dolap/);
    expect(tr.addBox.consentBody).toMatch(/Verileri Sıfırla → Dolap/);
  });
});

describe("Yardım's licence list", () => {
  it("names every dependency under the licence its package declares", () => {
    const named = Object.entries(OPEN_SOURCE).flatMap(([licence, names]) => names.map((name) => [name, licence] as const));
    expect(named.map(([name]) => name).sort()).toEqual(Object.keys(JSON.parse(read("package.json")).dependencies).sort());
    for (const [name, licence] of named) expect(JSON.parse(read(`node_modules/${name}/package.json`)).license, name).toBe(licence);
  });
});
