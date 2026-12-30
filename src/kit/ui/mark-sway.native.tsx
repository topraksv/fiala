/**
 * How a mark beside words waits and answers, on a phone: one Reanimated clock on the UI thread turns layers that are
 * drawn once. The twin is `mark-sway.tsx`, with the same props.
 */

import { type ReactNode, useEffect } from "react";
import { StyleSheet } from "react-native";
import Animated, { cancelAnimation, Easing, interpolate, ReduceMotion, type SharedValue, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";

import type { Stem } from "./mark-parts";
import { markSway } from "../../ui/theme";

/** `phase` goes round once a sway, there and back; `answered` goes from 0 to 1 as it answers. */
export type Sway = { phase: SharedValue<number>; answered: SharedValue<number> };

const { ms, lag, leaf, rock, answer } = markSway;
const ROUND = 2 * Math.PI;
const TURN = { duration: ms * 2, easing: Easing.linear, reduceMotion: ReduceMotion.Never };
const BEHIND = (lag / TURN.duration) * ROUND;
const STEPS = [0, 0.3, 0.66, 1];

export function useSway(lives: boolean, moment: number): Sway {
  const phase = useSharedValue(0);
  const answered = useSharedValue(1);
  useEffect(() => {
    if (!lives) return;
    const from = phase.value % ROUND;
    phase.value = from;
    phase.value = withRepeat(withTiming(from + ROUND, TURN), -1, false, undefined, ReduceMotion.Never);
    return () => cancelAnimation(phase);
  }, [lives, phase]);
  useEffect(() => {
    if (!moment) return;
    answered.value = 0;
    answered.value = withTiming(1, { duration: answer.ms, easing: Easing.inOut(Easing.quad), reduceMotion: ReduceMotion.Never });
  }, [moment, answered]);
  return { phase, answered };
}

/** A leaf on its stem, each a little behind the one before it. */
export function Leaf({ sway: { phase, answered }, index, stem: { pivot: [x, y], turn }, children }: { sway: Sway; index: number; stem: Stem; children: ReactNode }) {
  const way = turn || 1;
  const style = useAnimatedStyle(() => ({
    transform: [
      { rotate: `${way * (leaf * Math.sin(phase.value + index * BEHIND) + interpolate(answered.value, STEPS, [0, answer.turn, answer.back, 0]))}deg` },
      { scale: interpolate(answered.value, STEPS, [1, answer.fold, answer.swell, 1]) },
    ],
  }));
  return <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: [x, y, 0] }, style]}>{children}</Animated.View>;
}

/** The whole mark on the point it hangs from; a mark that hangs from nothing only answers with its leaves. */
export function Rock({ sway, pivot, children }: { sway: Sway; pivot?: readonly [number, number]; children: ReactNode }) {
  return pivot ? <Hung sway={sway} pivot={pivot}>{children}</Hung> : children;
}

function Hung({ sway: { phase, answered }, pivot, children }: { sway: Sway; pivot: readonly [number, number]; children: ReactNode }) {
  const style = useAnimatedStyle(() => ({
    transform: [
      { rotate: `${rock * Math.sin(phase.value)}deg` },
      { scaleX: interpolate(answered.value, STEPS, [1, answer.wide, answer.low, 1]) },
      { scaleY: interpolate(answered.value, STEPS, [1, answer.low, answer.wide, 1]) },
    ],
  }));
  return <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: [...pivot, 0] }, style]}>{children}</Animated.View>;
}
