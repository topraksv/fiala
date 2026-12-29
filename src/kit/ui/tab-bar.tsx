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
import { tabLabelsFit } from "./responsive";
import { dropIndex, placeAt, pullScale, rubber, slotsFor, sway, travel } from "./stretch";
import { placeTabs, onLanding } from "./tab-landing";
import { alpha, borderWidth, circle, glass, maxFontScale, motion, shine, stretch, TAB_BAR, tabBarBottomOffset, tabBarHeight, tabIcon, type, useTheme, weight } from "../../ui/theme";

const ON_UI = Platform.OS !== "web";

/** What a knob travels on, as the last render left it. */
interface Track {
  /** The view the slots share, `padding` points inside its edges. */
  view: RefObject<ViewInstance | null>;
  padding: number;
  chosen: number;
  /** Each slot's centre along the track. */
  centres: readonly number[];
  /** A slot's width in points, the average of them; 0 until the track is laid out. */
  slot: number;
  /** A drag let the knob go over a slot. */
  drop: (index: number) => void;
}

type SpringConfig = Pick<Animated.SpringAnimationConfig, "damping" | "stiffness" | "mass" | "velocity" | "overshootClamping">;

// Stopped first: a spring started over a running one takes that one's last speed, not its own.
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
    const springs = travel(way, { slot: track.slot, end: to === 0 || to === track.centres.length - 1, thrown });
    springOn(home, to, { ...springs.move, velocity: 0 });
    // Every time: a refused drop turns back while the last drag's `finger` is still on its way.
    springOn(finger, 0, springs.move);
    springOn(pull, 0, springs.pull);
  };

  // A mouse let go over the slot it pressed also clicks it, after the drop, in the same turn.
  const forgetDrag = () => void setTimeout(() => (dragged = false));

  const { panHandlers } = PanResponder.create({
    // Claims nothing: it reads where the track stands now, which a scroll or resize may have moved.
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
      const from = left === null ? heading : dropIndex(placeAt(x0 - left, track.centres), 0, track.centres.length);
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
      drag.at = rubber(placeAt((track.centres[drag.from] ?? 0) + dx, track.centres), track.centres.length - 1);
      drag.speed = (drag.speed + vx) / 2;
      drag.time = event.nativeEvent.timestamp;
      finger.setValue(drag.at - drag.from);
      if (!isReducedMotion()) {
        pull.setValue(Math.min(stretch.peak.max, Math.abs(drag.speed) * stretch.velocity));
        // Let go at once: a stopped finger sends no more moves, and the knob still relaxes.
        springOn(pull, 0, { ...motion.spring.press, overshootClamping: true });
      }
      const over = dropIndex(drag.at, 0, track.centres.length);
      if (over === drag.over) return;
      drag.over = over;
      selectionTap();
      show(over);
    },
    onPanResponderRelease: (event) => {
      forgetDrag();
      if (!track || !drag) return;
      // The gesture keeps its last move's speed, however long the finger then rested.
      const moving = Math.max(0, 1 - (event.nativeEvent.timestamp - drag.time) / stretch.project);
      const speed = (drag.speed * moving) / track.slot;
      const to = dropIndex(drag.at, speed, track.centres.length);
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
 * A knob on a track of slots: it travels to `chosen` whenever that moves,
 * and a drag anywhere on the track carries it. `over` is the slot under a
 * dragged knob, or `null`.
 */
export function useKnob(track: Track): { knob: KnobState; over: number | null } {
  // Subscribed here, so every `isReducedMotion()` above reads the truth.
  useReducedMotion();
  const { chosen } = track;
  const [over, setOver] = useState<number | null>(null);
  const [knob] = useState(() => makeKnob(chosen, setOver));
  useEffect(() => knob.update(track));
  // It waits for a drag to end, so it also takes home a knob whose drop was refused.
  useEffect(() => {
    if (over === null) knob.settle(chosen);
  }, [knob, chosen, over]);
  return { knob, over };
}

/** A knob's track in a browser: a finger's vertical pan stays the page's, and a dragged mouse selects no label. */
export const KNOB_TRACK = ON_UI ? null : ({ touchAction: "pan-y", userSelect: "none" } as ViewStyle);

interface KnobProps {
  knob: KnobState;
  slots: ReturnType<typeof slotsFor>;
  /** The slot it is over. */
  at: number;
  inset: number;
  left: number;
  corner: number;
  white: readonly [light: number, dark: number];
  fill?: string;
  solid: ViewStyle;
}

const knobShape = (corner: number): ViewStyle => ({ borderRadius: corner, borderCurve: "continuous" });

/** Out of the component, where the compiler would keep each of these apart. */
function knobStyle({ palette, scheme }: Pick<ReturnType<typeof useTheme>, "palette" | "scheme">, flat: boolean, { knob, slots: { widths, centres }, at, inset, left, corner, white, fill, solid }: KnobProps) {
  const width = widths[at] ?? 0;
  const by = (outputRange: number[], extrapolate?: "clamp") => knob.place.interpolate({ inputRange: widths.map((_, place) => place), outputRange, extrapolate });
  return [
    knobShape(corner),
    {
      position: "absolute" as const,
      top: inset,
      bottom: inset,
      left,
      width,
      pointerEvents: "none" as const,
      backgroundColor: fill ?? shine + alphaHex(white[scheme === "light" ? 0 : 1]),
      // The pane's edge, not its filter: a frost that moved would be drawn again every frame.
      boxShadow: pane(scheme, "card", flat).boxShadow,
      // The ring says which one is chosen: the fill reads 1.14:1 on its track where nothing shows through.
      borderWidth: borderWidth.outline,
      borderColor: palette.controlBorder,
      transform: [
        { translateX: by(centres.map((centre) => centre - width / 2)) },
        { scaleX: Animated.multiply(knob.scaleX, by(widths.map((each) => each / width), "clamp")) },
        { scaleY: knob.scaleY },
      ],
    },
    flat && solid,
  ];
}

/**
 * The knob drawn: `white` of glass or an opaque `fill` on its track, its edge lit while held. It is laid out at the
 * width of the slot it is `at`, so it rests undistorted, and on its way takes each width it passes by scale. `solid`
 * covers it where nothing may show through.
 */
export function Knob(props: KnobProps) {
  const theme = useTheme();
  const flat = useReduceTransparency();
  return (
    <Animated.View aria-hidden style={knobStyle(theme, flat, props)}>
      <Animated.View style={[StyleSheet.absoluteFill, knobShape(props.corner), { borderWidth: borderWidth.control, borderColor: theme.palette.primary + alpha.controlEdge, opacity: props.knob.held }]} />
    </Animated.View>
  );
}

/** What the bar gives a tab's icon to draw itself with. */
export interface TabIconProps {
  focused: boolean;
  color: ColorValue;
  size: number;
  strokeWidth: number;
  /** Runs evenly from 0 to 1 when the tab is chosen or pressed again. It rests at 1, and stays there where motion is reduced. */
  play: Animated.Value;
}

const { from, ms } = tabIcon;

export type TabMotion = keyof typeof from;

const swayed = sway.map(({ at }) => at);

/** The whole icon, brought to rest from its pose. */
function MovingIcon({ moves, play, children }: { moves: TabMotion; play: Animated.Value; children: ReactNode }) {
  const [style] = useState(() => {
    const { at: transformOrigin = "center", ...pose }: { at?: string } & Record<string, number | string> = from[moves];
    const transform = Object.entries(pose).map(([key, start]) => {
      const rest = key.startsWith("scale") ? 1 : 0;
      const value = play.interpolate({ inputRange: swayed, outputRange: sway.map(({ place }) => Number(start) + (rest - Number(start)) * place) });
      return { [key]: key === "rotate" ? value.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "1deg"] }) : value };
    });
    return { transformOrigin, transform } as unknown as ViewStyle;
  });
  return <Animated.View style={style}>{children}</Animated.View>;
}

/** A tab's `tabBarIcon`: `draw` gets the bar's stroke, and `moves` names the motion the whole icon plays when its tab is chosen. */
export function tabBarIcon(draw: (props: TabIconProps) => ReactNode, moves: TabMotion) {
  const render = (props: TabIconProps) => <MovingIcon moves={moves} play={props.play}>{draw(props)}</MovingIcon>;
  return render as (props: Pick<TabIconProps, "focused" | "color" | "size">) => ReactNode;
}

/** The width a label's glyphs need, 0 where it cannot be read. Measured over the text content: an RN Web Text is a block box. */
function measureLabelText(node: HTMLElement | null): number {
  if (!node || typeof document === "undefined" || typeof document.createRange !== "function") return 0;
  const range = document.createRange();
  range.selectNodeContents(node);
  return range.getBoundingClientRect().width;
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

/** The bar's slots: cut to its labels once all are measured, and alike where they do not fit. */
function cut(names: number[], track: number) {
  const labelsFit = tabLabelsFit(names.reduce((sum, width) => sum + width, 0) / names.length, track / names.length);
  return { labelsFit, slots: slotsFor(track > 0 && labelsFit && !names.includes(0) ? names : names.map(() => 0), track) };
}

const BAR: ViewStyle = {
  width: "100%",
  maxWidth: TAB_BAR.maxWidth,
  height: tabBarHeight(!ON_UI),
  padding: TAB_BAR.padding,
  flexDirection: "row",
  alignItems: "center",
  borderRadius: circle(TAB_BAR.height),
  borderCurve: "continuous",
};

export function TabBar({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const { palette, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  const keyboardShown = useKeyboardShown();
  const flat = useReduceTransparency();

  const barRef = useRef<ViewInstance>(null);
  const [barWidth, setBarWidth] = useState(0);
  const { padding } = TAB_BAR;
  const track = Math.max(0, barWidth - padding * 2);
  const slotWidth = track / state.routes.length;

  // Each label's latest width. A report replaces, never raises, and a dropped label stays mounted unseen, so shrinking
  // the text brings the labels back: a kept maximum with unmounted labels would stay dropped.
  const [labels, setLabels] = useState<Record<string, number>>({});
  const reportLabel = (key: string, width: number) => setLabels((seen) => (seen[key] === width ? seen : { ...seen, [key]: width }));
  const { labelsFit, slots } = cut(state.routes.map((route) => labels[route.name] ?? 0), track);
  const { widths, centres } = slots;
  const measureBar = () =>
    barRef.current?.measureInWindow((x, y, width, height) => placeTabs(state.routes.map((route) => route.name), { x, y, width, height }, padding, centres));
  useEffect(measureBar);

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
    centres,
    slot: slotWidth,
    // Dropped where it was picked up, the tab was not pressed: a listener for a second press would hear one.
    drop: (index) => {
      if (index !== state.index) pressTab(index);
    },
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
        // A page over the tabs hides them on web, and a hidden bar reports 0: the first frame after Back would be cut to it.
        onLayout={(event) => setBarWidth((seen) => event.nativeEvent.layout.width || seen)}
        {...knob.panHandlers}
        style={[BAR, pane(scheme, "bar", flat), KNOB_TRACK]}
      >
        {slotWidth > 0 ? (
          <Knob
            knob={knob}
            slots={slots}
            at={over ?? state.index}
            inset={padding}
            left={padding}
            corner={TAB_BAR.corner}
            white={TAB_BAR.thumbAlpha}
            // The night bar is 38% glass: a white switch under it left this label 2.44:1.
            fill={scheme === "dark" ? palette.surface : undefined}
            // As solid as the bar under it, so its edge has to draw it.
            solid={{ backgroundColor: glass[scheme].bar, borderWidth: borderWidth.control, borderColor: palette.primary }}
          />
        ) : null}
        {state.routes.map((route, index) => {
          const options = descriptors[route.key]?.options ?? {};
          const label = options.tabBarLabel ?? options.title ?? route.name;
          return (
            <Tab
              // Not the route's key: that changes the first time a tab is opened, and would take the icon's motion with it.
              key={route.name}
              name={route.name}
              accessibilityLabel={options.tabBarAccessibilityLabel}
              width={widths[index] || 1}
              focused={state.index === index}
              lit={(over ?? state.index) === index}
              draw={options.tabBarIcon}
              onPress={() => knob.press(() => pressTab(index))}
              onHold={knob.hold}
            >
              {(color) => (
                <TabLabel
                  id={route.name}
                  label={typeof label === "string" ? label : route.name}
                  color={color}
                  hidden={!labelsFit}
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

/** One tab. `lit` is the chosen one's look, which follows a dragged knob while `focused` stays where the page is. */
function Tab({ name, accessibilityLabel, width, focused, lit, draw, onPress, onHold, children }: {
  name: string;
  accessibilityLabel: string | undefined;
  /** Its share of the bar. */
  width: number;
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
        flex: width,
        alignSelf: "stretch",
        alignItems: "center",
        justifyContent: "center",
        gap: TAB_BAR.labelGap,
        borderRadius: TAB_BAR.corner,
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
  Animated.timing(play, { toValue: 1, duration: ms, easing: Easing.linear, useNativeDriver: ON_UI }).start();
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

/** Both leave the name room past its slot, which is cut to it only once it is measured. */
const LABEL = {
  shown: { marginHorizontal: -TAB_BAR.maxWidth },
  // Out of the layout and unseen, still measuring, so it can come back. It lies over its neighbours, whose presses it lets by.
  hidden: { position: "absolute", width: TAB_BAR.maxWidth, alignItems: "center", opacity: 0, pointerEvents: "none" },
} as const satisfies Record<string, ViewStyle>;

/**
 * One label, on one line whatever its slot: the slots are cut to the labels.
 * Native reports its width through `onTextLayout`. RN Web dispatches none, so
 * web reads the DOM in a layout effect, and not on every render: that profiled
 * at 233ms of layout reads over three tab round trips.
 */
function TabLabel({ id, label, color, hidden, onMeasure }: {
  id: string;
  label: string;
  color: string;
  hidden: boolean;
  onMeasure: (id: string, width: number) => void;
}) {
  const ref = useRef<TextInstance>(null);
  useLayoutEffect(() => {
    const width = measureLabelText(ref.current as unknown as HTMLElement | null);
    if (width > 0) onMeasure(id, width);
  }, [id, label, onMeasure]);
  return (
    <View style={hidden ? LABEL.hidden : LABEL.shown}>
      <Text
        ref={ref}
        aria-hidden={hidden}
        maxFontSizeMultiplier={maxFontScale.measuredBox}
        onTextLayout={(event) => onMeasure(id, event.nativeEvent.lines[0]?.width ?? 0)}
        style={{ fontWeight: weight.semibold, fontSize: type.caption.fontSize, color }}
      >
        {label}
      </Text>
    </View>
  );
}
