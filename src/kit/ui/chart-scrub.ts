/** A chart read by a finger moving across it. The caller draws the points and the reading; this says which point is under the finger. */

import { useEffect, useRef, useState, type RefObject } from "react";
import { PanResponder, Platform, type GestureResponderEvent, type ViewProps, type ViewStyle } from "react-native";

import { rowSwipe } from "../../ui/theme";
import { selectionTap } from "./haptics";
import { webKeys } from "./keys";

// The browser scrolls the page by a finger going up or down the chart and leaves the sideways one to it; a mouse selects no text on the way.
const STRIP = { touchAction: "pan-y", userSelect: "none" } as ViewStyle;

type Read = (event: GestureResponderEvent) => void;

/** On a phone the strip takes the gesture only once it goes sideways, so a scroll that starts on the chart is still the page's. A browser is told the same by `touchAction`. */
function useSidewaysPan(read: RefObject<Read>): ViewProps {
  const [pan] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => Platform.OS === "web",
      onMoveShouldSetPanResponder: (_event, { dx, dy }) => Math.abs(dx) > rowSwipe.slop && Math.abs(dx) > Math.abs(dy),
      onPanResponderGrant: (event) => read.current(event),
      onPanResponderMove: (event) => read.current(event),
      onPanResponderTerminationRequest: (_event, { dx, dy }) => Math.abs(dy) > Math.abs(dx),
    }),
  );
  return pan.panHandlers;
}

/**
 * Spread the props onto a plain View laid over the points, the first at its left edge and the last at its right,
 * with the chart's `accessibilityLabel` and an `aria-valuetext` that says the chosen point.
 *
 * A touch reads its point at once: a reading that came only after the finger had travelled would make the first tap
 * look broken.
 */
export function useScrub({ count, index, onIndex }: { count: number; index: number; onIndex: (index: number) => void }): ViewProps {
  const choose = (next: number) => {
    const to = Math.min(Math.max(count - 1, 0), Math.max(0, next));
    if (to === index) return;
    selectionTap();
    onIndex(to);
  };
  const read = useRef<Read>(() => {});
  // The point last read, since a finger can move on before the caller has drawn it.
  const under = useRef(index);
  useEffect(() => {
    under.current = index;
    read.current = ({ currentTarget, nativeEvent: { pageX } }) => {
      if (typeof currentTarget !== "object") return;
      const { left, width } = currentTarget.getBoundingClientRect();
      const at = Math.round(((pageX - left) / Math.max(width, 1)) * (count - 1));
      if (at === under.current) return;
      under.current = at;
      choose(at);
    };
  });
  const handlers = useSidewaysPan(read);
  const step = (by: number) => () => choose(index + by);
  return {
    ...handlers,
    onTouchStart: Platform.OS === "web" ? undefined : (event) => read.current(event),
    accessible: true,
    accessibilityRole: "adjustable",
    "aria-valuemin": 1,
    "aria-valuemax": Math.max(count, 1),
    "aria-valuenow": index + 1,
    accessibilityActions: [{ name: "increment" }, { name: "decrement" }],
    onAccessibilityAction: ({ nativeEvent }) => choose(index + (nativeEvent.actionName === "increment" ? 1 : -1)),
    tabIndex: 0,
    ...webKeys({ ArrowRight: step(1), ArrowUp: step(1), ArrowLeft: step(-1), ArrowDown: step(-1), Home: () => choose(0), End: () => choose(count - 1) }),
    style: STRIP,
  };
}
