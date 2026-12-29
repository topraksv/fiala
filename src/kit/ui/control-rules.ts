/** What the fields and controls decide, apart from how they draw it: pure, so a test holds each rule. */

import { isEmail } from "../domain/names";
import { budget, motion } from "../../ui/theme";

/** As `isValidNewPassword` in `auth/session.ts` counts it, which would bring the whole session into the component library. */
const PASSWORD_MIN = 8;

/** 0 for nothing typed; 1 for anything the server would refuse, whatever is in it; then a point each for mixed case, a digit, and a symbol or length. */
export function passwordStrength(value: string): 0 | 1 | 2 | 3 | 4 {
  const length = [...value].length;
  if (length === 0) return 0;
  if (length < PASSWORD_MIN) return 1;
  const points = [
    /[a-zçğıöşü]/.test(value) && /[A-ZÇĞİÖŞÜ]/.test(value),
    /\d/.test(value),
    /[^\wçğıöşüÇĞİÖŞÜ]/.test(value) || length >= 12,
  ];
  return (1 + points.filter(Boolean).length) as 1 | 2 | 3 | 4;
}

/** Whether a password is short of what the server takes, which its line says rather than only "weak". */
export function passwordIsShort(value: string): boolean {
  return [...value].length < PASSWORD_MIN;
}

/** An address that reads as finished: the form accepts it, and its last part is a whole ending rather than the "c" of "com". */
export function emailIsWhole(value: string): boolean {
  return isEmail(value) && /\.[a-z]{2,}$/i.test(value.trim());
}

const EMAIL_DOMAINS = ["gmail.com", "hotmail.com", "outlook.com", "icloud.com"] as const;

/** The common domains that could still finish the address: none before its "@", and none once it is whole. */
export function emailDomains(value: string): string[] {
  const typed = value.trim();
  const at = typed.indexOf("@");
  if (at < 0 || emailIsWhole(typed)) return [];
  const started = typed.slice(at + 1).toLowerCase();
  return EMAIL_DOMAINS.filter((domain) => domain.startsWith(started));
}

export function withEmailDomain(value: string, domain: string): string {
  const typed = value.trim();
  return typed.slice(0, typed.indexOf("@") + 1) + domain;
}

/** What a budget's share has reached; `null` while there is room. */
export function budgetLevel(share: number): "warn" | "over" | null {
  return share >= budget.over ? "over" : share >= budget.warn ? "warn" : null;
}

/** The entrance spring sped up or slowed so that it comes to rest in `ms`, its overshoot kept: a spring takes no duration. */
export function springOver(ms: number): { damping: number; stiffness: number; mass: number } {
  const pace = motion.springWindow.entrance / ms;
  const { damping, stiffness, mass } = motion.spring.entrance;
  return { damping: damping * pace, stiffness: stiffness * pace * pace, mass };
}
