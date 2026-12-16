/**
 * What the shared session (`src/kit/auth/session.ts`) does with this app's own parts, beside the photos and the outbox it
 * handles itself: a document's files only this device holds, and which the account keeps in Storage; and the reminder
 * and guide preferences another account must not inherit.
 */
import type { SessionParts } from "../kit/auth/session";
import { recordDeviceLogin, setAccountFrozen } from "../kit/data/settings";
import { cancelReminders } from "../kit/services/reminders";

import { forgetGuide } from "../services/guide";
import { forgetReminderPreferences } from "../services/reminder-preferences";
import { purgeOwnDocuments, unsentDocumentCount } from "../sync/documents";

export const SESSION_PARTS: SessionParts = {
  unsent: [unsentDocumentCount],
  purge: [purgeOwnDocuments],
  forget: [forgetReminderPreferences, forgetGuide],
  close: [cancelReminders],
  erase: [],
  flush: [],
  frozen: (_owner, frozen) => setAccountFrozen(frozen),
  deviceLogin: recordDeviceLogin,
};
