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
import type { ReactNode } from "react";
import Animated, { FadeIn, FadeOut, LayoutAnimationConfig, LinearTransition, ReduceMotion } from "react-native-reanimated";

import { motion } from "../../ui/theme";

const slide = () => LinearTransition.duration(motion.standard).reduceMotion(ReduceMotion.System);

export function RowMotion({ children }: { children: ReactNode }) {
  return (
    <Animated.View layout={slide()} exiting={FadeOut.duration(motion.feedback).reduceMotion(ReduceMotion.System)}>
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
