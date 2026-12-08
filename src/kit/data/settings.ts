/** Keys that follow the person to every device: the kit's are a frozen account and each device's last sign-in. */

import { isNull } from "drizzle-orm";
import { settings } from "../../parts/schema";
import { getDb } from "../db/client";
import { deterministicId } from "../db/ids";
import { editRow, findRow, writeRows, type RowWrite } from "../db/mutations";
import { LOGIN_KEY_PREFIX, type DeviceLogin } from "../domain/logins";
import type { LiveResult } from "./live-query";

const ACCOUNT_FROZEN = "account_frozen";

export interface Setting {
  key: string;
  /** JSON, as written. */
  value: string;
}

export function readSettings(): Promise<Setting[]> {
  return getDb().select({ key: settings.key, value: settings.value }).from(settings).where(isNull(settings.deletedAt));
}

/** One row per key on every device; the server keys it by person too. */
export const settingId = (key: string) => deterministicId(`setting:${key}`);

export const isFrozen = (all: readonly Setting[]) => all.some(({ key, value }) => key === ACCOUNT_FROZEN && value === "true");

/** `null` until the device knows, so a frozen account never shows a frame; a failed read opens to say what failed. */
export function frozenFrom({ data, status, updatedAt }: Pick<LiveResult<Setting>, "data" | "status" | "updatedAt">): boolean | null {
  if (updatedAt) return isFrozen(data);
  return status === "error" ? false : null;
}

export async function settingWrite(key: string, json: unknown): Promise<RowWrite[]> {
  const id = await settingId(key);
  const value = JSON.stringify(json);
  const there = await findRow("settings", id);
  return there ? editRow("settings", there, { value, deletedAt: null }) : [{ table: "settings", row: { id, key, value, deletedAt: null } }];
}

export const writeSetting = (key: string, json: unknown) => writeRows(() => settingWrite(key, json));
export const setAccountFrozen = (frozen: boolean) => writeSetting(ACCOUNT_FROZEN, frozen);
export const recordDeviceLogin = (device: string, login: DeviceLogin) => writeSetting(LOGIN_KEY_PREFIX + device, login);
