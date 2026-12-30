/**
 * The mark's moving parts on a phone: one Reanimated clock on the UI thread
 * drives every stroke, leaf and pen through animated props, so the drawing
 * keeps its frames while the app starts on the JavaScript thread, and React
 * renders the mark once. The web twin is `mark-intro.tsx`, with the same props.
 */

import { type ReactNode, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { cancelAnimation, Easing, ReduceMotion, type SharedValue, useAnimatedProps, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import Svg, { Defs, G, LinearGradient, Mask, Path, Rect, Stop } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";

import { useReducedMotion } from "./motion";
import { CONCEAL, EASE, REVEAL, type Span, type Stem, useFrameAfter, type Veil, veilBox, type Wordmark } from "./mark-parts";

/** A running intro; `null` draws the mark at rest. */
export type Intro = { pace: number; clock: SharedValue<number> };

const AnimatedG = Animated.createAnimatedComponent(G);

const ease = Easing.bezierFn(...EASE);

/** How far a part is through its window at `elapsed` milliseconds, eased. */
function through(elapsed: number, at: number, length: number): number {
  "worklet";
  return ease(Math.min(1, Math.max(0, (elapsed - at) / length)));
}

/**
 * The intro's clock: `duration` is the whole intro, the kit's timeline
 * (`natural` milliseconds long) stretched evenly to fit. Omitted, under
 * reduced motion, or once it ends, the mark is at rest. It starts when `ready`
 * says the drawing is on screen; `onDrawn` is called a frame after the last
 * one, so the mark at rest is on screen before what waits on it.
 */
export function useIntro({ duration, natural, ready, onDrawn }: { duration?: number; natural: number; ready: boolean; onDrawn?: () => void }): Intro | null {
  const reducedMotion = useReducedMotion();
  const clock = useSharedValue(0);
  const [done, setDone] = useState(false);
  const running = !reducedMotion && duration !== undefined && !done;
  useEffect(() => {
    if (!running || !ready) return;
    const finish = () => setDone(true);
    // Linear: each part eases over its own window, as the kit's timeline does.
    clock.value = withTiming(duration, { duration, easing: Easing.linear, reduceMotion: ReduceMotion.Never }, (finished) => {
      if (finished) scheduleOnRN(finish);
    });
    return () => cancelAnimation(clock);
  }, [running, ready, duration, clock]);
  useFrameAfter(done, onDrawn);
  return running ? { pace: duration / natural, clock } : null;
}

/** A piece drawn once and uncovered over `veil`: the window slides over it, and what is in the window slides back. An `Svg` is drawn anew when a path in it moves, and here none does. */
export function Uncover({ intro, veil, width, height, children }: { intro: Intro | null; veil: Veil; width: number; height: number; children: ReactNode }) {
  const { across, frame, held } = veilBox(width, height, veil.angle);
  const at = veil.at * (intro?.pace ?? 1);
  const lasts = veil.for * (intro?.pace ?? 1);
  const clock = intro?.clock;
  const turn = `${veil.angle}deg`;
  const [pen] = useState(() => Easing.bezierFn(...veil.ease));
  // The clock is named in each: a style follows only what its own function holds, not what a helper of it does.
  const window = useAnimatedStyle(() => ({ transform: [{ rotate: turn }, { translateX: clock ? across * (pen(Math.min(1, Math.max(0, (clock.value - at) / lasts))) - 1) : 0 }] }));
  const back = useAnimatedStyle(() => ({ transform: [{ translateX: clock ? across * (1 - pen(Math.min(1, Math.max(0, (clock.value - at) / lasts)))) : 0 }] }));
  return (
    <Animated.View style={[frame, { overflow: "hidden" }, window]}>
      <Animated.View style={[StyleSheet.absoluteFill, back]}>
        <View style={held}>{children}</View>
      </Animated.View>
    </Animated.View>
  );
}

/** What opens from its stem over `span`: turned and at no size, then upright and whole. */
export function Open({ intro, stem: { pivot: [x, y], turn }, span, children }: { intro: Intro | null; stem: Stem; span: Span; children: ReactNode }) {
  const at = span.at * (intro?.pace ?? 1);
  const lasts = span.for * (intro?.pace ?? 1);
  const clock = intro?.clock;
  const style = useAnimatedStyle(() => {
    const open = clock ? through(clock.value, at, lasts) : 1;
    return { opacity: open > 0 ? 1 : 0, transform: [{ rotate: `${turn * (1 - open)}deg` }, { scale: Math.max(open, 0.001) }] };
  });
  return <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: [x, y, 0] }, style]}>{children}</Animated.View>;
}

/** Moves what it holds `shift` units right over `span`, ending where it was drawn. */
function Pen({ intro: { pace, clock }, span, shift, children }: { intro: Intro; span: Span; shift: number; children: ReactNode }) {
  const at = span.at * pace;
  const lasts = span.for * pace;
  const animatedProps = useAnimatedProps(() => ({ matrix: [1, 0, 0, 1, -shift * (1 - through(clock.value, at, lasts)), 0] }));
  return <AnimatedG animatedProps={animatedProps as object}>{children}</AnimatedG>;
}

/**
 * The name, `cap` high on screen, writing itself left to right under a mask
 * whose soft edge, `edge` of a cap wide, travels with the pen; at rest there
 * is no mask. `id` is unique on the page.
 */
export function WrittenName({ id, intro, span, art, cap, edge, ink }: { id: string; intro: Intro | null; span: Span; art: Wordmark; cap: number; edge: number; ink: string }) {
  const [x, y, width, height] = art.box;
  const scale = cap / art.cap;
  const soft = art.cap * edge;
  const travel = width + soft;
  const shown = { width: width * scale, height: height * scale };
  const clock = intro?.clock;
  const at = span.at * (intro?.pace ?? 1);
  // The mask takes its first place a frame after the name is drawn, which then showed whole for that frame.
  const begun = useAnimatedStyle(() => ({ opacity: clock && clock.value <= at ? 0 : 1 }));
  return (
    <Animated.View style={begun}>
      <Svg width={shown.width} height={shown.height} viewBox={`${x} ${y} ${width} ${height}`}>
        {intro && (
          <Defs>
            <LinearGradient id={`${id}p`} gradientUnits="userSpaceOnUse" x1={x + width} y1={0} x2={x + travel} y2={0}>
              <Stop offset={0} stopColor={REVEAL} />
              <Stop offset={1} stopColor={CONCEAL} />
            </LinearGradient>
            <Mask id={`${id}w`}>
              <Pen intro={intro} span={span} shift={travel}>
                <Rect x={x - travel} y={y} width={travel + travel} height={height} fill={`url(#${id}p)`} />
              </Pen>
            </Mask>
          </Defs>
        )}
        <Path d={art.d} fill={ink} mask={intro ? `url(#${id}w)` : undefined} />
      </Svg>
    </Animated.View>
  );
}
