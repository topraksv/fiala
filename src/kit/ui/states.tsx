/**
 * What a screen shows when something arrives, answers, waits or is missing, and the card edge and prose those are
 * drawn with. The bottom layer: it imports none of `components`, `controls` or `fields`, which build on it.
 */

import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { AccessibilityInfo, Animated, Easing, PanResponder, Platform, type StyleProp, StyleSheet, Text, type TextProps, View, type ViewStyle } from "react-native";
import { useIsFocused } from "expo-router";
import { pane } from "./glass";
import { useReduceTransparency } from "./glass-state";
import { alphaHex } from "./interaction";
import { isReducedMotion, useReducedMotion, useSpringTo } from "./motion";
import { alpha, borderWidth, circle, controlSize, density, emptyState, glass, iconSize, iconStroke, motion, proseLeading, radius, rowSwipe, shine, spacing, tileRadius, type, useTheme } from "../../ui/theme";
import CheckCircle2 from "lucide-react-native/icons/circle-check";
import AlertCircle from "lucide-react-native/icons/circle-alert";
import TriangleAlert from "lucide-react-native/icons/triangle-alert";
import type { LucideIcon } from "lucide-react-native";
import { pulledOnce, useSyncStatus } from "../sync/status";
import { isSupabaseConfigured } from "../sync/supabase";

export { SuccessMark } from "./success-mark";

// Outside a scope, everything mounts as an event.
export const ScopePainted = createContext(true);

/**
 * A spring from 0 to 1 on mount, or 1 at once under reduced motion or when it
 * arrived with its `ArrivalScope`. It starts
 * where it will be drawn, so the first painted frame is already right: seeding
 * at rest and moving it in an effect showed one frame in the settled position.
 */
function useEntranceProgress(): Animated.Value {
  const moving = useArrivesMoving();
  const [progress] = useState(() => new Animated.Value(moving ? 0 : 1));
  useSpringTo(progress, 1);
  return progress;
}

/** Whether what mounts now is an event that moves in, rather than part of a screen arriving at rest. */
export function useArrivesMoving(): boolean {
  const reducedMotion = useReducedMotion();
  const painted = useContext(ScopePainted);
  return !reducedMotion && painted;
}

/**
 * Fades in from below, so it reads as "this just happened" rather than "this
 * was always here". `distance` is one of `motion.travel`: a block arriving into
 * empty space rises, a bar or a sheet comes up from the edge it is anchored to.
 */
export function SlideUp({
  children,
  style,
  distance,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  distance: number;
}) {
  const progress = useEntranceProgress();
  return (
    <Animated.View
      style={[
        {
          opacity: progress,
          transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) }],
        },
        style,
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** A confirmation that lands rather than appears: a small scale pop on the entrance spring. */
export function SuccessPop({ children }: { children: ReactNode }) {
  const progress = useEntranceProgress();
  return (
    <Animated.View
      style={{
        opacity: progress,
        transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] }) }],
      }}
    >
      {children}
    </Animated.View>
  );
}

/**
 * The box every card draws, pressable or not, so the two cannot drift apart: its corner, its padding and the
 * pane's rim. The fill is the caller's, since a card that is pressed or chosen paints its own.
 */
export function cardEdge(scheme: keyof typeof glass): ViewStyle {
  // Of the flat pane, whose fill is the only thing it carries besides the rim.
  const { backgroundColor: _fill, ...rim } = pane(scheme, "card", true);
  return { ...rim, borderRadius: radius.xl, borderCurve: "continuous", padding: density.list.cardPadding };
}

/**
 * Said aloud on iOS, where React Native 0.86 reads no live region and maps the
 * `alert` role to no trait; Android and the web announce the region itself.
 */
export function announce(text: string): void {
  if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(text);
}

const NOTICE = {
  error: { icon: AlertCircle, ink: "errorText" },
  warning: { icon: TriangleAlert, ink: "warningText" },
  success: { icon: CheckCircle2, ink: "successText" },
} as const;

/**
 * What a form's last attempt answered: a tinted box with its mark, so an answer reads as one and
 * not as another paragraph. An error is announced at once, a warning and a success politely.
 */
export function Notice({ tone, text }: { tone: keyof typeof NOTICE; text: string }) {
  const { palette } = useTheme();
  useEffect(() => announce(text), [text]);
  const { icon: Icon, ink } = NOTICE[tone];
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm, backgroundColor: palette[tone] + alpha.noticeTint, borderRadius: radius.sm, padding: spacing.md, marginBottom: spacing.md }}>
      <Icon accessible={false} size={iconSize.control} color={palette[tone]} />
      <Text
        accessibilityRole={tone === "error" ? "alert" : undefined}
        accessibilityLiveRegion={tone === "error" ? "assertive" : "polite"}
        style={[type.label, { color: palette[ink], flex: 1 }]}
      >
        {text}
      </Text>
    </View>
  );
}

export function Body({ children, muted, style, ...text }: TextProps & { muted?: boolean }) {
  const { palette } = useTheme();
  return (
    <Text
      {...text}
      style={[
        type.body,
        // Prose, and the only role given a line box — on web, where the `font`
        // shorthand would otherwise leave it at ~1.21.
        Platform.OS === "web" && { lineHeight: Math.round(type.body.fontSize * proseLeading) },
        { color: muted ? palette.textSecondary : palette.text },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

/** `pulledOnce` on screen; a build with no server has nothing to wait for. */
export function usePulledOnce(): boolean {
  return useSyncStatus(pulledOnce) || !isSupabaseConfigured;
}

const ON_UI = Platform.OS !== "web";
const SHEEN = motion.skeleton.sheen;
const SHEEN_SHARE = Number.parseFloat(SHEEN.width) / 100;
const SHEEN_LEAN = Math.sin((Number.parseFloat(SHEEN.angle) * Math.PI) / 180);

/** The band of light crossing one skeleton card, from wholly outside one edge to wholly outside the other. */
export function Sheen({ pass, box: { width, height } }: { pass: Animated.Value; box: { width: number; height: number } }) {
  const { scheme } = useTheme();
  // How far a leaning band's corners reach past its upright box; as far above and below, so they never show in the card.
  const reach = height * SHEEN_LEAN;
  const band = width * SHEEN_SHARE;
  return (
    <Animated.View
      style={{
        position: "absolute",
        left: 0,
        top: -reach,
        bottom: -reach,
        width: band,
        // Clear at its ends in its own white: `transparent` is black at none, which greys them.
        backgroundImage: `linear-gradient(90deg, ${shine}${alphaHex(0)}, ${shine}${alphaHex(SHEEN.shine[scheme])}, ${shine}${alphaHex(0)})`,
        transform: [{ translateX: pass.interpolate({ inputRange: [0, 1], outputRange: [-band - reach, width + reach] }) }, { rotate: SHEEN.angle }],
      }}
    />
  );
}

/** The light's clock, one pass after another once the shape is `ready`; none under Reduce Motion, where the shape stands still. */
export function useSheen(ready: boolean): Animated.Value | null {
  const reducedMotion = useReducedMotion();
  const [pass] = useState(() => new Animated.Value(0));
  const crossing = ready && !reducedMotion;
  useEffect(() => {
    if (!crossing) return;
    const loop = Animated.loop(Animated.timing(pass, { toValue: 1, duration: SHEEN.duration, easing: Easing.linear, useNativeDriver: ON_UI }));
    loop.start();
    return () => loop.stop();
  }, [crossing, pass]);
  return crossing ? pass : null;
}

/**
 * The shape a tab's cards keep while a signed-in device's first pull runs,
 * where "nothing yet" would be a lie (`docs/UI.md` section 20). Nothing for `motion.reveal`, then three
 * cards with a light crossing them, all on one clock; held still under Reduce Motion, since the shape is
 * the message. Scenery to a screen reader.
 */
function CardsSkeleton({ tile }: { tile: true | number }) {
  const { palette, scheme } = useTheme();
  const flat = useReduceTransparency();
  const [shown, setShown] = useState(false);
  // The first card's: the three are one size.
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  const pass = useSheen(shown && box != null);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), motion.reveal);
    return () => clearTimeout(timer);
  }, []);
  if (!shown) return null;
  const block = (width: number | `${number}%`, height: number, corner: number) => <View style={{ width, height, borderRadius: corner, backgroundColor: palette.surfaceAlt }} />;
  return (
    <View accessible={false} aria-hidden style={{ gap: density.list.rowGap }}>
      {[0, 1, 2].map((row) => (
        <View
          key={row}
          onLayout={row === 0 ? ({ nativeEvent: { layout } }) => setBox({ width: layout.width, height: layout.height }) : undefined}
          style={{ ...pane(scheme, "card", flat), ...cardEdge(scheme), overflow: "hidden", flexDirection: "row", alignItems: "center", gap: spacing.md }}
        >
          {tile === true ? block(controlSize.compact, controlSize.compact, radius.md) : block(tile, tile, tileRadius(tile))}
          <View style={{ flex: 1, gap: spacing.xs }}>
            {block(motion.skeleton.lines[0], type.body.fontSize, radius.sm)}
            {block(motion.skeleton.lines[1], type.small.fontSize, radius.sm)}
          </View>
          {pass && box ? <Sheen pass={pass} box={box} /> : null}
        </View>
      ))}
    </View>
  );
}

const BREATH = emptyState.breath;
const [GLOW_DEPTH, RING_DEPTH, TILE_DEPTH] = BREATH.depth;
const middle = (size: number): ViewStyle => ({ position: "absolute", left: (BREATH.ring - size) / 2, top: (BREATH.ring - size) / 2, width: size, height: size });

/**
 * The empty state's picture: a glow, a ring and the icon's tile breathing on one value, and leaning toward a finger
 * that drags across it, the nearer layers further. The drag is sideways only, so a finger that lands here still
 * scrolls the page. The loop runs only while its screen is in front: a covered screen stays mounted.
 */
function BreathingPicture({ icon: Icon }: { icon: LucideIcon }) {
  const { palette, scheme } = useTheme();
  const reducedMotion = useReducedMotion();
  const focused = useIsFocused();
  const breathing = focused && !reducedMotion;
  const [breath] = useState(() => new Animated.Value(0));
  const [lean] = useState(() => new Animated.ValueXY());
  useEffect(() => {
    if (!breathing) return;
    const step = (toValue: number) => Animated.timing(breath, { toValue, duration: BREATH.period, easing: Easing.inOut(Easing.quad), useNativeDriver: ON_UI });
    const loop = Animated.loop(Animated.sequence([step(1), step(0)]));
    loop.start();
    return () => {
      loop.stop();
      breath.setValue(0);
    };
  }, [breathing, breath]);
  const { panHandlers } = useMemo(() => {
    const upright = () => Animated.spring(lean, { toValue: { x: 0, y: 0 }, useNativeDriver: ON_UI, ...motion.spring.lean }).start();
    // The whole lean is reached half the picture away from where the finger landed.
    const share = (moved: number) => Math.min(1, Math.max(-1, moved / circle(BREATH.glowSize)));
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_event, { dx, dy }) => !isReducedMotion() && Math.abs(dx) > rowSwipe.slop && Math.abs(dx) > Math.abs(dy),
      onPanResponderMove: (_event, { dx, dy }) => lean.setValue({ x: share(dx), y: share(dy) }),
      onPanResponderRelease: upright,
      onPanResponderTerminate: upright,
    });
  }, [lean]);

  const from = (at: number, to: number) => breath.interpolate({ inputRange: [0, 1], outputRange: [at, to] });
  const turn = (by: Animated.Value, most: number) => by.interpolate({ inputRange: [-1, 1], outputRange: [`${-most}deg`, `${most}deg`] });
  const shift = (depth: number) => [{ translateX: Animated.multiply(lean.x, depth) }, { translateY: Animated.multiply(lean.y, depth) }];
  return (
    <View {...panHandlers} accessible={false} aria-hidden style={[{ width: BREATH.ring, height: BREATH.ring, marginVertical: spacing.lg }, Platform.OS === "web" && SIDEWAYS]}>
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ perspective: BREATH.perspective }, { rotateX: turn(lean.y, -BREATH.lean) }, { rotateY: turn(lean.x, BREATH.lean) }] }]}>
        <Animated.View
          style={[
            middle(BREATH.glowSize),
            {
              borderRadius: circle(BREATH.glowSize),
              backgroundImage: `radial-gradient(circle, ${palette.primary}${alphaHex(BREATH.glowAlpha)}, ${palette.primary}${alphaHex(0)} ${motion.touchLight.reach * 100}%)`,
              opacity: from(...BREATH.glowOpacity),
              transform: [...shift(GLOW_DEPTH), { scale: from(...BREATH.glow) }],
            },
          ]}
        />
        <Animated.View
          style={[
            middle(BREATH.ring),
            { borderRadius: circle(BREATH.ring), borderWidth: borderWidth.selected, borderColor: palette.primary + alpha.controlEdge, transform: [...shift(RING_DEPTH), { scale: from(1, BREATH.scale) }] },
          ]}
        />
        <Animated.View
          style={[
            middle(BREATH.tile),
            // Flat in either setting: a pane this small over its own glow would only show the glow.
            pane(scheme, "card", true),
            { borderRadius: BREATH.tileRadius, borderCurve: "continuous", alignItems: "center", justifyContent: "center", transform: [...shift(TILE_DEPTH), { translateY: from(0, -BREATH.lift) }, { scale: from(1, BREATH.scale) }] },
          ]}
        >
          <Icon accessible={false} size={BREATH.tileIcon} color={palette.accentText} strokeWidth={iconStroke.quiet} />
        </Animated.View>
      </Animated.View>
    </View>
  );
}

// The browser keeps a finger's vertical pan for the page and leaves the sideways one to the picture.
const SIDEWAYS = { touchAction: "pan-y" } as ViewStyle;

/**
 * What a screen says when it has nothing to show, and the way out of it. It
 * grows to centre itself, so on a tall window the sentence is not left against
 * the header with the page empty beneath it; on a phone it is the padded block
 * it would have been anyway. It does not animate in: it is what a page is,
 * and a page does not replay an entrance on every visit (`docs/UI.md` section 21).
 */
export function EmptyState({
  icon,
  title,
  hint,
  action,
  secondary,
  skeleton,
}: {
  icon: LucideIcon;
  title: string;
  hint: string;
  action?: ReactNode;
  /** The other way out, under the first. */
  secondary?: ReactNode;
  /** A tab's: until the first pull, its cards, led by the soft mark (`true`) or a tile this size. */
  skeleton?: true | number;
}) {
  const { palette } = useTheme();
  const pulled = usePulledOnce();
  if (skeleton != null && !pulled) return <CardsSkeleton tile={skeleton} />;
  return (
    <View style={{ flexGrow: 1, justifyContent: "center", padding: spacing.xxl, alignItems: "center", gap: spacing.sm }}>
      <BreathingPicture icon={icon} />
      <Text accessibilityRole="header" aria-level={2} style={[type.heading, { color: palette.text, textAlign: "center" }]}>
        {title}
      </Text>
      <Body muted style={{ textAlign: "center" }}>
        {hint}
      </Body>
      {action ? <View style={{ marginTop: spacing.md }}>{action}</View> : null}
      {secondary}
    </View>
  );
}
