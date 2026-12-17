/** The account's shared rules: Auth's errors in Turkish, `supabase/config.toml`. */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { friendlyAuthError } from "../../src/kit/auth/auth-errors";
import { tr } from "../../src/i18n/tr";

describe("Auth's errors, in Turkish", () => {
  it("gives each family its own sentence", () => {
    expect(friendlyAuthError("Invalid login credentials")).toBe(tr.auth.errInvalidCredentials);
    expect(friendlyAuthError("User already registered")).toBe(tr.auth.errUserExists);
    expect(friendlyAuthError("Request rate limit reached")).toBe(tr.auth.errRateLimit);
    // GoTrue's per-address throttle, measured: no "rate limit" in the words.
    expect(friendlyAuthError("For security purposes, you can only request this after 41 seconds.")).toBe(tr.auth.errRateLimit);
    expect(friendlyAuthError("TypeError: Network request failed")).toBe(tr.auth.errNetwork);
    expect(friendlyAuthError("Failed to fetch")).toBe(tr.auth.errNetwork);
    expect(friendlyAuthError("Password should be at least 8 characters")).toBe(tr.auth.errWeakPassword);
    expect(friendlyAuthError("Email not confirmed")).toBe(tr.auth.errEmailNotConfirmed);
    expect(friendlyAuthError("Email address not authorized")).toBe(tr.auth.errEmailDelivery);
    expect(friendlyAuthError("Error sending recovery email")).toBe(tr.auth.errEmailDelivery);
    // Auth's answer when SMTP refuses a sign-up.
    expect(friendlyAuthError("Error sending confirmation email")).toBe(tr.auth.errEmailDelivery);
    expect(friendlyAuthError("Error sending email change email")).toBe(tr.auth.errEmailDelivery);
    expect(friendlyAuthError("Unable to validate email address: invalid format")).toBe(tr.auth.errInvalidEmail);
  });

  it("names an ended session and a server failure rather than falling back", () => {
    expect(friendlyAuthError("Invalid Refresh Token: Refresh Token Not Found")).toBe(tr.auth.errSessionExpired);
    expect(friendlyAuthError("JWT expired")).toBe(tr.auth.errSessionExpired);
    // Auth's same-password refusal says "password should be", which the
    // weak-password rule would otherwise claim.
    expect(friendlyAuthError("New password should be different from the old password.")).toBe(tr.auth.errSamePassword);
    expect(friendlyAuthError("same_password")).toBe(tr.auth.errSamePassword);
    expect(friendlyAuthError("Internal Server Error")).toBe(tr.auth.errService);
    expect(friendlyAuthError("Error 503: Service Unavailable")).toBe(tr.auth.errService);
    expect(friendlyAuthError("something unexpected")).toBe(tr.auth.errGeneric);
  });
});

describe("the server's account settings", () => {
  const config = readFileSync(join(import.meta.dirname, "../../supabase/config.toml"), "utf8");

  it("asks for a strong password, the current one to change it, a confirmed address and both of a change", () => {
    expect(config).toMatch(/^double_confirm_changes = true$/m);
    expect(config).toMatch(/^additional_redirect_urls = \[\]$/m);
    expect(config).toMatch(/^minimum_password_length = 8$/m);
    expect(config).toMatch(/^secure_password_change = true$/m);
    expect(config).toMatch(/\[auth\.email\][\s\S]*?^enable_confirmations = true$/m);
  });

  // A code, not a link: nothing a mail scanner fetches can spend it, and it
  // works on whichever device reads the mail.
  it("mails each code for five minutes, from a template with no link, built to pass spam filters", () => {
    expect(config).toMatch(/^otp_expiry = 300$/m);
    for (const [kind, subject] of [["confirmation", "hesabını onayla"], ["recovery", "şifre yenileme kodun"], ["email_change", "e-posta adresi değişikliği"]]) {
      expect(config).toContain(`[auth.email.template.${kind}]\nsubject = "Fiala ${subject}"\ncontent_path = "./supabase/templates/${kind}.html"\n`);
      const template = readFileSync(join(import.meta.dirname, `../../supabase/templates/${kind}.html`), "utf8");
      // An address change names both addresses, so the old one sees where its account is going.
      for (const field of kind === "email_change" ? ["{{ .Email }}", "{{ .NewEmail }}"] : []) expect(template).toContain(field);
      expect(template).toContain("{{ .Token }}");
      expect(template).not.toMatch(/href=|<img|TokenHash|ConfirmationURL|&#(8199|65279|847);/);
      // A template copied from a sister app keeps its name: only this app's may appear.
      for (const other of ["Gital", "Fiala", "Helix"].filter((name) => name !== "Fiala")) expect(template).not.toContain(other);
    }
  });
});
