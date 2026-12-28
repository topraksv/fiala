/**
 * A part that opens in place (a calculator, a month) may open past the window's edge, and what it was opened for
 * stands at its end. The scroller around it, a page's or a sheet's, brings it into view.
 */
import { createContext, useContext, useEffect, useEffectEvent, type RefObject } from "react";
import type { ScrollViewInstance, ViewInstance } from "react-native";

import { spacing } from "../../ui/theme";
import { isReducedMotion } from "./motion";

/** `room` is what the scroller keeps clear at its end: a floating bar stands over it. */
export const Scroller = createContext<{ view: RefObject<ScrollViewInstance | null>; room: number } | null>(null);

/** Once `part` is on screen the page moves until its end shows, and no further than keeps its top in sight. */
export function useRevealed(part: RefObject<ViewInstance | null>, wanted = true): void {
  const scroller = useContext(Scroller);
  const reveal = useEffectEvent(() => {
    const view = scroller?.view.current;
    const inner = view?.getInnerViewRef();
    const box = part.current?.getBoundingClientRect();
    if (!view || !inner || !box) return;
    const frame = (view as unknown as ViewInstance).getBoundingClientRect();
    const past = box.bottom - (frame.bottom - scroller!.room - spacing.md);
    const above = box.top - frame.top - 2 * spacing.xxl;
    const by = Math.min(past, above);
    if (by <= 0) return;
    const offset = frame.top - (inner as unknown as ViewInstance).getBoundingClientRect().top;
    view.scrollTo({ y: offset + by, animated: !isReducedMotion() });
  });
  useEffect(() => {
    if (!wanted) return;
    // A frame later, when the scroller knows how long its content has become.
    const frame = requestAnimationFrame(() => reveal());
    return () => cancelAnimationFrame(frame);
  }, [wanted]);
}
