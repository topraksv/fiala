/**
 * An amount that rolls to its next value digit by digit, and the block a summary screen opens on. A roll keeps an
 * animated value for every column, so it is for the one figure a screen is about: an amount in a list row stays text.
 * Imported by its own path rather than through `components.tsx`, so an app that draws none carries none.
 */

import type { LucideIcon } from "lucide-react-native";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Easing, PixelRatio, Platform, StyleSheet, Text, useWindowDimensions, View, type StyleProp, type TextStyle, type ViewInstance, type ViewStyle } from "react-native";

import { digit, iconSize, iconStroke, maxFontScale, motion, offset, radius, spacing, type, useTheme, weight } from "../../ui/theme";
import { DIGIT_STRIP, isDigit, pairColumns, rollTo, rose } from "./digits";
import { pane } from "./glass";
import { useReduceTransparency } from "./glass-state";
import { useReducedMotion } from "./motion";
import { TiltLight } from "./tilt";

const ON_UI = Platform.OS !== "web";
const STRIP = [...DIGIT_STRIP].join("\n");

/** The browser fades a digit at the window's edges, in the air above and below a resting one. A phone has no mask and cuts it there. */
const AIR = `${Math.round((digit.row - 1) * 100)}%`;
const WINDOW = { overflow: "hidden", maskImage: ON_UI ? undefined : `linear-gradient(transparent, black ${AIR}, black calc(100% - ${AIR}), transparent)` } as ViewStyle;

/** Not selected on the web, where a copy would take every digit of every strip. */
const COLUMNS = { flexDirection: "row", flexWrap: "wrap", userSelect: "none" } as ViewStyle;

/** The digits' spring, quickened so a new column rests in `digit.enter.ms`. */
const PACE = motion.springWindow.digit / digit.enter.ms;
const ENTER = { mass: motion.spring.digit.mass, damping: motion.spring.digit.damping * PACE, stiffness: motion.spring.digit.stiffness * PACE * PACE };

interface Column {
  id: number;
  char: string;
  /** It came with a change, so it arrives; the columns of the first figure are simply there. */
  born: boolean;
  /** Which of the columns that roll, or that arrive, it is from the right: each starts `motion.digitStagger` after the one before. */
  rank: number;
}

interface Shown {
  value: string;
  up: boolean;
  columns: Column[];
  /** On their way out, each held at the place it had. */
  gone: (Column & { left: number })[];
}

function first(value: string): Shown {
  return { value, up: true, columns: [...value].map((char, id) => ({ id, char, born: false, rank: 0 })), gone: [] };
}

function advance(shown: Shown, value: string, leftOf: (id: number) => number): Shown {
  const { columns: pairs, gone } = pairColumns(shown.value, value);
  let id = Math.max(-1, ...shown.columns.map((column) => column.id), ...shown.gone.map((column) => column.id));
  let rolled = 0;
  let arrived = 0;
  const columns = pairs.map(({ char }) => ({ id: 0, char, born: false, rank: 0 }));
  for (let index = pairs.length - 1; index >= 0; index -= 1) {
    const { char, from } = pairs[index]!;
    const was = from == null ? null : shown.columns[from]!;
    if (!was) columns[index] = { id: (id += 1), char, born: true, rank: arrived++ };
    else columns[index] = { ...was, char, rank: was.char === char ? 0 : rolled++ };
  }
  return { value, up: rose(shown.value, value), columns, gone: gone.map((index) => ({ ...shown.columns[index]!, left: leftOf(shown.columns[index]!.id) })) };
}

/** `size` and `row` are in the screen's own points: text scaled again by the system would leave its strip's rows. */
interface Glyphs {
  row: number;
  size: number;
  text: StyleProp<TextStyle>;
}

/** The digit in the window of its column: a change rolls the strip there through the digits between, from wherever it stands. */
function DigitStrip({ value, up, rank, still, glyphs }: { value: number; up: boolean; rank: number; still: boolean; glyphs: Glyphs }) {
  const [at] = useState(() => new Animated.Value(value));
  const rested = useRef(value);
  useEffect(() => {
    if (rested.current === value) return;
    rested.current = value;
    if (still) return at.setValue(value);
    at.stopAnimation((place) => {
      const { from, to } = rollTo(place, value, up);
      at.setValue(from);
      Animated.spring(at, { toValue: to, delay: rank * motion.digitStagger, useNativeDriver: ON_UI, ...motion.spring.digit }).start();
    });
  }, [at, value, up, rank, still]);
  return (
    <View style={{ ...WINDOW, height: glyphs.row }}>
      {/* Its height is stated: a phone lays a text out within its box's height, which is one row. */}
      <Animated.Text allowFontScaling={false} style={[glyphs.text, { height: DIGIT_STRIP.length * glyphs.row, transform: [{ translateY: at.interpolate({ inputRange: [0, 1], outputRange: [0, -glyphs.row] }) }] }]}>
        {STRIP}
      </Animated.Text>
    </View>
  );
}

/** Coming in or going out: `life` runs 0 to 1, from `shift` of the font size away and `scale` of its size, or to it. */
function passing(life: Animated.Value, going: boolean, away: number, small: number) {
  const range = (there: number, home: number) => life.interpolate({ inputRange: [0, 1], outputRange: going ? [home, there] : [there, home] });
  return { opacity: range(0, 1), transform: [{ translateY: range(away, 0) }, { scale: range(small, 1) }] };
}

function FigureColumn({
  column,
  turn,
  up,
  still,
  glyphs,
  left,
  onNode,
  onGone,
}: {
  column: Column;
  /** The figure's value: a new one is when a column's place can have changed. */
  turn: string;
  up: boolean;
  still: boolean;
  glyphs: Glyphs;
  /** Set on a column that is leaving: the place it holds until it is gone. */
  left?: number;
  onNode: (id: number, node: ViewInstance | null) => void;
  onGone: (id: number) => void;
}) {
  const { id, char, born, rank } = column;
  const going = left !== undefined;
  const node = useRef<ViewInstance | null>(null);
  const place = useRef<number | null>(null);
  const [slide] = useState(() => new Animated.Value(0));
  const [arriving] = useState(() => new Animated.Value(born && !still ? 0 : 1));
  const [leaving] = useState(() => new Animated.Value(0));

  // Before the paint: the column stands where it stood, then slides to the place the new figure gives it.
  useLayoutEffect(() => {
    const was = place.current;
    const now = node.current?.offsetLeft ?? 0;
    place.current = now;
    if (still || going || was == null || was === now) return;
    slide.setValue(was - now);
    Animated.spring(slide, { toValue: 0, useNativeDriver: ON_UI, ...motion.spring.digit }).start();
  }, [turn, still, going, slide]);

  useEffect(() => {
    if (!born) return;
    if (still) return arriving.setValue(1);
    Animated.spring(arriving, { toValue: 1, delay: rank * motion.digitStagger, useNativeDriver: ON_UI, ...ENTER }).start();
  }, [born, still, rank, arriving]);

  useEffect(() => {
    if (!going) return;
    const animation = Animated.timing(leaving, { toValue: 1, duration: still ? 0 : digit.leave.ms, easing: Easing.in(Easing.quad), useNativeDriver: ON_UI });
    animation.start(({ finished }) => {
      if (finished) onGone(id);
    });
    return () => animation.stop();
  }, [going, still, leaving, onGone, id]);

  const { shift, scale } = going ? digit.leave : digit.enter;
  const out: ViewStyle | null = going ? { position: "absolute", top: 0, left } : null;
  return (
    <Animated.View
      ref={(view) => {
        node.current = view;
        onNode(id, view);
      }}
      style={[out, { transform: [{ translateX: slide }] }]}
    >
      <Animated.View style={born || going ? passing(going ? leaving : arriving, going, (up === going ? -shift : shift) * glyphs.size, scale) : null}>
        {isDigit(char) ? (
          <DigitStrip value={Number(char)} up={up} rank={rank} still={still} glyphs={glyphs} />
        ) : (
          <Text allowFontScaling={false} style={glyphs.text}>
            {/* A lone space would collapse to nothing on the web. */}
            {char === " " ? "\u00a0" : char}
          </Text>
        )}
      </Animated.View>
    </Animated.View>
  );
}

/**
 * `value` is the whole figure as it is written, its sign and currency with it, and `label` what a screen reader
 * hears in place of its columns. A change rolls each digit the way the amount went; where motion is reduced the
 * new figure is there at once. Text at a large size wraps the columns onto a second line rather than cutting them.
 */
export function Figure({ value, label, style }: { value: string; label: string; style?: StyleProp<TextStyle> }) {
  const still = useReducedMotion();
  const { fontScale } = useWindowDimensions();
  const [shown, setShown] = useState(() => first(value));
  const nodes = useRef(new Map<number, ViewInstance>());
  const [onNode] = useState(() => (id: number, node: ViewInstance | null) => void (node ? nodes.current.set(id, node) : nodes.current.delete(id)));
  const [onGone] = useState(() => (id: number) => setShown((now) => ({ ...now, gone: now.gone.filter((column) => column.id !== id) })));

  // In a layout effect, so the change is on the screen in the frame its value arrived in: a leaving column has to be asked where it stands.
  useLayoutEffect(() => {
    setShown((now) => (now.value === value ? now : advance(now, value, (id) => nodes.current.get(id)?.offsetLeft ?? 0)));
  }, [value]);

  const written = { ...type.amount, ...StyleSheet.flatten(style) };
  const size = written.fontSize * Math.min(fontScale, maxFontScale.measuredBox);
  // A whole number of the screen's pixels: Android rounds a line's height up to one, and twenty rows would add up the difference.
  const row = PixelRatio.roundToNearestPixel(size * digit.row);
  const glyphs: Glyphs = { row, size, text: [written, { fontSize: size, lineHeight: row, fontVariant: ["tabular-nums"], includeFontPadding: false }] };
  const shared = { turn: shown.value, up: shown.up, still, glyphs, onNode, onGone };
  return (
    // An `img` on the web, where a plain box takes no name.
    <View accessible accessibilityRole={Platform.OS === "web" ? "image" : "text"} accessibilityLabel={label}>
      <View aria-hidden style={COLUMNS}>
        {shown.columns.map((column) => (
          <FigureColumn key={column.id} column={column} {...shared} />
        ))}
        {shown.gone.map((column) => (
          <FigureColumn key={column.id} column={column} left={column.left} {...shared} />
        ))}
      </View>
    </View>
  );
}

/** One of the few amounts a hero is made of. `color` is the state's ink; `icon` says the state beside it, which never rests on colour alone. */
export interface HeroPart {
  label: string;
  value: string;
  color?: string;
  icon?: LucideIcon;
}

/**
 * The figure a summary screen is about: its name over it with a pill beside the name, what it is heading for
 * (`under`) straight below, the amounts it is made of under that, and the one action it leads to. `label` is what a screen reader hears for the figure.
 */
export function HeroFigure({ eyebrow, value, label, pill, under, trio, action }: { eyebrow: string; value: string; label: string; pill?: ReactNode; under?: ReactNode; trio?: readonly HeroPart[]; action?: ReactNode }) {
  const { palette, scheme } = useTheme();
  const flat = useReduceTransparency();
  return (
    <View style={{ gap: spacing.md }}>
      <View style={{ gap: spacing.xs }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: spacing.sm }}>
          <Text style={[type.small, { color: palette.textSecondary, fontWeight: weight.semibold }]}>{eyebrow}</Text>
          {pill}
        </View>
        <Figure value={value} label={label} style={{ color: palette.textStrong }} />
      </View>
      {under}
      {trio?.length ? (
        <View style={{ ...pane(scheme, "card", flat), borderRadius: radius.xl, borderCurve: "continuous", flexDirection: "row", flexWrap: "wrap", overflow: "hidden" }}>
          <TiltLight />
          {trio.map(({ label: name, value: amount, color, icon: Icon }, at) => (
            <View
              key={name}
              accessible
              style={{ flexGrow: 1, minWidth: "30%", paddingVertical: spacing.md, paddingHorizontal: spacing.sm, gap: offset.tight, borderLeftWidth: at === 0 ? 0 : StyleSheet.hairlineWidth, borderLeftColor: palette.border }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.xs }}>
                {Icon ? <Icon accessible={false} size={iconSize.compact} color={palette.textSecondary} strokeWidth={iconStroke.mark} /> : null}
                <Text style={[type.small, { color: palette.textSecondary }]}>{name}</Text>
              </View>
              <Text style={[type.button, { color: color ?? palette.textStrong, fontVariant: ["tabular-nums"] }]}>{amount}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {action}
    </View>
  );
}
