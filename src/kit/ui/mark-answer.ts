/** The mark on the page answers once when it is touched, and when what was asked for beside it has gone well. */

let times = 0;
const listeners = new Set<() => void>();

export const markAnswers = {
  get: () => times,
  subscribe: (listener: () => void) => (listeners.add(listener), () => void listeners.delete(listener)),
  ask: () => {
    times += 1;
    for (const listener of listeners) listener();
  },
};
