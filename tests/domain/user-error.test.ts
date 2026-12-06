/** The engine/user message boundary: authored text survives, anything else becomes the caller's message. */

import { describe, expect, it } from "vitest";
import { UserFacingError, userMessage } from "../../src/kit/domain/user-error";

// Stand-ins for `tr` strings: what matters is which of them comes back.
const TOO_LARGE = "Yedek dosyası çok büyük.";
const FILE_TOO_LARGE = "Dosya çok büyük.";
const INVALID = "Bu bir yedek dosyası değil.";
const SAVE_FAILED = "Kaydedilemedi.";
const REQUEST_FAILED = "İstek tamamlanamadı.";

describe("userMessage", () => {
  it("passes an authored user-facing message through", () => {
    const authored = new UserFacingError(TOO_LARGE);
    expect(authored.name).toBe("UserFacingError");
    expect(userMessage(authored, SAVE_FAILED))
      .toBe(TOO_LARGE);
    expect(userMessage(new UserFacingError(FILE_TOO_LARGE), REQUEST_FAILED))
      .toBe(FILE_TOO_LARGE);
  });

  it("replaces an engine error with the caller's own message", () => {
    for (const raw of [
      new Error("Invalid opening balance month"),
      new Error("Onboarding requires exactly one self person"),
      new Error("SQLITE_CONSTRAINT: UNIQUE constraint failed: transactions.id"),
      new TypeError("Cannot read properties of undefined (reading 'id')"),
    ]) {
      expect(userMessage(raw, SAVE_FAILED)).toBe(SAVE_FAILED);
    }
  });

  it("replaces a non-Error rejection", () => {
    expect(userMessage("boom", REQUEST_FAILED)).toBe(REQUEST_FAILED);
    expect(userMessage(undefined, REQUEST_FAILED)).toBe(REQUEST_FAILED);
    expect(userMessage({ message: TOO_LARGE }, REQUEST_FAILED))
      .toBe(REQUEST_FAILED);
  });

  it("accepts a marked error that lost its prototype across a module boundary", () => {
    // A dynamically imported validator (XLSX, backup parsing) can hand back an
    // Error whose prototype chain no longer matches this realm's class.
    const detached = new Error(INVALID);
    detached.name = "UserFacingError";
    expect(userMessage(detached, SAVE_FAILED)).toBe(INVALID);
  });

  it("never returns an empty message", () => {
    const blank = new Error("   ");
    blank.name = "UserFacingError";
    expect(userMessage(blank, SAVE_FAILED)).toBe(SAVE_FAILED);
    expect(userMessage(new UserFacingError(""), SAVE_FAILED), "an authored one with nothing in it").toBe(SAVE_FAILED);
  });
});
