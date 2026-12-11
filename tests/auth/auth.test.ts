import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const read = (path: string) => readFileSync(join(import.meta.dirname, "../..", path), "utf8");

it("inflects the app's name rightly in the e-mail change mail", () => {
  expect(read("supabase/templates/email_change.html")).not.toMatch(/Fiala'(e|i|in|de|den|le)\b/);
});

it("lets a signed-in account delete itself and nothing else", () => {
  const sql = read("supabase/migrations/00000000000001_baseline.sql");
  expect(sql).toMatch(/function definers\.delete_own_account\(\)\s+returns void/);
  expect(sql).toMatch(/security definer\s+set search_path = ''/);
  expect(sql).toMatch(/delete from auth\.users where id = auth\.uid\(\);/);
  expect(sql).toMatch(/revoke all on function public\.delete_own_account\(\) from public, anon, authenticated, service_role;/);
  expect(sql.match(/^grant .*delete_own_account.*$/gm)).toEqual([
    "grant execute on function definers.delete_own_account() to authenticated;",
    "grant execute on function public.delete_own_account() to authenticated;",
  ]);
});
