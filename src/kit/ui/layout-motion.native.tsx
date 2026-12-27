/**
 * A row that makes room and closes its own gap, and a panel that slides to its
 * new height as a part inside it comes or goes. `LinearTransition` animates the
 * positions the layout pass computes anyway, for the cost of a worklet rather
 * than a re-render; nothing fades in on a panel's first draw.
 *
 * `ReduceMotion.System` is not optional: a Reanimated animation does not ask
 * `useReducedMotion`, so without it these would be the motions that ignore the
 * setting. The `.native` split keeps Reanimated out of the web bundle.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { ViewInstance } from "react-native";
import Animated, { FadeIn, FadeOut, LayoutAnimationConfig, LinearTransition, ReduceMotion, useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";

import { drag, motion, rowBirth } from "../../ui/theme";

const slide = () => LinearTransition.duration(motion.standard).reduceMotion(ReduceMotion.System);

/** The controls whose list has been drawn: a row that mounts with its screen is not born from one, a row that comes later is. */
const drawn = new WeakSet<object>();

/**
 * `bornFrom` is the control that adds rows. Every row of the list takes it, and one that arrives once the list has
 * been drawn grows into its place from that control's centre. The first row of an empty list has nothing drawn
 * before it and is simply there.
 */
export function RowMotion({ children, bornFrom }: { children: ReactNode; bornFrom?: RefObject<ViewInstance | null> }) {
  const [control] = useState(() => (bornFrom && drawn.has(bornFrom) ? bornFrom : null));
  useEffect(() => {
    if (bornFrom) drawn.add(bornFrom);
  }, [bornFrom]);
  return (
    <Animated.View layout={slide()} exiting={FadeOut.duration(motion.feedback).reduceMotion(ReduceMotion.System)} style={control ? { zIndex: drag.layer } : undefined}>
      {control ? <Born from={control}>{children}</Born> : children}
    </Animated.View>
  );
}

/**
 * Its own view rather than an `entering` animation: Reanimated 4 hands one the row's place in its parent as the
 * global one, which says nothing of how far away the control is.
 */
function Born({ from, children }: { from: RefObject<ViewInstance | null>; children: ReactNode }) {
  const row = useRef<ViewInstance>(null);
  const grown = useSharedValue(0);
  const away = useSharedValue({ x: 0, y: 0 });
  useLayoutEffect(() => {
    const here = row.current?.getBoundingClientRect();
    const there = from.current?.getBoundingClientRect();
    if (here && there) away.set({ x: there.left + there.width / 2 - (here.left + here.width / 2), y: there.top + there.height / 2 - (here.top + here.height / 2) });
    grown.set(withSpring(1, { ...motion.spring.entrance, reduceMotion: ReduceMotion.System }));
  }, [from, grown, away]);
  const growing = useAnimatedStyle(() => {
    const rest = 1 - grown.get();
    return {
      opacity: grown.get(),
      transform: [{ translateX: away.get().x * rest }, { translateY: away.get().y * rest }, { scale: rowBirth.from + (1 - rowBirth.from) * grown.get() }],
    };
  });
  return (
    <Animated.View ref={row} style={growing}>
      {children}
    </Animated.View>
  );
}

export function PanelMotion({ children }: { children: ReactNode }) {
  return (
    <LayoutAnimationConfig skipEntering>
      <Animated.View layout={slide()}>{children}</Animated.View>
    </LayoutAnimationConfig>
  );
}

/** A part of a panel: one that `appears` fades in and out, and every part slides to make room. */
export function PanelPart({ children, appears = false }: { children: ReactNode; appears?: boolean }) {
  return (
    <Animated.View
      layout={slide()}
      entering={appears ? FadeIn.duration(motion.standard).reduceMotion(ReduceMotion.System) : undefined}
      exiting={appears ? FadeOut.duration(motion.feedback).reduceMotion(ReduceMotion.System) : undefined}
    >
      {children}
    </Animated.View>
  );
}
