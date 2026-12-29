import { describe, expect, it } from "vitest";

import { budgetLevel, emailDomains, emailIsWhole, passwordIsShort, passwordStrength, withEmailDomain } from "../../src/kit/ui/control-rules";

describe("a password's strength", () => {
  it.each([
    ["", 0],
    // Short is weak whatever is in it: the server refuses it.
    ["Aa1!", 1],
    ["abcdefgh", 1],
    ["Abcdefgh", 2],
    ["abcdefg1", 2],
    ["Abcdefg1", 3],
    ["Abcdef1!", 4],
    // Length stands in for a symbol.
    ["abcdefghijkl", 2],
    ["Abcdefghijk1", 4],
    // A Turkish letter is a letter: it makes a mixed case and is no symbol.
    ["ığüşöçığ", 1],
    ["Şifreler", 2],
  ])("reads %j as %i", (password, level) => {
    expect(passwordStrength(password)).toBe(level);
  });

  it("counts characters as the form does, so an emoji is one", () => {
    expect(passwordIsShort("🔒🔒🔒🔒")).toBe(true);
    expect(passwordStrength("🔒🔒🔒🔒")).toBe(1);
    expect(passwordIsShort("abcdefgh")).toBe(false);
  });
});

describe("an e-mail address being typed", () => {
  it("is whole once its last part is an ending of two letters", () => {
    for (const whole of ["ada@example.com", " ada@example.com ", "a.b+c@mail.example.co"]) expect(emailIsWhole(whole), whole).toBe(true);
    for (const partial of ["", "ada", "ada@", "ada@example", "ada@example.c", "a da@example.com"]) expect(emailIsWhole(partial), partial).toBe(false);
  });

  it("is never whole where the form would refuse it", () => {
    expect(emailIsWhole("<ada@example.com")).toBe(false);
  });

  it("offers the domains that fit what follows the @, and none before it or once whole", () => {
    expect(emailDomains("ada")).toEqual([]);
    expect(emailDomains("ada@")).toEqual(["gmail.com", "hotmail.com", "outlook.com", "icloud.com"]);
    expect(emailDomains("ada@G")).toEqual(["gmail.com"]);
    expect(emailDomains("ada@xyz")).toEqual([]);
    expect(emailDomains("ada@gmail.com")).toEqual([]);
  });

  it("is whole with any domain it offers", () => {
    for (const domain of emailDomains("ada@")) expect(emailIsWhole(withEmailDomain("ada@", domain))).toBe(true);
    expect(withEmailDomain(" ada@gm", "gmail.com")).toBe("ada@gmail.com");
  });
});

describe("a budget's level", () => {
  it.each([
    [0, null],
    [0.79, null],
    [0.8, "warn"],
    [0.99, "warn"],
    [1, "over"],
    [1.05, "over"],
  ] as const)("reads %f as %s", (share, level) => {
    expect(budgetLevel(share)).toBe(level);
  });
});
