/**
 * The root layout's parts that are Fiala's own (the layout is the kit's,
 * `src/app/_layout.tsx`): the device lock, the signed-in routes, what a person
 * shares, and what runs beside the routes once signed in.
 */

import { useEffect, type ReactNode } from "react";
import { AppState, View } from "react-native";
import { router } from "expo-router";
import LockKeyhole from "lucide-react-native/icons/lock-keyhole";

import { useHouseholds } from "../data/hooks";
import { tr } from "../i18n/tr";
import { followReminderTaps, remindersAvailable, replanReminders } from "../kit/services/reminders";
import { useAppLock, useNavigationAcrossLock } from "../kit/ui/app-lock";
import { GestureRoot } from "../kit/ui/row-swipe";
import { Button, EmptyState } from "../ui/components";

export { useNavigationAcrossLock };

/** Rows are swiped, and Durum's cards dragged into order. */
export function RootFrame({ children }: { children: ReactNode }) {
  return <GestureRoot>{children}</GestureRoot>;
}

/** The app lock (`docs/TASKS.md` F1.30). */
export const useDeviceLock = useAppLock;

export function LockScreen({ unlock, background }: { unlock: () => Promise<unknown> | void; background: string }) {
  return (
    <View style={{ flex: 1, backgroundColor: background }}>
      <EmptyState icon={LockKeyhole} title={tr.lock.title} hint={tr.lock.prompt} action={<Button label={tr.lock.button} onPress={() => void unlock()} />} />
    </View>
  );
}

export const SIGNED_IN_ROUTES = [
  "(tabs)",
  "sync-issues",
  "data-privacy",
  "data-reset",
  "account-security",
  "add-box",
  "box/[id]",
  "boxes",
  "documents",
  "add-document",
  "document/[id]",
  "doses",
  "dose-plan",
  "import",
  "product/[id]",
  "names/[table]",
  "household/[id]",
  "invite",
  "households",
  "person/[id]",
  "emergency/[id]",
  "to-buy",
  "to-dispose",
  "history",
  "notices",
  "status-cards",
  "profile",
  "help",
  "medicine/[id]",
  "medicine/compare",
  "pharmacies",
  "pharmacy/[id]",
] as const;

/** The households this person shares with someone else (`docs/TASKS.md` F2.6). */
export function useSharedIds(userId: string): readonly string[] {
  return useHouseholds()
    .households.data.filter((household) => household.members.length > 1 && household.members.some((member) => member.userId === userId))
    .map((household) => household.id);
}

/** Beside the routes while signed in; `open` while nothing is locked and the first screen has drawn. */
export function SignedInHosts({ userId, open }: { userId: string; open: boolean }) {
  return (
    <>
      <ReminderPlanner userId={userId} />
      {open ? <ReminderTaps /> : null}
    </>
  );
}

/** At opening and each time the app leaves the screen, when what it holds may have changed. */
function ReminderPlanner({ userId }: { userId: string }) {
  useEffect(() => {
    if (!remindersAvailable) return;
    const plan = () => void replanReminders(userId).catch(() => {});
    plan();
    const subscription = AppState.addEventListener("change", (state) => state === "background" && plan());
    return () => subscription.remove();
  }, [userId]);
  return null;
}

/** Not while the account is frozen or the app locked: a tap must not open a screen behind the lock. */
function ReminderTaps() {
  useEffect(() => (remindersAvailable ? followReminderTaps((route) => router.push(route)) : undefined), []);
  return null;
}
