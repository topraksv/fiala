// Why it is built so: `docs/FAMILY.md` "Reminders are local notifications, planned on the device".

import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
// Named, not through the namespace: eslint-plugin-import cannot follow expo-notifications 58's re-exported enums.
import { AndroidImportance, IosAuthorizationStatus } from "expo-notifications";

import { APP } from "../../parts/identity";
import { REMINDER_PARTS } from "../../parts/reminder-parts";
import type { Notice, Route } from "./reminders";
import { readRemindersOn, saveRemindersOn } from "./reminder-switch";

export const remindersAvailable = true;

const CHANNEL = `${APP}-reminders`;

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

function granted(status: Notifications.NotificationPermissionsStatus): boolean {
  if (Platform.OS !== "ios") return status.granted;
  const ios = status.ios?.status;
  return ios === IosAuthorizationStatus.AUTHORIZED || ios === IosAuthorizationStatus.PROVISIONAL || ios === IosAuthorizationStatus.EPHEMERAL;
}

async function ensureChannel(): Promise<void> {
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync(CHANNEL, { name: REMINDER_PARTS.channel, importance: AndroidImportance.DEFAULT });
}

/** Nothing scheduled and nothing left in the tray: a notice names what the next account on this phone must not read. */
async function clear(): Promise<void> {
  // Both at once: a refused cancel must not leave yesterday's notices readable in the tray.
  await Promise.all([Notifications.cancelAllScheduledNotificationsAsync(), Notifications.dismissAllNotificationsAsync()]);
}

// Planning at start and at every trip to the background can overlap, and a cancel must not land before a plan in
// flight schedules: each waits for the last.
let queue: Promise<void> = Promise.resolve();
const queued = (work: () => Promise<void>) => (queue = queue.catch(() => {}).then(work));

export async function enableReminders(me: string | null): Promise<boolean> {
  await ensureChannel();
  const current = await Notifications.getPermissionsAsync();
  if (!granted(granted(current) ? current : await Notifications.requestPermissionsAsync())) {
    await disableReminders();
    return false;
  }
  await saveRemindersOn(true);
  await replanReminders(me);
  return true;
}

export async function disableReminders(): Promise<void> {
  try {
    await saveRemindersOn(false);
  } finally {
    await cancelReminders();
  }
}

export function replanReminders(me: string | null): Promise<void> {
  return queued(() => replace(me));
}

/** Nothing left to ring or to read, the switch left as it was: a sign-out takes what the reminders name. */
export function cancelReminders(): Promise<void> {
  return queued(clear);
}

/** Queued, so taps land in order and after a plan in flight; hiding clears first, so a refused save shows nothing. */
export function savePrivacy(hidden: boolean, save: () => Promise<void>): Promise<void> {
  return queued(async () => {
    if (hidden) await clear();
    await save();
  });
}

export async function remindersAllowed(): Promise<boolean> {
  return (await readRemindersOn()) && granted(await Notifications.getPermissionsAsync());
}

/** Shown at once, not scheduled, so a replan's cancel never takes it. */
export async function notifyNow(notices: readonly Notice[]): Promise<void> {
  if (notices.length === 0 || !(await remindersAllowed())) return;
  await ensureChannel();
  for (const content of notices) await Notifications.scheduleNotificationAsync({ content, trigger: Platform.OS === "android" ? { channelId: CHANNEL } : null });
}

async function replace(me: string | null): Promise<void> {
  if (!(await remindersAllowed())) return clear();
  await ensureChannel();
  // Planned before anything is cancelled: a failed read keeps yesterday's reminders.
  const next = await REMINDER_PARTS.plan(me);
  await Notifications.cancelAllScheduledNotificationsAsync();
  for (const { at, ...content } of next) {
    await Notifications.scheduleNotificationAsync({
      content,
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, ...(Platform.OS === "android" ? { channelId: CHANNEL } : {}) },
    });
  }
}

// Kept across subscriptions: an app that re-subscribes at every unlock must not replay a tap whose clear failed.
const handled = new Set<string>();

/** A handled launch response is cleared, or every later read replays it, after a sign-in to another account too. */
export function followReminderTaps(open: (route: Route) => void): () => void {
  const take = (response: Notifications.NotificationResponse | null) => {
    if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const key = response.notification.request.identifier;
    const route = REMINDER_PARTS.route(response.notification.request.content.data);
    if (!route || handled.has(key)) return;
    handled.add(key);
    try {
      Notifications.clearLastNotificationResponse();
    } catch {
      // Nothing to clear is no reason to stay where the tap did not mean.
    }
    open(route);
  };
  try {
    take(Notifications.getLastNotificationResponse());
  } catch {
    // An OS that keeps no launch response still delivers the next tap.
  }
  const subscription = Notifications.addNotificationResponseReceivedListener(take);
  return () => subscription.remove();
}
