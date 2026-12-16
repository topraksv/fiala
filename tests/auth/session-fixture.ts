import { photoColumn } from "../../src/kit/data/photos";
import { readSettings, recordDeviceLogin, setAccountFrozen } from "../../src/kit/data/settings";
import type { RowWrite } from "../../src/kit/db/mutations";

/** A photo the device holds and Storage lacks; null where the app keeps none. */
export const keepPhoto: (() => Promise<unknown>) | null = () => photoColumn({ data: "data:image/jpeg;base64,AA", thumb: "data:image/jpeg;base64,AA" });
/** The app's frozen flag, as its parts write it. */
export const frozen = (_owner: string, value: boolean) => setAccountFrozen(value);
/** This device among the account's sign-ins, and the list read back; null where the app keeps none. */
export const logins = { record: recordDeviceLogin, read: readSettings };
/** One of the person's rows: a note kept as a setting stands in for any table, the wipe being the same. */
export const note = (id: string, value: string): RowWrite => ({ table: "settings", row: { id, key: `note.${id}`, value, deletedAt: null } });

/** For the kit's session test: one of this app's rows naming a photo Storage lacks (imported after its mocks). */
export const namePhoto: ((userId: string) => Promise<void>) | null = async (userId) => {
  const { openHousehold, setPhoto } = await import("../../src/data/cabinet");
  const photo = "data:image/jpeg;base64,AA";
  await setPhoto("cabinets", await openHousehold(userId, "Ev"), { data: photo, thumb: photo });
};
