import { describe, expect, it } from "vitest";

import { dropBar, holdStack, NO_BARS, nextLeave, pushBar, restored, settleBar, tickStack, type StackedBar, type UndoStack } from "../../src/kit/ui/undo-stack";
import { undoBar } from "../../src/kit/ui/theme";

interface Bar extends StackedBar {
  says?: string;
}

const HOLD = 6000;
const ids = (stack: UndoStack<Bar>) => stack.bars.map((bar) => bar.id);
const left = (stack: UndoStack<Bar>) => stack.bars.map((bar) => bar.left);
/** Bars pushed in order, each `[id, its hold, when]`. */
const stackOf = (...bars: [id: number, hold: number | null, at: number][]) =>
  bars.reduce<UndoStack<Bar>>((stack, [id, hold, at]) => pushBar(stack, { id, left: hold }, at), NO_BARS);

describe("the undo bar's stack", () => {
  it("puts the newest offer in front, and each keeps its own time", () => {
    const stack = stackOf([1, HOLD, 0], [2, HOLD, 1000], [3, 3600, 2500]);
    expect(ids(stack)).toEqual([3, 2, 1]);
    expect(left(stack)).toEqual([3600, 4500, 3500]);
    expect(nextLeave(stack)).toBe(3500);
    // The oldest of the undo offers leaves first, then the notice a moment later.
    expect(ids(tickStack(stack, 6000))).toEqual([3, 2]);
    expect(ids(tickStack(stack, 6100))).toEqual([2]);
    expect(ids(tickStack(stack, 7000))).toEqual([]);
  });

  it("lets the oldest offer go for a new one past the cap, but not one whose work is still running", () => {
    const full = stackOf([1, null, 0], [2, HOLD, 10], [3, HOLD, 20]);
    expect(full.bars).toHaveLength(undoBar.stack.max);
    expect(ids(pushBar(full, { id: 4, left: HOLD }, 30))).toEqual([4, 3, 1]);
    const running = stackOf([1, null, 0], [2, null, 10], [3, null, 20]);
    expect(ids(pushBar(running, { id: 4, left: HOLD }, 30))).toEqual([4, 3, 2]);
  });

  it("stops every offer's time while it is held, and goes on from where it stood", () => {
    const held = holdStack(stackOf([1, HOLD, 0], [2, HOLD, 1000]), true, 2000);
    expect(left(held)).toEqual([5000, 4000]);
    expect(nextLeave(held)).toBeNull();
    // One that arrives meanwhile waits with the rest.
    const joined = pushBar(held, { id: 3, left: HOLD }, 60_000);
    expect(left(joined)).toEqual([HOLD, 5000, 4000]);
    const released = holdStack(joined, false, 90_000);
    expect(left(released)).toEqual([HOLD, 5000, 4000]);
    expect(nextLeave(released)).toBe(4000);
    expect(left(tickStack(released, 91_000))).toEqual([5000, 4000, 3000]);
  });

  it("gives a running bar no time until its work settles, then its hold from that moment", () => {
    const running = stackOf([1, null, 0], [2, HOLD, 0]);
    expect(ids(tickStack(running, 60_000))).toEqual([1]);
    expect(nextLeave(tickStack(running, 60_000))).toBeNull();
    const settled = settleBar(running, 1, { left: 3600, says: "done" }, 1000);
    expect(ids(settled)).toEqual([2, 1]);
    expect(left(settled)).toEqual([5000, 3600]);
    expect(settled.bars[1]!.says).toBe("done");
  });

  it("does not bring back a bar that has gone, whatever its work answers", () => {
    const stack = dropBar(stackOf([1, null, 0], [2, HOLD, 0]), 1, 500);
    expect(ids(settleBar(stack, 1, { left: HOLD }, 1000))).toEqual([2]);
    expect(left(stack)).toEqual([5500]);
  });

  it("says a restore failed, also one that fails late, and lets no rejection float away", async () => {
    expect(await restored(async () => "back")).toBe(true);
    expect(await restored(() => Promise.reject(new Error("offline")))).toBe(false);
    const late = () => new Promise((_, refuse) => setTimeout(() => refuse(new Error("late")), 5));
    expect(await restored(() => Promise.resolve().then(late))).toBe(false);
  });

  it("counts from now again once a held stack has emptied", () => {
    const emptied = dropBar(holdStack(stackOf([1, HOLD, 0]), true, 100), 1, 200);
    expect(nextLeave(pushBar(emptied, { id: 2, left: HOLD }, 300))).toBe(HOLD);
  });
});
