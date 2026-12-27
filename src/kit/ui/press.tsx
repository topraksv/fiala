/**
 * A control that shrinks while it is held (`docs/UI.md` section 5): a spring to
 * `motion.press.scale` and back, which a release interrupts midway. The state
 * a Pressable hands its style callback is tracked here instead, because the
 * scale is an Animated value and a style callback's return is not animated.
 * The half of a card that fills it, a row's text, stays a plain Pressable:
 * shrunk, it would open a gap against the card's edge.
 *
 * Where motion is reduced nothing shrinks: a held control dims to
 * `stateOpacity.still`. It wraps almost every control, so what few of them ask
 * for (`light`, `lift`, `wave`) costs the rest no view, animated value or
 * subscription: each is made by the press or the pointer that needs it.
 */

import { useEffect, useState, type ReactNode } from "react";
import { Animated, Easing, Platform, Pressable, StyleSheet, View, type GestureResponderEvent, type PressableProps, type PressableStateCallbackType, type StyleProp, type ViewStyle } from "react-native";

import { useReduceTransparency } from "./glass-state";
import { pressGround } from "./ground-state";
import { alphaHex } from "./interaction";
import { curve, isReducedMotion } from "./motion";
import { circle, motion, shine, stateOpacity, useTheme } from "../../ui/theme";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type State = PressableStateCallbackType & { hovered: boolean };

/** Where a press landed in the control. One with no point, from a key or a screen reader, is `null` and starts at the centre. */
interface Touch {
  x: number | null;
  y: number | null;
  count: number;
}

const LIGHT = motion.touchLight;
const STILL = { opacity: stateOpacity.still };

const pointOrNull = (at: number): number | null => (Number.isFinite(at) ? at : null);

/**
 * The light a touch leaves (`motion.touchLight`), under the control's content. This layer clips it to the
 * control's shape: clipped by the Pressable itself, the rim its shadow draws outside the box would be cut too.
 * Where nothing may show through there is no light, and it takes itself away at once.
 */
function TouchLight({ x, y, radius, gone }: Omit<Touch, "count"> & { radius: ViewStyle["borderRadius"]; gone: (none: null) => void }) {
  const { scheme } = useTheme();
  const flat = useReduceTransparency();
  const [fade] = useState(() => new Animated.Value(0));
  const [still] = useState(isReducedMotion);
  useEffect(() => {
    if (flat) return gone(null);
    const animation = Animated.timing(fade, {
      toValue: 1,
      duration: still ? LIGHT.still.duration : LIGHT.duration,
      easing: still ? Easing.linear : curve(motion.webEase),
      useNativeDriver: Platform.OS !== "web",
    });
    animation.start(({ finished }) => {
      if (finished) gone(null);
    });
    return () => animation.stop();
  }, [flat, still, fade, gone]);
  if (flat) return null;
  return (
    <View aria-hidden style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: "hidden", pointerEvents: "none" }]}>
      <Animated.View
        style={{
          position: "absolute",
          left: x ?? "50%",
          top: y ?? "50%",
          width: LIGHT.size,
          height: LIGHT.size,
          marginLeft: -circle(LIGHT.size),
          marginTop: -circle(LIGHT.size),
          borderRadius: circle(LIGHT.size),
          // The clear end is the light itself at no alpha: `transparent` is black at none, and only a premultiplied mix keeps that from greying the edge.
          backgroundImage: `radial-gradient(circle, ${shine}${alphaHex(LIGHT.shine[scheme])}, ${shine}${alphaHex(0)} ${LIGHT.reach * 100}%)`,
          opacity: fade.interpolate({ inputRange: [0, 1], outputRange: [still ? LIGHT.still.opacity : LIGHT.opacity, 0] }),
          transform: still ? undefined : [{ scale: fade.interpolate({ inputRange: [0, 1], outputRange: [LIGHT.from, LIGHT.to] }) }],
        }}
      />
    </View>
  );
}

interface Transitions {
  transitionProperty?: string;
  transitionDuration?: string;
  transitionTimingFunction?: string;
}

/**
 * A row under a pointer rises by CSS's own `translate`, never by `transform`: the press spring writes `transform`
 * every frame, and a transition on it would stretch that spring to the hover's half second. A later
 * `transitionProperty` replaces an earlier one, so the control's own transitions are carried along, list for list.
 */
function hoverRise(own: StyleProp<ViewStyle>, hovered: boolean): ViewStyle | null {
  if (isReducedMotion()) return null;
  const { rise, duration, ease } = motion.hoverLift;
  const theirs = (StyleSheet.flatten(own) ?? {}) as Transitions;
  const beside = (list: string | undefined, mine: string) => (list ? `${list}, ${mine}` : mine);
  return {
    translate: hovered ? `0 ${-rise}px` : undefined,
    transitionProperty: beside(theirs.transitionProperty, "translate"),
    transitionDuration: beside(theirs.transitionDuration, `${duration}ms`),
    transitionTimingFunction: beside(theirs.transitionTimingFunction, ease),
  } as unknown as ViewStyle;
}

/**
 * Measured at the press, where an `onLayout` kept for it would cost every control one. A press with no point
 * sends the wave from the control's centre.
 */
function waveFrom(event: GestureResponderEvent): void {
  const { pageX, pageY } = event.nativeEvent;
  const control = event.currentTarget;
  if (typeof control !== "object") return;
  control.measure((_x, _y, width, height, left, top) => {
    const pointed = Number.isFinite(pageX) && Number.isFinite(pageY);
    pressGround(pointed ? pageX : left + width / 2, pointed ? pageY : top + height / 2, Math.min(width, height) / 2);
  });
}

export function Press({
  style,
  children,
  onPressIn,
  onPressOut,
  onHoverIn,
  onHoverOut,
  round = false,
  light = false,
  lift = false,
  wave = false,
  ...props
}: Omit<PressableProps, "style" | "children"> & {
  style?: StyleProp<ViewStyle> | ((state: State) => StyleProp<ViewStyle>);
  children?: ReactNode | ((state: State) => ReactNode);
  /** A round control shrinks to `motion.press.round`: on a small circle the usual scale is too little to see. */
  round?: boolean;
  /** A touch leaves a disc of light where it landed. */
  light?: boolean;
  /** The control rises under a pointer, so on the web alone. */
  lift?: boolean;
  /** A press sends a wave through the living ground. */
  wave?: boolean;
}) {
  const [scale] = useState(() => new Animated.Value(1));
  const [pressed, setPressed] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [touch, setTouch] = useState<Touch | null>(null);
  const state: State = { pressed, hovered };
  const hold = (down: boolean) => {
    setPressed(down);
    // Set, not skipped: a control held while the setting changed would otherwise stay shrunk.
    if (isReducedMotion()) return scale.setValue(1);
    Animated.spring(scale, { toValue: down ? (round ? motion.press.round : motion.press.scale) : 1, useNativeDriver: Platform.OS !== "web", ...motion.spring.press }).start();
  };
  const own = typeof style === "function" ? style(state) : style;
  return (
    <AnimatedPressable
      {...props}
      onPressIn={(event) => {
        hold(true);
        if (light) {
          // Read here: the web computes them from the element while the event is still being dispatched.
          const { locationX, locationY } = event.nativeEvent;
          setTouch((last) => ({ x: pointOrNull(locationX), y: pointOrNull(locationY), count: (last?.count ?? 0) + 1 }));
        }
        if (wave) waveFrom(event);
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        hold(false);
        onPressOut?.(event);
      }}
      onHoverIn={(event) => {
        setHovered(true);
        onHoverIn?.(event);
      }}
      onHoverOut={(event) => {
        setHovered(false);
        onHoverOut?.(event);
      }}
      style={[own, lift && Platform.OS === "web" ? hoverRise(own, hovered) : null, { transform: [{ scale }] }, pressed && isReducedMotion() ? STILL : null]}
    >
      {light && touch ? <TouchLight key={touch.count} x={touch.x} y={touch.y} radius={StyleSheet.flatten(own)?.borderRadius} gone={setTouch} /> : null}
      {typeof children === "function" ? children(state) : children}
    </AnimatedPressable>
  );
}
