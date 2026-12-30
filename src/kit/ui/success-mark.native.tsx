/**
 * The success mark on phones, with the web twin's props (`success-mark.tsx`): Reanimated values drive the strokes
 * through animated props, as in `mark-intro.native.tsx`, so every frame is drawn on the UI thread. The strokes are
 * the recorded exception to "transform and opacity only" (FAMILY #70). No Skia: the ground is the app's only canvas.
 */

import { useEffect, useEffectEvent, useState } from "react";
import { View } from "react-native";
import Animated, { cancelAnimation, Easing, ReduceMotion, type SharedValue, useAnimatedProps, useAnimatedStyle, useSharedValue, withDelay, withSequence, withTiming } from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";

import { isReducedMotion } from "./motion";
import type { SuccessMarkProps } from "./success-mark";
import { checkMark, circle, motion, successMark, useTheme } from "../../ui/theme";

const { box, r, ring: ringLength, ringMs, ringStroke, tick: tickLength, tickMs, path, stroke, pulse, particles, dot, shrink, from, to, particleMs } = successMark;
const AnimatedPath = Animated.createAnimatedComponent(Path);
const CENTRE = circle(box);
const DRAWN = ringMs + tickMs;
/** Two half turns from the top: an arc cannot end where it starts. */
const RING = `M${CENTRE} ${CENTRE - r}a${r} ${r} 0 0 1 0 ${2 * r}a${r} ${r} 0 0 1 0 ${-2 * r}`;

/** Read from the token's CSS, never retyped. */
export function curve(css: string) {
  const [x1 = 0, y1 = 0, x2 = 1, y2 = 1] = (css.match(/[\d.]+/g) ?? []).map(Number);
  return Easing.bezier(x1, y1, x2, y2);
}
const PEN = curve(motion.hoverLift.ease);
const OUT = curve(motion.webEase);
const over = (duration: number, easing = PEN) => ({ duration, easing, reduceMotion: ReduceMotion.System });

function Speck({ index, burst, scale, ink }: { index: number; burst: SharedValue<number>; scale: number; ink: string }) {
  const across = dot * scale;
  const angle = (index / particles) * 2 * Math.PI - Math.PI / 2;
  const x = Math.cos(angle) * scale;
  const y = Math.sin(angle) * scale;
  const style = useAnimatedStyle(() => {
    const distance = from + (to - from) * burst.value;
    return { opacity: burst.value > 0 ? 1 - burst.value : 0, transform: [{ translateX: x * distance }, { translateY: y * distance }, { scale: 1 - (1 - shrink) * burst.value }] };
  });
  const place = CENTRE * scale - circle(across);
  return <Animated.View style={[{ position: "absolute", left: place, top: place, width: across, height: across, borderRadius: circle(across), backgroundColor: ink }, style]} />;
}

/** A stroke that traces itself from its start. Unseen until it has: a round cap draws a dot where a stroke of none begins. */
function Trace({ d, length, width, drawn, ink }: { d: string; length: number; width: number; drawn: SharedValue<number>; ink: string }) {
  const animatedProps = useAnimatedProps(() => ({ strokeDashoffset: length * (1 - drawn.value), opacity: drawn.value > 0 ? 1 : 0 }));
  return <AnimatedPath d={d} fill="none" stroke={ink} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={[length, length]} animatedProps={animatedProps} />;
}

export function SuccessMark({ size, onDone, ink: given }: SuccessMarkProps) {
  const { palette } = useTheme();
  const ink = given ?? palette[checkMark.fill];
  // Asked once: a setting changed midway would start the drawing over.
  const [still] = useState(isReducedMotion);
  const shown = useSharedValue(still ? 0 : 1);
  const ring = useSharedValue(still ? 1 : 0);
  const tick = useSharedValue(still ? 1 : 0);
  const swell = useSharedValue(1);
  const burst = useSharedValue(0);
  const done = useEffectEvent(() => onDone?.());
  useEffect(() => {
    const finish = () => done();
    const ended = (finished?: boolean) => {
      "worklet";
      if (finished) scheduleOnRN(finish);
    };
    if (still) {
      // The finished mark only fades in, which is no movement, so the system's setting does not skip it.
      shown.set(withTiming(1, { duration: tickMs, easing: Easing.linear, reduceMotion: ReduceMotion.Never }, ended));
    } else {
      ring.set(withTiming(1, over(ringMs)));
      tick.set(withDelay(ringMs, withTiming(1, over(tickMs)), ReduceMotion.System));
      swell.set(withDelay(DRAWN, withSequence(ReduceMotion.System, withTiming(pulse, over(motion.feedback, OUT)), withTiming(1, over(motion.settle, OUT))), ReduceMotion.System));
      burst.set(withDelay(DRAWN, withTiming(1, over(particleMs, OUT), ended), ReduceMotion.System));
    }
    return () => [shown, ring, tick, swell, burst].forEach(cancelAnimation);
  }, [still, shown, ring, tick, swell, burst]);
  const mark = useAnimatedStyle(() => ({ opacity: shown.value, transform: [{ scale: swell.value }] }));
  const scale = size / box;
  return (
    <View pointerEvents="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: size, height: size }}>
      {still ? null : Array.from({ length: particles }, (_, index) => <Speck key={index} index={index} burst={burst} scale={scale} ink={index % 2 ? ink : palette.success} />)}
      <Animated.View style={mark}>
        <Svg width={size} height={size} viewBox={`0 0 ${box} ${box}`}>
          <Trace d={RING} length={ringLength} width={ringStroke} drawn={ring} ink={ink} />
          <Trace d={path} length={tickLength} width={stroke} drawn={tick} ink={ink} />
        </Svg>
      </Animated.View>
    </View>
  );
}
