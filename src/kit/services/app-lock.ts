/**
 * The app lock: a phone signed in with the lock on opens behind the device's own face, finger or passcode check,
 * and locks again each time it goes to the background. The web has no such check, so it never locks. React-free,
 * shaped like `kvSwitch`; `ui/app-lock.ts` binds it.
 */

import { AppState, Platform } from "react-native";
import * as LocalAuthentication from "expo-local-authentication";

import { tr } from "../../i18n/tr";
import { LOCK_KEY } from "../../parts/identity";
import { kv } from "./kv";

/**
 * How long a resumed app settles before the authentication sheet is presented: the app-switcher cover is dismissed
 * on the same resume, and presenting into that dismissal is how a prompt goes missing while its promise stays pending.
 */
const PROMPT_SETTLE_MS = 400;

/**
 * How long an unanswered prompt is given after a resume before it is written off. Generous on purpose: too short
 * interrupts a prompt that was answered and asks a second time, since the passcode fallback settles as its screen
 * dismisses, the same moment the resume arrives.
 */
const PROMPT_RECOVERY_MS = 2_500;

/**
 * Whether the OS has a window to present a system prompt into. `inactive` is also iOS's state while its own sheet is
 * up, so refusing there keeps one prompt off another; `unknown`, Android's before its first event, passes.
 */
function canPresentPrompt(): boolean {
  const state = AppState.currentState;
  return state !== "background" && state !== "inactive";
}

function createAppLock() {
  /** Null until the first read: a blank app, never an open one. */
  let locked: boolean | null = null;
  /** Bumped by each `hold`: a read begun under an earlier one has no say once the user changed, so a late one cannot lock a signed-out app. */
  let generation = 0;
  /** Prompt only from the foreground: a backgrounded iOS prompt may never settle, and an identity (not a flag) lets an abandoned prompt be replaced. */
  let prompt: number | null = null;
  let promptSeq = 0;
  /** Last preference read: the SecureStore read on leaving can reject under iOS file protection. */
  let preference: boolean | null = null;
  const listeners = new Set<() => void>();

  const apply = (value: boolean) => {
    const opened = locked !== true && value;
    locked = value;
    listeners.forEach((listener) => listener());
    if (opened) void unlock();
  };

  /**
   * Whether to lock; always resolves. On failure keep the last value, else lock: safe ONLY because the prompt keeps
   * the passcode fallback.
   */
  async function readLock(): Promise<boolean> {
    try {
      const enabled = (await kv.get(LOCK_KEY)) === "true";
      preference = enabled;
      return enabled && Platform.OS !== "web";
    } catch {
      return locked ?? Platform.OS !== "web";
    }
  }
  const load = (token: number) => void readLock().then((value) => token === generation && apply(value));

  /** True when the person passed. */
  async function ask(): Promise<boolean> {
    if (prompt !== null) return false;
    // A prompt asked of a backgrounded app may never settle; the resume handler asks instead.
    if (!canPresentPrompt()) return false;
    const id = (promptSeq += 1);
    prompt = id;
    // Face first, passcode as fallback. Never biometrics-only: a lock on one's own data needs a second key.
    // A failure leaves the button: the next tap asks again.
    const result = await LocalAuthentication.authenticateAsync({ promptMessage: tr.lock.prompt }).catch(() => null);
    // An abandoned prompt does not get to speak: its late "success" would open the app under a sheet still on screen.
    if (prompt !== id) return false;
    prompt = null;
    return result?.success === true;
  }
  function unlock(): Promise<void> {
    return ask().then((passed) => {
      if (passed) apply(false);
    });
  }

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    get: (): boolean | null => locked,
    unlock,
    /** Held while mounted; returns the release. */
    hold(ready: boolean, userId: string | null): () => void {
      const token = (generation += 1);
      if (!userId) {
        // Signed out is never locked, and the next sign-in starts from a read, not from a session ended under the lock.
        // Before ready the session is unknown, and opening there opens a rejected first read.
        if (ready) apply(false);
        return () => {};
      }
      if (ready) load(token);
      if (Platform.OS === "web") return () => {};
      let resume: ReturnType<typeof setTimeout> | null = null;
      const cancelResume = () => {
        if (resume !== null) clearTimeout(resume);
        resume = null;
      };
      const subscription = AppState.addEventListener("change", (state) => {
        if (state === "active") {
          // Also the retry of a read that failed at launch.
          if (locked === null) return load(token);
          if (locked === false) return;
          cancelResume();
          // A prompt still unanswered here was never presented, and needs the longer margin.
          const delay = prompt === null ? PROMPT_SETTLE_MS : PROMPT_RECOVERY_MS;
          resume = setTimeout(() => {
            resume = null;
            if (!canPresentPrompt() || locked !== true) return;
            // Anything unanswered in a foregrounded app was never presented: drop it, so the guard cannot outlive it.
            prompt = null;
            void unlock();
          }, delay);
          return;
        }
        if (state !== "background") return;
        cancelResume();
        const prompting = prompt !== null;
        void kv
          .get(LOCK_KEY)
          .then((value) => {
            preference = value === "true";
          })
          .catch(() => {})
          .finally(() => {
            // The authentication sheet backgrounds the app itself (iOS passcode, Android device credentials):
            // locking then would answer a successful unlock by asking again.
            if (token === generation && preference === true && !prompting) apply(true);
          });
      });
      return () => {
        cancelResume();
        subscription.remove();
      };
    },
  };
}

export const appLock = createAppLock();

/** The name of the device's own lock, asked of the hardware: pure, so the rule is what a test holds. */
export function lockName({ ios, facial, fingerprint }: { ios: boolean; facial: boolean; fingerprint: boolean }): string {
  if (ios) {
    if (facial) return tr.lock.faceId;
    if (fingerprint) return tr.lock.touchId;
    return tr.lock.name;
  }
  if (facial && !fingerprint) return tr.lock.face;
  if (fingerprint) return tr.lock.fingerprint;
  // Neither enrolled, or a sensor this app has no word for: the neutral name is right on every device.
  return tr.lock.name;
}
