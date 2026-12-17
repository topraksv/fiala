/** React's binding over `services/app-lock.ts`, and the navigation's way back from the lock screen. */

import { useEffect, useRef, useSyncExternalStore } from "react";
import { useNavigationContainerRef } from "expo-router";

import { appLock } from "../services/app-lock";

export function useAppLock(ready: boolean, userId: string | null) {
  useEffect(() => appLock.hold(ready, userId), [ready, userId]);
  const locked = useSyncExternalStore(appLock.subscribe, appLock.get);
  // The store learns the user in the effect above: this render's own answer covers the frame before it.
  return { locked: userId ? locked : false, unlock: appLock.unlock };
}

/**
 * Restore the stack after unlock: the lock screen replaces the navigator (native sheets would sit above a drawn
 * cover), and a remount forgets the stack. Mounted before the reminder taps, so a tapped reminder lands on top of the
 * restored stack.
 */
export function useNavigationAcrossLock(locked: boolean | null, navigatorShown: boolean, userId: string | null): void {
  const navigation = useNavigationContainerRef();
  type RootState = NonNullable<ReturnType<typeof navigation.getRootState>>;
  const last = useRef<RootState | null>(null);
  const parked = useRef<RootState | null>(null);

  useEffect(
    () =>
      navigation.addListener("state", (event) => {
        // From SDK 58 the unmount reports a reseeded state, not none; parking happens in the commit that unmounts,
        // before that state arrives.
        if (event.data.state) last.current = event.data.state as RootState;
      }),
    [navigation],
  );

  useEffect(() => {
    last.current = null;
    parked.current = null;
  }, [userId]);

  useEffect(() => {
    if (locked === true && last.current) parked.current = last.current;
  }, [locked]);

  useEffect(() => {
    if (locked !== false || !navigatorShown || !parked.current || !navigation.isReady()) return;
    const root = navigation.getRootState();
    const state = parked.current;
    parked.current = null;
    // SDK 58's container ref has no `resetRoot`; a reset keyed to the root navigator replaces its whole tree.
    if (root) navigation.reset({ ...state, key: root.key });
  }, [locked, navigatorShown, navigation]);
}
