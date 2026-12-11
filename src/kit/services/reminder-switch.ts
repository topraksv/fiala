import { APP } from "../../parts/identity";
import { kv } from "./kv";

/** Spelled as every app wrote it before the kit owned it: another key would silence every phone. */
export const REMINDERS_KEY = `${APP}.reminders.on`;

export async function readRemindersOn(): Promise<boolean> {
  return (await kv.get(REMINDERS_KEY)) === "true";
}

export function saveRemindersOn(on: boolean): Promise<void> {
  return kv.set(REMINDERS_KEY, String(on));
}
