/**
 * The name the others in what a person shares see, kept in their settings. A member row keeps the name it was made
 * with, so a correction that stopped at the setting would never reach the others: `rows` is the app's own answer to
 * which rows wear the name. The server lets a person change only their own.
 */

import { nameFrom } from "../domain/names";
import { findRow, writeRows, type RowWrite } from "../db/mutations";
import { settingId, settingWrite, type Setting } from "./settings";

const MEMBER_NAME = "member_name";

type Wearing = (name: string) => Promise<RowWrite[]>;

/** The name this person joins and invites under, once they have given one. */
export function memberNameOf(all: readonly Setting[]): string | null {
  const value = all.find(({ key }) => key === MEMBER_NAME)?.value;
  return value == null ? null : (JSON.parse(value) as string);
}

export async function writeMemberName(input: string, rows: Wearing): Promise<void> {
  const name = nameFrom(input);
  if (name == null) throw new Error("A member needs a name");
  await writeRows(async () => [...(await settingWrite(MEMBER_NAME, name)), ...(await rows(name))]);
}

/**
 * After a pull, the person's rows are brought to the name the setting
 * holds. A row the server made meanwhile — the owner's, by sharing, or a join
 * on another device — arrives with the old name, and a device behind on a
 * rename sends the old name back with its next edit, since an edit
 * sends the whole row. Sending the edited column alone was rejected: the outbox keeps
 * only a row's newest event, which would drop an earlier edit's columns.
 */
export const keepName = (rows: Wearing) =>
  writeRows(async () => {
    const there = await findRow("settings", await settingId(MEMBER_NAME));
    return there && there.deleted_at == null ? rows(JSON.parse(String(there.value)) as string) : [];
  });
