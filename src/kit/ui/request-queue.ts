/**
 * The overlays' queue. `appError` and `appPrompt` await a `resolve` kept in a store: one slot drops the first of
 * two overlapping requests, and its `await` never settles. Here, not in dialog.tsx, which vitest cannot load.
 */

export interface RequestQueue<T> {
  current: T | null;
  /** Oldest first. */
  queue: T[];
}

export function emptyRequestQueue<T>(): RequestQueue<T> {
  return { current: null, queue: [] };
}

export function enqueueRequest<T>(state: RequestQueue<T>, request: T): RequestQueue<T> {
  return state.current == null
    ? { current: request, queue: state.queue }
    : { current: state.current, queue: [...state.queue, request] };
}

export function advanceRequestQueue<T>(state: RequestQueue<T>): RequestQueue<T> {
  return { current: state.queue[0] ?? null, queue: state.queue.slice(1) };
}

interface QueueStore<T> {
  getState: () => RequestQueue<T>;
  setState: (next: RequestQueue<T>) => void;
}

/**
 * Closes `request` only while it is open: a double tap before the re-render would settle the next prompt with this
 * answer. It settles after the store moves on, so a handler opening another request queues behind.
 */
export function closeRequest<T>(store: QueueStore<T>, request: T, settle: (request: T) => void): void {
  if (store.getState().current !== request) return;
  store.setState(advanceRequestQueue(store.getState()));
  settle(request);
}

/** A modal the overlays can be drawn inside: a sheet holds either, a prompt only a dialog above it. */
export interface OpenModal {
  id: number;
  kind: "sheet" | "prompt" | "dialog";
  /** Closed in React and still animating out on the phone. */
  leaving?: boolean;
}

/**
 * Which open modal presents the next overlay of `kind`: the newest that may
 * hold it, `null` for the root, or "wait" while any modal is leaving. iOS
 * presents one modal from a controller at a time, so an overlay drawn beside an
 * open sheet rather than inside it is refused, and one presented while another
 * leaves is stranded on screen, unseen, taking every touch.
 */
export function presenterOf(open: readonly OpenModal[], kind: "prompt" | "dialog"): number | null | "wait" {
  if (open.some((modal) => modal.leaving)) return "wait";
  const holds = kind === "prompt" ? ["sheet"] : ["sheet", "prompt"];
  return open.findLast((modal) => holds.includes(modal.kind))?.id ?? null;
}
