/**
 * The KVKK notice, held to what makes it real: it can be reached from every
 * screen that collects something, before an account exists, and it names
 * every party the code sends data to. The rest is prose, reviewed by reading.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { tr } from "../../src/i18n/tr";
import { LEGAL } from "./legal-fixture";

const root = join(import.meta.dirname, "..", "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

describe("the privacy notice", () => {
  it("names a controller and a channel, with no placeholder left in either", () => {
    expect(tr.legal.controllerName.trim().length).toBeGreaterThan(3);
    expect(tr.legal.contactEmail).toMatch(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);
    for (const value of [tr.legal.controllerName, tr.legal.contactEmail]) expect(value).not.toMatch(/TODO|TBD|example\.com|placeholder/i);
  });

  it("is reachable from sign-up, from feedback and from Ayarlar", () => {
    for (const file of ["src/app/feedback.tsx", "src/kit/ui/settings-page.tsx"]) expect(read(file), file).toContain('"/privacy"');
    // Sign-up opens it over the form: a push would cost what was typed.
    expect(read("src/app/(auth)/sign-in.tsx")).toContain("<LegalNoticeSheet");
  });

  it("opens before an account exists", () => {
    const layout = read("src/app/_layout.tsx");
    const screen = layout.indexOf('<Stack.Screen name="privacy" />');
    expect(screen).toBeGreaterThan(-1);
    expect(layout.lastIndexOf("</Stack.Protected>", screen)).toBeGreaterThan(layout.lastIndexOf("<Stack.Protected", screen));
  });

  it("is one body in two frames, so the copy read before consent is the copy Ayarlar shows", () => {
    for (const file of ["src/app/privacy.tsx", "src/kit/ui/legal-notice.tsx"]) expect(read(file), file).toContain("<LegalNoticeBody");
    expect(read("src/app/privacy.tsx").replace("tr.legal.title", ""), "the frame names the page and writes nothing else").not.toContain("tr.legal.");
  });

  it("holds sign-up until the notice is accepted at its end, and says why on the form", () => {
    const signIn = read("src/app/(auth)/sign-in.tsx");
    expect(signIn).toContain("tr.legal.signUpNotice");
    expect(signIn).toContain("<LegalConsentControl");
    // Consent belongs to the attempt: the form holds it, and a mode switch drops it.
    expect(signIn).toMatch(/useState\(false\)[\s\S]*consented/);
    expect(read("src/kit/auth/session.ts")).not.toMatch(/consented/);
    const notice = read("src/kit/ui/legal-notice.tsx");
    expect(notice.indexOf("tr.legal.consentLabel")).toBeGreaterThan(notice.indexOf("<LegalNoticeBody />"));
    expect(tr.legal.signUpNotice).toMatch(/hesap oluşturduğunda/i);
  });

  it("letters the Article 11 rights as the statute does", () => {
    expect(read("src/kit/ui/legal-notice.tsx")).toContain('["a", "b", "c", "ç", "d", "e", "f", "g"]');
    expect(tr.legal.rights).toHaveLength(8);
  });

  it("names every party the code sends data to, and where the store is", () => {
    const hosts = new Set<string>();
    for (const file of [...LEGAL.scanned, "src/kit/domain/web-security.ts"]) {
      for (const [, host] of read(file).matchAll(/https:\/\/([A-Za-z0-9.-]+\.[a-z]{2,})/g)) hosts.add(host!);
    }
    expect([...hosts].sort(), "a host the notice does not name, or one it names that the code no longer reaches").toEqual(Object.keys(LEGAL.disclosedAs).sort());
    const transfers = tr.legal.transfers.join(" ");
    for (const name of [...Object.values(LEGAL.disclosedAs), "Supabase", "Gmail", "Expo"]) expect(transfers).toContain(name);
    for (const named of [/Frankfurt/, ...LEGAL.transfers]) expect(transfers).toMatch(named);
  });

  it("gives every store an end", () => {
    const retention = tr.legal.retention.join(" ");
    for (const store of [/[Cc]ihaz/, /[Bb]ulut/, /[Gg]eri bildirim/, ...LEGAL.retention]) expect(retention).toMatch(store);
  });

  it("carries every item Article 10 enumerates, numbered in order", () => {
    const titles = [
      tr.legal.controllerTitle,
      tr.legal.collectedTitle,
      tr.legal.methodTitle,
      tr.legal.purposeTitle,
      tr.legal.transferTitle,
      tr.legal.retentionTitle,
      tr.legal.rightsTitle,
      tr.legal.selfServiceTitle,
      tr.legal.contactTitle,
    ];
    expect(titles.map((title) => title.split(".")[0])).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9"]);
    for (const purpose of tr.legal.purposes) expect(purpose).toMatch(LEGAL.basis);
    expect(tr.legal.methodBody).toMatch(/doğrudan sizden/);
    expect(tr.legal.transferNote).toMatch(/m\. 9/);
    expect(tr.legal.contactBody(tr.legal.contactEmail)).toMatch(/Kişisel Verileri Koruma Kurulu/);
  });
});

/**
 * Apple's declaration and the KVKK notice are
 * one set of facts in two files, the pair that drifts: a new collection lands
 * in one and the other becomes a false statement.
 */
describe("the privacy manifest", () => {
  const manifest = JSON.parse(read("app.json")).expo.ios.privacyManifests;

  it("declares no tracking, as an app with no analytics", () => {
    expect(manifest.NSPrivacyTracking).toBe(false);
    expect(manifest.NSPrivacyTrackingDomains).toEqual([]);
  });

  it("marks every collected type as linked, never tracking, for the app's own use", () => {
    // Every synced row carries the account id, so "not linked" would be false.
    for (const entry of manifest.NSPrivacyCollectedDataTypes) {
      expect(entry.NSPrivacyCollectedDataTypeLinked, entry.NSPrivacyCollectedDataType).toBe(true);
      expect(entry.NSPrivacyCollectedDataTypeTracking, entry.NSPrivacyCollectedDataType).toBe(false);
      expect(entry.NSPrivacyCollectedDataTypePurposes).toEqual(["NSPrivacyCollectedDataTypePurposeAppFunctionality"]);
    }
  });

  it("declares the same collection the notice describes", () => {
    const declared = new Set<string>(manifest.NSPrivacyCollectedDataTypes.map((e: { NSPrivacyCollectedDataType: string }) => e.NSPrivacyCollectedDataType));
    const notice = tr.legal.collected.join(" ");
    const rows = [
      ["NSPrivacyCollectedDataTypeEmailAddress", /E-posta adresiniz/],
      ["NSPrivacyCollectedDataTypeCustomerSupport", /[Gg]eri bildirim/],
      ...LEGAL.collected,
    ] as const;
    for (const [type, described] of rows) {
      expect(declared.has(type), `${type} must be declared to Apple`).toBe(true);
      expect(notice, `${type} must also be described in the notice`).toMatch(described);
    }
    expect(declared.size, "a type declared to Apple and not in Turkish would slip past the rows above").toBe(rows.length);
  });

  it("declares only the required-reason API the app's own binary drives", () => {
    // The bundled libraries that touch these APIs ship their own manifests;
    // SQLite stats the database file and `expo-sqlite` carries none.
    expect(manifest.NSPrivacyAccessedAPITypes).toEqual([
      { NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategoryFileTimestamp", NSPrivacyAccessedAPITypeReasons: ["C617.1"] },
    ]);
  });
});
