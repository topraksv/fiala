/**
 * The mark's moving parts on a phone: one Reanimated clock on the UI thread
 * drives every stroke, leaf and pen through animated props, so the drawing
 * keeps its frames while the app starts on the JavaScript thread, and React
 * renders the mark once. The web twin is `mark-intro.tsx`, with the same props.
 */

import { type ReactNode, useEffect, useState } from "react";
import Animated, { cancelAnimation, Easing, ReduceMotion, type SharedValue, useAnimatedProps, useSharedValue, withTiming } from "react-native-reanimated";
import Svg, { Defs, G, LinearGradient, Mask, Path, Rect, Stop } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";

import { useReducedMotion } from "./motion";
import { CONCEAL, EASE, REVEAL, type Span, type Stroke, type Wordmark } from "./mark-parts";

/** A running intro; `null` draws the mark at rest. */
export type Intro = { pace: number; clock: SharedValue<number> };

const AnimatedPath = Animated.createAnimatedComponent(Path);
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
    let frame = 0;
    const finish = () => {
      setDone(true);
      if (onDrawn) frame = requestAnimationFrame(onDrawn);
    };
    // Linear: each part eases over its own window, as the kit's timeline does.
    clock.value = withTiming(duration, { duration, easing: Easing.linear, reduceMotion: ReduceMotion.Never }, (finished) => {
      if (finished) scheduleOnRN(finish);
    });
    return () => {
      cancelAnimation(clock);
      cancelAnimationFrame(frame);
    };
  }, [running, ready, duration, onDrawn, clock]);
  return running ? { pace: duration / natural, clock } : null;
}

/** A stroke that traces itself inside a mask, from nothing to whole over `span`. */
export function DrawStroke({ intro: { pace, clock }, stroke, span, cap = "round" }: { intro: Intro; stroke: Stroke; span: Span; cap?: "butt" | "round" }) {
  const { length } = stroke;
  const at = span.at * pace;
  const lasts = span.for * pace;
  const animatedProps = useAnimatedProps(() => ({ strokeDashoffset: length * (1 - through(clock.value, at, lasts)) }));
  return (
    <AnimatedPath
      d={stroke.d}
      fill="none"
      stroke={REVEAL}
      strokeWidth={stroke.width}
      strokeLinecap={cap}
      strokeLinejoin="round"
      strokeDasharray={[length, length]}
      animatedProps={animatedProps}
    />
  );
}

/** What opens from `pivot` over `span`: turned `turn` degrees and at no size, then upright and whole. */
export function Unfold({ intro: { pace, clock }, pivot: [x, y], turn, span, children }: { intro: Intro; pivot: readonly [number, number]; turn: number; span: Span; children: ReactNode }) {
  const at = span.at * pace;
  const lasts = span.for * pace;
  // A transform the native view takes as is: `matrix`, since animated props skip the JavaScript that reads a `transform` string.
  const animatedProps = useAnimatedProps(() => {
    const open = through(clock.value, at, lasts);
    const scale = Math.max(open, 0.001);
    const angle = (turn * (1 - open) * Math.PI) / 180;
    const cos = scale * Math.cos(angle);
    const sin = scale * Math.sin(angle);
    return { matrix: [cos, sin, -sin, cos, 0, 0], opacity: open > 0 ? 1 : 0 };
  });
  return (
    <G transform={`translate(${x} ${y})`}>
      <AnimatedG animatedProps={animatedProps as object}>
        <G transform={`translate(${-x} ${-y})`}>{children}</G>
      </AnimatedG>
    </G>
  );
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
  return (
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
  );
}
