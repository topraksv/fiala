// The web's stand-in: `expo-notifications` schedules on phones only, and never reaches the web entry.

import type { REMINDER_PARTS } from "../../parts/reminder-parts";

/** `data` is the app's own, read back by `REMINDER_PARTS.route`, so a notice already on a phone still opens. */
export interface Notice {
  title: string;
  body: string;
  data: Record<string, unknown>;
}

export type Route = NonNullable<ReturnType<(typeof REMINDER_PARTS)["route"]>>;

export const remindersAvailable = false;

export async function enableReminders(_me: string | null): Promise<boolean> {
  return false;
}

export async function disableReminders(): Promise<void> {}

export async function replanReminders(_me: string | null): Promise<void> {}

export async function cancelReminders(): Promise<void> {}

export const savePrivacy = (_hidden: boolean, save: () => Promise<void>): Promise<void> => save();

export async function remindersAllowed(): Promise<boolean> {
  return false;
}

export async function notifyNow(_notices: readonly Notice[]): Promise<void> {}

export function followReminderTaps(_open: (route: Route) => void): () => void {
  return () => {};
}
