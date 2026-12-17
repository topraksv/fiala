/**
 * When a sync runs, the same in every app: one run at a time, one more pass
 * for a write made during it, backoff after a failure, one token renewal,
 * and a push-only flush for a sign-out. What a run does between asking the
 * session and reporting is the app's (`SyncSteps`), given by its
 * `src/sync/engine.ts`.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { tr } from "../../i18n/tr";
import { getSqliteAsync } from "../db/client";
import { nowIso, onLocalWrite } from "../db/mutations";
import { SessionEpochCancelledError, type SessionEpochToken } from "./session-epoch";
import { classifyRefreshFailure, completedSyncState, useSyncStatus } from "./status";
import { getSupabase } from "./supabase";
import { rememberRefused, sendPendingPhotos } from "./photos";
import { SessionMismatchError, asideBeforeUpdate, assertActive, assertSessionIs, friendlySyncError, isAuthError, retryAside, sessionEpoch, tryRefreshSession } from "./engine";

type Step = (supabase: SupabaseClient, userId: string, token: SessionEpochToken) => Promise<void>;

export interface SyncSteps {
  /** The outbox up to `ceiling`, in the app's table order; a sign-out's flush runs it too. */
  push: (supabase: SupabaseClient, userId: string, token: SessionEpochToken, ceiling: number) => Promise<void>;
  pull: Step;
  /** After the pull and the aside retry, before the run reports: memberships, settling, photos. */
  settle: Step;
  /** After a sign-out flush's push. */
  flushed?: Step;
  /** The app's per-session state, set when a session opens and let go when it ends. */
  started?: (userId: string) => void;
  stopped?: () => void;
  /** The dead letters that ask the person something, as SQL; every one when absent. */
  asks?: string;
  /** The dead letters a new version sends again unasked, as SQL; every one when absent. */
  retries?: string;
  /** How a dead letter is sent again; `retryDeadLetter` when absent. */
  requeue?: (id: number, userId: string) => Promise<unknown>;
  /** What the status says while a dead letter asks the person something; nothing when absent. */
  attention?: string;
  /** A failed run, for the app's own record and wording; null leaves the wording to the core. */
  failed?: (raw: string) => string | null;
}

export function scheduler(steps: SyncSteps) {
  let rerunRequestedFor: string | null = null;
  let debounceTimer: ReturnType<typeof setTimeout> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let retryAttempt = 0;
  /** The run under way; runs never overlap. */
  let inFlight: Promise<boolean> | null = null;

  function clearScheduledSync(): void {
    clearTimeout(debounceTimer);
    clearTimeout(retryTimer);
    retryAttempt = 0;
    rerunRequestedFor = null;
  }

  async function push(supabase: SupabaseClient, userId: string, token: SessionEpochToken): Promise<void> {
    // A write committed after a parent table was passed would reach the server
    // before its parent and be refused for it, so the push takes only what was
    // queued when it began.
    const ceiling = (await (await getSqliteAsync()).getFirstAsync<{ id: number | null }>("SELECT MAX(id) AS id FROM outbox"))?.id ?? 0;
    await steps.push(supabase, userId, token, ceiling);
    // A photo whose row went up without it — passed over, or retried from
    // "Bekleyen Kayıtlar" — has no outbox event left to carry it. No row waits
    // on it here, so Storage being down does not stop the pull; the photo stays
    // unsent and counted until a later run.
    try {
      await sendPendingPhotos(supabase, token.signal);
    } catch (error) {
      if (error instanceof SessionEpochCancelledError) throw error;
    }
  }

  async function runSync(userId: string, token: SessionEpochToken, allowRefresh: boolean): Promise<boolean> {
    const status = useSyncStatus.getState();
    const supabase = getSupabase();
    // A build with no project syncs nothing: its rows stay on this device.
    if (!supabase) {
      status.set({ state: "unconfigured" });
      return true;
    }
    status.set({ state: "syncing" });
    try {
      // A relaunch empties the marks of refused files; a row's screen rests on them. Before the session is asked, so offline too.
      await rememberRefused();
      await assertSessionIs(supabase, userId);
      const aside = await asideBeforeUpdate(steps.retries);
      await push(supabase, userId, token);
      await steps.pull(supabase, userId, token);
      if (aside) {
        await retryAside(aside, steps.requeue && ((id) => steps.requeue!(id, userId)));
        // Only what was requeued: a write made during this pass waits for the rerun it asked for.
        if (aside.length > 0) await push(supabase, userId, token);
      }
      // A session that ended during the pull gets none of the afterwork: a sign-out is clearing what it would touch.
      assertActive(token);
      await steps.settle(supabase, userId, token);
      assertActive(token);
      const sqlite = await getSqliteAsync();
      const waiting = (await sqlite.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM sync_dead_letters WHERE ${steps.asks ?? "1"}`))!.n;
      retryAttempt = 0;
      const state = completedSyncState(waiting);
      status.set({ state, lastSyncAt: nowIso(), error: (state === "attention" && steps.attention) || null });
      return true;
    } catch (error) {
      return failed(error, supabase, userId, token, allowRefresh);
    }
  }

  /** What a failed run leaves: a renewal and a pass straight away, a sign-in to ask for, or a retry later. */
  async function failed(error: unknown, supabase: SupabaseClient, userId: string, token: SessionEpochToken, allowRefresh: boolean): Promise<false> {
    const status = useSyncStatus.getState();
    if (error instanceof SessionEpochCancelledError || !sessionEpoch.isCurrent(token)) return false;
    if (error instanceof SessionMismatchError) {
      // A retry would meet the same session; a sign-in is what changes it.
      status.set({ state: "error", error: tr.sync.errReauth });
      return false;
    }
    const raw = String(error);
    let message = steps.failed?.(raw) ?? friendlySyncError(raw);
    if (isAuthError(raw)) {
      // Once, then a sign-in: a token refused straight after renewing will be refused again.
      const outcome = allowRefresh ? await tryRefreshSession(supabase).catch(classifyRefreshFailure) : "expired";
      if (!sessionEpoch.isCurrent(token)) return false;
      if (outcome === "refreshed") {
        status.set({ state: "syncing" });
        clearTimeout(retryTimer);
        retryTimer = setTimeout(() => void syncNow(userId, false), 0);
        return false;
      }
      if (outcome === "expired") {
        // Retrying cannot bring back a refresh token that is gone; a sign-in can.
        status.set({ state: "error", error: tr.sync.errReauth });
        return false;
      }
      message = tr.sync.errNetwork;
    }
    status.set({ state: "error", error: message });
    // 5 s, 10 s, 20 s… at most five minutes.
    const delay = Math.min(5000 * 2 ** retryAttempt, 300_000);
    retryAttempt += 1;
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => void syncNow(userId), delay);
    return false;
  }

  /** Open sync for the signed-in account; only `src/kit/auth/session.ts` calls it. The same account's pending sync stays. */
  function startSyncSession(userId: string): void {
    const same = sessionEpoch.capture(userId);
    sessionEpoch.start(userId);
    steps.started?.(userId);
    if (!same) clearScheduledSync();
  }

  /** End the session's sync, or only `userId`'s, and wait until its run has let go of the database. */
  async function stopSyncSession(userId?: string): Promise<void> {
    // A late sign-out of another account leaves this one's sync and timers alone, but still waits for the run.
    if (!userId || sessionEpoch.activeUserId === userId) {
      sessionEpoch.stop();
      steps.stopped?.();
      clearScheduledSync();
    }
    await Promise.allSettled([inFlight]);
  }

  /**
   * Push the outbox and nothing else, for a sign-out: it decides whether
   * anything would be lost, and a pull would fetch pages into a database about
   * to be emptied. A failure leaves the rows in the outbox, which the caller counts.
   */
  async function flushOutbox(userId: string): Promise<void> {
    const token = sessionEpoch.capture(userId);
    const supabase = getSupabase();
    if (!token || !supabase) return;
    try {
      await assertSessionIs(supabase, userId);
      await push(supabase, userId, token);
      await steps.flushed?.(supabase, userId, token);
    } catch {
      // Counted by the caller.
    }
  }

  async function syncNow(userId: string, allowRefresh = true): Promise<boolean> {
    const token = sessionEpoch.capture(userId);
    // A late timer from an account that has signed out must do nothing.
    if (!token) return false;
    if (inFlight) {
      // A write landed while a run was in flight: one more pass after it.
      rerunRequestedFor = userId;
      return inFlight;
    }
    inFlight = runSync(userId, token, allowRefresh);
    try {
      return await inFlight;
    } finally {
      // Released whatever happened: a run left holding it would stop sync for good.
      inFlight = null;
      const requested = rerunRequestedFor;
      rerunRequestedFor = null;
      if (requested) scheduleSync(requested, 250);
    }
  }

  /** A sync soon after a write; the screen never waits on it. */
  function scheduleSync(userId: string, delayMs = 1500): void {
    if (!sessionEpoch.capture(userId)) return;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => void syncNow(userId), delayMs);
  }

  onLocalWrite(() => {
    const userId = sessionEpoch.activeUserId;
    if (userId) scheduleSync(userId);
  });

  return { startSyncSession, stopSyncSession, flushOutbox, syncNow, scheduleSync };
}
