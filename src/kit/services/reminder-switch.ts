import { REMINDERS_KEY } from "../../parts/identity";
import { kv } from "./kv";

export { REMINDERS_KEY };

export async function readRemindersOn(): Promise<boolean> {
  return (await kv.get(REMINDERS_KEY)) === "true";
}

export function saveRemindersOn(on: boolean): Promise<void> {
  return kv.set(REMINDERS_KEY, String(on));
}
