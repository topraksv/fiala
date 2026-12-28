/**
 * The undo bars that wait behind one another, each with its own time. Pure, and given the clock, so a test holds
 * the order, the time left and who makes room; `undo.tsx` draws them and keeps the one timer.
 */

import { undoBar } from "../../ui/theme";

export interface StackedBar {
  id: number;
  /** Milliseconds it still had at the stack's `at`; `null` while its work runs, which no clock ends. */
  left: number | null;
}

export interface UndoStack<T extends StackedBar> {
  /** Newest first. */
  bars: readonly T[];
  /** The moment every `left` was true. */
  at: number;
  /** Under a pointer or a finger: nobody's time runs. */
  held: boolean;
}

export const NO_BARS: UndoStack<never> = { bars: [], at: 0, held: false };

/** Whether a restore held. It is awaited to its end, so one that fails late is still a failed one. */
export async function restored(undo: () => Promise<unknown>): Promise<boolean> {
  try {
    await undo();
    return true;
  } catch {
    return false;
  }
}

/** A stack that emptied while it was held is held by nobody. */
const of = <T extends StackedBar>(bars: readonly T[], at: number, held: boolean): UndoStack<T> => ({ bars, at, held: held && bars.length > 0 });

/** Brought to `now`: every running time is shorter by what passed, and the bars that ran out are gone. */
export function tickStack<T extends StackedBar>({ bars, at, held }: UndoStack<T>, now: number): UndoStack<T> {
  if (held) return { bars, at: now, held };
  const aged = bars.map((bar) => (bar.left == null ? bar : { ...bar, left: bar.left - (now - at) }));
  return of(aged.filter((bar) => bar.left == null || bar.left > 0), now, held);
}

/** At the cap the oldest bar makes room, and one whose work still runs only when there is no other: its outcome is not known yet. */
export function pushBar<T extends StackedBar>(stack: UndoStack<T>, bar: T, now: number): UndoStack<T> {
  const { bars, held } = tickStack(stack, now);
  if (bars.length < undoBar.stack.max) return of([bar, ...bars], now, held);
  const leaves = bars.findLast((old) => old.left != null) ?? bars.at(-1);
  return of([bar, ...bars.filter((old) => old !== leaves)], now, held);
}

export function holdStack<T extends StackedBar>(stack: UndoStack<T>, held: boolean, now: number): UndoStack<T> {
  const { bars } = tickStack(stack, now);
  return of(bars, now, held);
}

export function dropBar<T extends StackedBar>(stack: UndoStack<T>, id: number, now: number): UndoStack<T> {
  const { bars, held } = tickStack(stack, now);
  return of(bars.filter((bar) => bar.id !== id), now, held);
}

/** Changes a bar where it stands. One that has gone stays gone: an answer must not reach whoever is here by then. */
export function settleBar<T extends StackedBar>(stack: UndoStack<T>, id: number, change: Partial<Omit<T, "id">>, now: number): UndoStack<T> {
  const { bars, held } = tickStack(stack, now);
  return of(bars.map((bar) => (bar.id === id ? { ...bar, ...change } : bar)), now, held);
}

/** How long until the next bar leaves by itself; `null` while none will. */
export function nextLeave<T extends StackedBar>({ bars, held }: UndoStack<T>): number | null {
  const times = bars.flatMap((bar) => bar.left ?? []);
  return held || times.length === 0 ? null : Math.min(...times);
}
