import { describe, expect, it, vi } from "vitest";

import { contentSecurityPolicy, trustedSupabaseOrigin } from "../../src/kit/domain/web-security";

const directive = (policy: string, name: string) => policy.split("; ").find((part) => part.startsWith(`${name} `)) ?? "";

describe("the web build's network boundary", () => {
  it("trusts one HTTPS Supabase project origin, or this machine's local stack, and nothing shaped like either", () => {
    expect(trustedSupabaseOrigin("https://project-ref.supabase.co")).toBe("https://project-ref.supabase.co");
    expect(trustedSupabaseOrigin("https://project-ref.supabase.co/")).toBe("https://project-ref.supabase.co");
    expect(trustedSupabaseOrigin("http://127.0.0.1:54321")).toBe("http://127.0.0.1:54321");
    for (const raw of [
      undefined,
      "",
      "not a url",
      "http://project-ref.supabase.co",
      "https://other.supabase.co/rest/v1",
      "https://supabase.co.attacker.example",
      "https://user@project-ref.supabase.co",
      "https://project-ref.supabase.co:8443",
      "https://project-ref.supabase.co/?next=x",
      "https://project-ref.supabase.co/#x",
      "https://sub.project-ref.supabase.co",
      "https://project-ref.supabase.co.attacker.example",
      "http://127.0.0.1",
      "http://127.0.0.1:54321/rest/v1",
      "http://user@127.0.0.1:54321",
      "http://127.0.0.2:54321",
      "http://localhost:54321",
      "https://127.0.0.1:54321",
    ])
      expect(trustedSupabaseOrigin(raw)).toBeNull();
  });

  it("lets the page reach its project by HTTPS", () => {
    const policy = contentSecurityPolicy("https://project-ref.supabase.co");
    expect(directive(policy, "connect-src")).toBe("connect-src 'self' https://project-ref.supabase.co wss://project-ref.supabase.co");
    expect(directive(contentSecurityPolicy("http://127.0.0.1:54321"), "connect-src"), "the local stack's socket").toBe("connect-src 'self' http://127.0.0.1:54321 ws://127.0.0.1:54321");
  });

  it("says every other source the page may use, in this order", () => {
    expect(contentSecurityPolicy(undefined).split("; ")).toEqual([
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "connect-src 'self'",
      "worker-src 'self' blob:",
      "frame-src 'none'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ]);
  });

  it("lets the dev server alone eval its lazy chunks", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(directive(contentSecurityPolicy(undefined), "script-src")).toBe("script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' 'unsafe-eval'");
    vi.unstubAllEnvs();
  });

  it("reaches nothing but itself when the build has no project", () => {
    expect(directive(contentSecurityPolicy("https://evil.example"), "connect-src")).toBe("connect-src 'self'");
  });
});
