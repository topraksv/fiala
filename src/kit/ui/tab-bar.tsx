/**
 * The floating tab bar: one bounded pane of glass along the bottom at every
 * width, a selection that travels as one shape rather than five that light in
 * turn and stretches with its own speed, a drag that carries it, and labels
 * that drop when the user's text size no longer fits them. The shape itself,
 * `useKnob` and `Knob`, is shared with `segmented.tsx`: it lives here because
 * every app's bundle already holds the bar.
 *
 * The press and the drop reproduce the navigator's own `tabPress` contract,
 * so a listener can still cancel navigation — and that listener carries the
 * selection haptic of a tab that changed.
 */

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  Animated,
  Easing,
  Keyboard,
  PanResponder,
  Platform,
  StyleSheet,
  Text,
  View,
  type ColorValue,
  type ViewStyle,
  type TextInstance,
  type ViewInstance,
} from "react-native";
import type { BottomTabBarProps } from "expo-router/js-tabs";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { pane } from "./glass";
import { useReduceTransparency } from "./glass-state";
import { selectionTap } from "./haptics";
import { alphaHex } from "./interaction";
import { isReducedMotion, springTo, useReducedMotion } from "./motion";
import { Press } from "./press";
import { tabLabelsFit, tooWide } from "./responsive";
import { dropIndex, pullScale, rubber, sway, travel } from "./stretch";
import { placeTabs, onLanding } from "./tab-landing";
import { alpha, borderWidth, circle, glass, maxFontScale, motion, shine, stretch, TAB_BAR, tabBarBottomOffset, tabBarHeight, tabIcon, type, useTheme, weight } from "../../ui/theme";

const ON_UI = Platform.OS !== "web";

/** What a knob travels on, as the last render left it. */
interface Track {
  /** The view the slots share, `padding` points inside its edges. */
  view: RefObject<ViewInstance | null>;
  padding: number;
  chosen: number;
  count: number;
  /** A slot's width in points; 0 until the track is laid out. */
  slot: number;
  /** A drag let the knob go over a slot. */
  drop: (index: number) => void;
}

type SpringConfig = Pick<Animated.SpringAnimationConfig, "damping" | "stiffness" | "mass" | "velocity" | "overshootClamping">;

// Stopped first: a spring started over a running one takes that one's last speed in place of its own.
function springOn(value: Animated.Value, toValue: number, config: SpringConfig): void {
  value.stopAnimation();
  Animated.spring(value, { ...config, toValue, useNativeDriver: ON_UI }).start();
}

/**
 * The knob's values and its one gesture, made once: a new responder would drop
 * a drag in flight, so the handlers read `track` at event time.
 *
 * The knob is drawn at `home` plus `finger`. A drag moves `finger` alone and so
 * never has to read back a value the phone's own thread is running; let go,
 * both take the same spring, and their sum is that spring.
 */
function makeKnob(first: number, show: (over: number | null) => void) {
  const home = new Animated.Value(first);
  const finger = new Animated.Value(0);
  const pull = new Animated.Value(0);
  const held = new Animated.Value(0);
  let track: Track | null = null;
  let left: number | null = null;
  let heading = first;
  let lifted = false;
  let drag: { from: number; at: number; over: number; speed: number; time: number } | null = null;
  let dragged = false;

  const lift = (down: boolean) => {
    const up = down && !isReducedMotion();
    if (up === lifted) return;
    lifted = up;
    springOn(held, up ? 1 : 0, motion.spring.press);
  };

  /** `thrown` is the speed a drag was let go at, in slots a millisecond. */
  const land = (to: number, thrown?: number) => {
    const way = to - (drag?.at ?? heading);
    heading = to;
    drag = null;
    lift(false);
    if (!track || isReducedMotion()) {
      home.setValue(to);
      finger.setValue(0);
      return pull.setValue(0);
    }
    const springs = travel(way, { slot: track.slot, end: to === 0 || to === track.count - 1, thrown });
    springOn(home, to, { ...springs.move, velocity: 0 });
    // Every time: a refused drop turns back while the last drag's `finger` is still on its way.
    springOn(finger, 0, springs.move);
    springOn(pull, 0, springs.pull);
  };

  // A mouse let go over the slot it pressed also clicks it, after the drop and in the same turn.
  const forgetDrag = () => void setTimeout(() => (dragged = false));

  const { panHandlers } = PanResponder.create({
    // Claims nothing: it reads where the track stands now, which a scroll or a resize may have moved.
    onStartShouldSetPanResponderCapture: () => {
      track?.view.current?.measureInWindow((x) => (left = x + (track?.padding ?? 0)));
      return false;
    },
    onMoveShouldSetPanResponder: (_event, { dx, dy }) =>
      track != null && track.slot > 0 && Math.abs(dx) > stretch.claim && !(Math.abs(dy) > stretch.vertical && Math.abs(dy) > Math.abs(dx)),
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (_event, { x0 }) => {
      if (!track) return;
      // A press beside the knob brings it under the finger first.
      const from = left === null ? heading : dropIndex(Math.floor((x0 - left) / track.slot), 0, track.count);
      if (isReducedMotion()) home.setValue(from);
      else if (from !== heading) springOn(home, from, motion.spring.press);
      heading = from;
      drag = { from, at: from, over: from, speed: 0, time: 0 };
      dragged = true;
      lift(true);
      show(from);
    },
    onPanResponderMove: (event, { dx, vx }) => {
      if (!track || !drag) return;
      drag.at = rubber(drag.from + dx / track.slot, track.count - 1);
      drag.speed = (drag.speed + vx) / 2;
      drag.time = event.nativeEvent.timestamp;
      finger.setValue(drag.at - drag.from);
      if (!isReducedMotion()) {
        pull.setValue(Math.min(stretch.peak.max, Math.abs(drag.speed) * stretch.velocity));
        // Let go at once: a finger that stops sends no more moves, and the knob still relaxes.
        springOn(pull, 0, { ...motion.spring.press, overshootClamping: true });
      }
      const over = dropIndex(drag.at, 0, track.count);
      if (over === drag.over) return;
      drag.over = over;
      selectionTap();
      show(over);
    },
    onPanResponderRelease: (event) => {
      forgetDrag();
      if (!track || !drag) return;
      // The gesture keeps the speed of its last move, however long the finger then rested.
      const moving = Math.max(0, 1 - (event.nativeEvent.timestamp - drag.time) / stretch.project);
      const speed = (drag.speed * moving) / track.slot;
      const to = dropIndex(drag.at, speed, track.count);
      land(to, speed);
      show(null);
      track.drop(to);
    },
    onPanResponderTerminate: () => {
      forgetDrag();
      if (track && drag) land(track.chosen, 0);
      show(null);
    },
  });

  const swell = (to: number) => held.interpolate({ inputRange: [0, 1], outputRange: [1, to] });
  const drawn = (outputRange: number[]) => pull.interpolate({ inputRange: pullScale.pull, outputRange, extrapolate: "clamp" });
  return {
    panHandlers,
    held,
    place: Animated.add(home, finger),
    scaleX: Animated.multiply(swell(stretch.held[0]), drawn(pullScale.across)),
    scaleY: Animated.multiply(swell(stretch.held[1]), drawn(pullScale.tall)),
    /** The chosen slot is pressed, or let go. A drag that took the press over has its own say. */
    hold: (down: boolean) => {
      if (!drag) lift(down);
    },
    /** Runs a slot's press, unless it is the click that ends a drag. */
    press: (run: () => void) => {
      if (!dragged) run();
    },
    settle: (to: number) => {
      if (!drag && to !== heading) land(to);
    },
    update: (next: Track) => void (track = next),
  };
}

type KnobState = ReturnType<typeof makeKnob>;

/**
 * A knob on a track of equal slots: it travels to `chosen` whenever that moves,
 * and a drag anywhere on the track carries it. `over` is the slot under a
 * dragged knob, `null` when none is dragged.
 */
export function useKnob(track: Track): { knob: KnobState; over: number | null } {
  // Subscribed here, so every `isReducedMotion()` above reads the truth.
  useReducedMotion();
  const { chosen } = track;
  const [over, setOver] = useState<number | null>(null);
  const [knob] = useState(() => makeKnob(chosen, setOver));
  useEffect(() => knob.update(track));
  // It waits for a drag to end, and so also takes home a knob whose drop was refused.
  useEffect(() => {
    if (over === null) knob.settle(chosen);
  }, [knob, chosen, over]);
  return { knob, over };
}

/** On a knob's track in a browser: a finger's vertical pan stays the page's, and a dragged mouse selects no label. */
export const KNOB_TRACK = ON_UI ? null : ({ touchAction: "pan-y", userSelect: "none" } as ViewStyle);

/** The knob drawn: `white` of glass on its track, its edge lit while a finger holds it. `solid` is laid over that where nothing may show through. */
export function Knob({ knob, slot, inset, left, corner, white, solid }: { knob: KnobState; slot: number; inset: number; left: number; corner: number; white: readonly [light: number, dark: number]; solid: ViewStyle }) {
  const { palette, scheme } = useTheme();
  const flat = useReduceTransparency();
  const shape: ViewStyle = { borderRadius: corner, borderCurve: "continuous" };
  return (
    <Animated.View
      aria-hidden
      style={[
        shape,
        {
          position: "absolute",
          top: inset,
          bottom: inset,
          left,
          width: slot,
          pointerEvents: "none",
          backgroundColor: shine + alphaHex(white[scheme === "light" ? 0 : 1]),
          // The pane's edge and not its filter: a frost that moved would be drawn again on every frame.
          boxShadow: pane(scheme, "card", flat).boxShadow,
          // The ring is what says which one is chosen: the knob's fill reads 1.14:1 on its track where nothing shows through.
          borderWidth: borderWidth.outline,
          borderColor: palette.controlBorder,
          transform: [{ translateX: Animated.multiply(knob.place, slot) }, { scaleX: knob.scaleX }, { scaleY: knob.scaleY }],
        },
        flat && solid,
      ]}
    >
      <Animated.View style={[StyleSheet.absoluteFill, shape, { borderWidth: borderWidth.control, borderColor: palette.primary + alpha.controlEdge, opacity: knob.held }]} />
    </Animated.View>
  );
}

/** What the bar gives a tab's icon to draw itself with. */
export interface TabIconProps {
  focused: boolean;
  color: ColorValue;
  size: number;
  strokeWidth: number;
  /** Runs evenly from 0 to 1 when the tab is chosen, and again when the chosen tab is pressed. It rests at 1, which it never leaves where motion is reduced. */
  play: Animated.Value;
}

/** How long `play` runs: the longest of the icons' motions. A shorter one is over before it ends. */
const PLAY = Math.max(tabIcon.gear.ms, tabIcon.pie.ms, tabIcon.bars.ms, tabIcon.cart.ms);

type Played = Animated.AnimatedInterpolation<number>;

const EASE_STEPS = 8;

/** `play` led through `stops` within `ms`, each stop a share of that time and a value. A native value takes no easing, so the way between two stops is sampled. */
function through(play: Animated.Value, ms: number, stops: readonly (readonly [at: number, value: number])[], ease = Easing.inOut(Easing.quad)): Played {
  const points = stops.flatMap(([at, value], i) => {
    const [nextAt, next] = stops[i + 1] ?? [at, value];
    const steps = i === stops.length - 1 ? 1 : EASE_STEPS;
    return Array.from({ length: steps }, (_, step) => ({ at: at + ((nextAt - at) * step) / steps, value: value + (next - value) * ease(step / steps) }));
  });
  return play.interpolate({ inputRange: points.map(({ at }) => (at * ms) / PLAY), outputRange: points.map(({ value }) => value), extrapolate: "clamp" });
}

const degrees = (value: Played) => value.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "1deg"] });

const turnIn = (play: Animated.Value, { turn, ms }: { turn: number; ms: number }) =>
  degrees(play.interpolate({ inputRange: sway.map(({ at }) => (at * ms) / PLAY), outputRange: sway.map(({ place }) => turn * (1 - place)), extrapolate: "clamp" }));

/** A whole icon's motions, named for the icons they were drawn for. */
const ICON_MOTIONS = {
  gear: (play: Animated.Value) => ({ transform: [{ rotate: turnIn(play, tabIcon.gear) }] }),
  pie: (play: Animated.Value) => ({ transform: [{ rotate: turnIn(play, tabIcon.pie) }] }),
  bars: (play: Animated.Value) => {
    const { ms, keys } = tabIcon.bars;
    return { transformOrigin: "bottom", transform: [{ scaleY: through(play, ms, [[0, keys[0]], [0.5, keys[1]], [0.75, keys[2]], [1, keys[3]]]) }] };
  },
  cart: (play: Animated.Value) => {
    const { ms, drop, tilt } = tabIcon.cart;
    return {
      transformOrigin: "bottom",
      opacity: through(play, ms, [[0, 0], [0.2, 1]]),
      transform: [
        { translateY: through(play, ms, [[0, -drop], [0.5, 0]], Easing.in(Easing.quad)) },
        { rotate: degrees(through(play, ms, [[0.45, 0], [0.62, tilt[0]], [0.82, tilt[1]], [1, 0]])) },
      ],
    };
  },
};

export type TabMotion = keyof typeof ICON_MOTIONS;

function MovingIcon({ moves, play, children }: { moves: TabMotion; play: Animated.Value; children: ReactNode }) {
  const [style] = useState(() => ICON_MOTIONS[moves](play));
  return <Animated.View style={style}>{children}</Animated.View>;
}

/**
 * A tab's `tabBarIcon`: `draw` gets the bar's stroke and `play`, which the
 * navigator's own type does not name. `moves` plays the whole icon by one of
 * the kit's motions; an app that draws its icon in parts leaves it out and
 * moves them by `play`.
 */
export function tabBarIcon(draw: (props: TabIconProps) => ReactNode, moves?: TabMotion) {
  const render = (props: TabIconProps) => (moves ? <MovingIcon moves={moves} play={props.play}>{draw(props)}</MovingIcon> : draw(props));
  return render as (props: Pick<TabIconProps, "focused" | "color" | "size">) => ReactNode;
}

/**
 * The width a label's glyphs need, and whether they wrapped. Measured over the
 * text content: an RN Web Text is a block box the column has already sized.
 */
function measureLabelText(node: HTMLElement | null): { width: number; wrapped: boolean } {
  if (!node || typeof document === "undefined" || typeof document.createRange !== "function") {
    return { width: 0, wrapped: false };
  }
  try {
    const range = document.createRange();
    range.selectNodeContents(node);
    const rects = range.getClientRects();
    let width = 0;
    for (let i = 0; i < rects.length; i += 1) width = Math.max(width, rects[i]?.width ?? 0);
    return { width: Math.ceil(width), wrapped: rects.length > 1 };
  } catch {
    // Unmeasurable reads as "not measured yet", which the fit rule treats as fitting.
    return { width: 0, wrapped: false };
  }
}

/**
 * Android only: there the floating bar rides up over the keyboard, since
 * `tabBarHideOnKeyboard` is read by the navigator's own bar alone. iOS draws
 * the keyboard over it, and the web has no keyboard event.
 */
function useKeyboardShown(): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const show = Keyboard.addListener("keyboardDidShow", () => setShown(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setShown(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return shown;
}

export function TabBar({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const { palette, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  const keyboardShown = useKeyboardShown();
  const flat = useReduceTransparency();

  const barRef = useRef<ViewInstance>(null);
  const [barWidth, setBarWidth] = useState(0);
  const { padding } = TAB_BAR;
  const slotWidth = state.routes.length > 0 && barWidth > 0 ? (barWidth - padding * 2) / state.routes.length : 0;
  const measureBar = () =>
    barRef.current?.measureInWindow((x, y, width, height) => placeTabs(state.routes.map((route) => route.name), { x, y, width, height }, padding));

  const pressTab = (index: number) => {
    const route = state.routes[index];
    if (!route) return;
    const event = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
    if (index !== state.index && !event.defaultPrevented) navigateToTab(route.key);
  };
  const { knob, over } = useKnob({
    view: barRef,
    padding,
    chosen: state.index,
    count: state.routes.length,
    slot: slotWidth,
    // Dropped where it was picked up, the tab was not pressed: a listener that answers a second press would hear one.
    drop: (index) => {
      if (index !== state.index) pressTab(index);
    },
  });

  // Each label's latest width, remembered with the bar width it was measured
  // at, so a new bar width reads as "not measured yet". A report replaces, never
  // raises, and a dropped label stays mounted unseen: shrinking the text lowers
  // the widest and the labels come back. Keeping only a maximum and unmounting
  // the labels would leave them dropped until the bar resized.
  const [measured, setMeasured] = useState<{ barWidth: number; widths: Record<string, number> }>({ barWidth: 0, widths: {} });
  const labelWidth = measured.barWidth === barWidth ? Math.max(0, ...Object.values(measured.widths)) : 0;
  const labelsFit = tabLabelsFit(labelWidth, slotWidth);
  const reportLabel = (key: string, width: number) =>
    setMeasured((seen) => {
      const known = seen.barWidth === barWidth ? seen.widths : {};
      return known[key] === width ? seen : { barWidth, widths: { ...known, [key]: width } };
    });

  if (keyboardShown) return null;
  return (
    // Two views: an absolute element with both `left` and `right` ignores
    // `maxWidth`, so the wrapper owns the position and the bar its width.
    <View
      pointerEvents="box-none"
      // The bar stops at its maxWidth and re-centres here without resizing, and
      // react-native-web reports layout only on a resize, so the wrapper's does.
      onLayout={measureBar}
      style={{
        position: "absolute",
        left: TAB_BAR.sideInset,
        right: TAB_BAR.sideInset,
        bottom: tabBarBottomOffset(insets.bottom),
        alignItems: "center",
      }}
    >
      <View
        ref={barRef}
        accessibilityRole="tablist"
        onLayout={(event) => {
          setBarWidth(event.nativeEvent.layout.width);
          measureBar();
        }}
        {...knob.panHandlers}
        style={[
          {
            width: "100%",
            maxWidth: TAB_BAR.maxWidth,
            height: tabBarHeight(!ON_UI),
            padding,
            flexDirection: "row",
            alignItems: "center",
            borderRadius: circle(TAB_BAR.height),
            borderCurve: "continuous",
          },
          pane(scheme, "bar", flat),
          KNOB_TRACK,
        ]}
      >
        {slotWidth > 0 ? (
          <Knob
            knob={knob}
            slot={slotWidth}
            inset={padding}
            left={padding}
            corner={circle(TAB_BAR.thumb)}
            white={TAB_BAR.thumbAlpha}
            // As solid as the bar under it, so its edge has to draw it.
            solid={{ backgroundColor: glass[scheme].bar, borderWidth: borderWidth.control, borderColor: palette.primary }}
          />
        ) : null}
        {state.routes.map((route, index) => {
          const options = descriptors[route.key]?.options ?? {};
          const label = options.tabBarLabel ?? options.title ?? route.name;
          return (
            <Tab
              key={route.key}
              name={route.name}
              accessibilityLabel={options.tabBarAccessibilityLabel}
              focused={state.index === index}
              lit={(over ?? state.index) === index}
              draw={options.tabBarIcon}
              onPress={() => knob.press(() => pressTab(index))}
              onHold={knob.hold}
            >
              {(color) => (
                <TabLabel
                  // Keyed on the bar width: a mounted native label does not re-layout
                  // when only its column changed, so it would never report again.
                  key={`${route.key}:${barWidth}`}
                  id={route.key}
                  label={typeof label === "string" ? label : route.name}
                  color={color}
                  hidden={!labelsFit}
                  slotWidth={slotWidth}
                  onMeasure={reportLabel}
                />
              )}
            </Tab>
          );
        })}
      </View>
    </View>
  );
}

/** A pointer lifts the icon, by CSS's own `translate`: the press writes `transform` on every frame. */
function hoverLift(hovered: boolean): ViewStyle | null {
  if (ON_UI || isReducedMotion()) return null;
  return {
    translate: hovered ? `0 ${-tabIcon.hoverLift}px` : undefined,
    transitionProperty: "translate",
    transitionDuration: `${motion.hover}ms`,
    transitionTimingFunction: motion.webEase,
  } as unknown as ViewStyle;
}

/** One tab. `lit` is the look of the chosen one, which follows a dragged knob while `focused` stays where the page is. */
function Tab({ name, accessibilityLabel, focused, lit, draw, onPress, onHold, children }: {
  name: string;
  accessibilityLabel: string | undefined;
  focused: boolean;
  lit: boolean;
  draw: ((props: TabIconProps) => ReactNode) | undefined;
  onPress: () => void;
  onHold: (down: boolean) => void;
  children: (color: string) => ReactNode;
}) {
  const { palette } = useTheme();
  // Full ink at rest: a filled button scrolled under the glass leaves the quiet one 3:1.
  const color = lit ? palette.accentText : palette.text;
  const [play] = useState(() => new Animated.Value(1));
  const was = useRef(focused);
  useEffect(() => {
    if (focused && !was.current) playIcon(play);
    was.current = focused;
  }, [focused, play]);
  return (
    <Press
      accessibilityRole="tab"
      // `aria-selected`: react-native-web does not translate
      // `accessibilityState` for this role, and native maps aria-* back.
      aria-selected={focused}
      accessibilityLabel={accessibilityLabel}
      onPressIn={() => focused && onHold(true)}
      onPressOut={() => onHold(false)}
      onPress={() => {
        if (focused) playIcon(play);
        onPress();
      }}
      style={{
        flex: 1,
        alignSelf: "stretch",
        alignItems: "center",
        justifyContent: "center",
        gap: TAB_BAR.labelGap,
        borderRadius: circle(TAB_BAR.thumb),
      }}
    >
      {({ pressed, hovered }) => (
        <>
          <View
            accessible={false}
            style={[
              {
                width: TAB_BAR.iconBox.width,
                height: TAB_BAR.iconBox.height,
                alignItems: "center",
                justifyContent: "center",
              },
              hoverLift(hovered),
            ]}
          >
            <IconStage name={name} pressed={pressed}>
              {draw?.({ focused: lit, color, size: TAB_BAR.icon, strokeWidth: TAB_BAR.iconStroke, play })}
            </IconStage>
          </View>
          {children(color)}
        </>
      )}
    </Press>
  );
}

function playIcon(play: Animated.Value): void {
  if (isReducedMotion()) return play.setValue(1);
  play.setValue(0);
  Animated.timing(play, { toValue: 1, duration: PLAY, easing: Easing.linear, useNativeDriver: ON_UI }).start();
}

/** Where a tab's icon stands: it shrinks under a finger, and bounces when something another screen sent lands on it. */
function IconStage({ name, pressed, children }: { name: string; pressed: boolean; children: ReactNode }) {
  const reducedMotion = useReducedMotion();
  const [bounce] = useState(() => new Animated.Value(1));
  const [squeeze] = useState(() => new Animated.Value(1));
  useEffect(
    () =>
      onLanding((landed) => {
        if (landed !== name || reducedMotion) return;
        bounce.setValue(motion.landing.bounce);
        springTo(bounce, 1).start();
      }),
    [name, bounce, reducedMotion],
  );
  useEffect(() => {
    Animated.spring(squeeze, { toValue: pressed && !reducedMotion ? tabIcon.held : 1, useNativeDriver: ON_UI, ...motion.spring.press }).start();
  }, [squeeze, pressed, reducedMotion]);
  return <Animated.View style={{ transform: [{ scale: bounce }, { scale: squeeze }] }}>{children}</Animated.View>;
}

/**
 * One label, measured after layout and again only when its column moves.
 *
 * Native reports through `onTextLayout`. RN Web dispatches none, so web reads
 * the DOM in a layout effect — keyed on the geometry, not on every render:
 * An inline ref ran the read per render and profiled at 233ms of
 * getClientRects over three tab round trips.
 */
function TabLabel({ id, label, color, hidden, slotWidth, onMeasure }: {
  id: string;
  label: string;
  color: string;
  /** Out of the layout and unseen, still measuring, so it can come back. */
  hidden: boolean;
  slotWidth: number;
  onMeasure: (id: string, width: number) => void;
}) {
  const ref = useRef<TextInstance>(null);
  useLayoutEffect(() => {
    const measured = measureLabelText(ref.current as unknown as HTMLElement | null);
    if (measured.width > 0) onMeasure(id, measured.wrapped ? tooWide(slotWidth) : measured.width);
  }, [id, label, slotWidth, onMeasure]);
  return (
    <Text
      ref={ref}
      aria-hidden={hidden}
      maxFontSizeMultiplier={maxFontScale.measuredBox}
      // A label that wrapped is the clearest evidence it does not fit.
      onTextLayout={(event) => {
        const lines = event.nativeEvent.lines;
        const widest = Math.max(...lines.map((line) => line.width), 0);
        onMeasure(id, lines.length > 1 ? tooWide(slotWidth) : Math.ceil(widest));
      }}
      style={{
        fontWeight: weight.semibold,
        fontSize: type.caption.fontSize,
        textAlign: "center",
        color,
        ...(hidden ? { position: "absolute", opacity: 0 } : null),
      }}
    >
      {label}
    </Text>
  );
}
