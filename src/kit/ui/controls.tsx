/**
 * What is pressed or read as a value: the check, the switch, the progress bar, the choice tile and the buttons.
 * Apart from `components.tsx`, which re-exports it, so the screen frame and the controls change separately.
 */

import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { Animated, Easing, type LayoutChangeEvent, Platform, type PressableStateCallbackType, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { curve, useReducedMotion, useSpringTo } from "./motion";
import { alpha, appearanceTile, borderWidth, buttonWork, checkMark, chip, circle, controlSize, disabledPrimary, field as fieldSize, iconSize, iconStroke, maxFontScale, motion, offset, optionTile, type Palette, pillButton, progressBar, radius, shine, spacing, themeShadow, toggleSize, type, useTheme, weight } from "../../ui/theme";
import Check from "lucide-react-native/icons/check";
import { tr } from "../../i18n/tr";
import { budgetLevel, springOver } from "./control-rules";
import { errorNotice, selectionTap, successNotice, warningNotice } from "./haptics";
import { Press } from "./press";
import { webKeys } from "./keys";
import Minus from "lucide-react-native/icons/minus";
import { interactionSurface } from "./interaction";
import type { LucideIcon } from "lucide-react-native";
import { FOCUS_BOX } from "./focus-ring";
import { SuccessMark, SuccessPop } from "./states";

const ON_UI = Platform.OS !== "web";

const checkCircle = {
  width: controlSize.check,
  height: controlSize.check,
  borderRadius: circle(controlSize.check),
  alignItems: "center",
  justifyContent: "center",
} as const;

/** The empty ring, or the filled circle and its tick popping in: a thing done and a thing chosen are one mark. */
export function CheckMark({ checked }: { checked: boolean }) {
  const { palette } = useTheme();
  return checked ? (
    <SuccessPop>
      <View style={[checkCircle, { backgroundColor: palette[checkMark.fill] }]}>
        <Check accessible={false} size={iconSize.compact} color={palette[checkMark.ink]} strokeWidth={iconStroke.mark} />
      </View>
    </SuccessPop>
  ) : (
    <View style={[checkCircle, { borderWidth: borderWidth.selected, borderColor: palette.controlBorder }]} />
  );
}

const THUMB = { width: toggleSize.thumb.width, height: toggleSize.thumb.height, borderRadius: toggleSize.thumb.radius } as const;

/**
 * The track fills with the brand as the thumb springs across, on carries a tick and off a dash so the
 * state never rests on colour alone, and the thumb is a lens with a hairline
 * and a shadow, which swells under a finger. It is only the control: the row beside it names it
 * (`ToggleRow`), and the label here is what a screen reader hears.
 */
export function Toggle({ value, onValueChange, label, disabled = false }: { value: boolean; onValueChange: (value: boolean) => void; label: string; disabled?: boolean }) {
  const { palette } = useTheme();
  const [progress] = useState(() => new Animated.Value(value ? 1 : 0));
  const [swell] = useState(() => new Animated.Value(1));
  const reducedMotion = useReducedMotion();
  useSpringTo(progress, value ? 1 : 0);
  const hold = (down: boolean) => {
    if (reducedMotion) return swell.setValue(1);
    Animated.spring(swell, { toValue: down ? toggleSize.held : 1, useNativeDriver: ON_UI, ...motion.spring.press }).start();
  };
  const flip = () => {
    if (disabled) return;
    selectionTap();
    onValueChange(!value);
  };
  const lit = value && !disabled;
  return (
    <Press
      accessibilityRole="switch"
      accessibilityLabel={label}
      aria-checked={value}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={flip}
      onPressIn={() => hold(true)}
      onPressOut={() => hold(false)}
      {...webKeys({ " ": flip }, { repeats: false })}
      style={{ minHeight: controlSize.minimumTarget, justifyContent: "center" }}
    >
      <View
        style={{
          width: toggleSize.width,
          height: toggleSize.height,
          borderRadius: toggleSize.radius,
          // Inside the border, so the thumb sits `padding` from the track's edge.
          paddingHorizontal: toggleSize.padding - borderWidth.outline,
          overflow: "hidden",
          justifyContent: "center",
          backgroundColor: palette.surfaceStrong,
          borderWidth: borderWidth.outline,
          borderColor: lit ? palette.primary : palette.controlBorder,
        }}
      >
        {/* The fill fades over a still track rather than tweening its colour,
            which keeps the spring on the native driver. */}
        {disabled ? null : <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: palette.primary, opacity: progress }]} />}
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { paddingHorizontal: toggleSize.glyphInset - borderWidth.outline, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }]}
        >
          <Check accessible={false} size={toggleSize.glyph} color={lit ? palette.onPrimary : "transparent"} strokeWidth={iconStroke.mark} />
          <Minus accessible={false} size={toggleSize.glyph} color={!value && !disabled ? palette.textSecondary : "transparent"} strokeWidth={iconStroke.mark} />
        </View>
        <Animated.View
          style={{
            ...THUMB,
            // One knob by day and by night, on and off: the tick and the dash say the state, a knob that changed colour said it backwards.
            // Its ring is what parts it from the track, where white on a pale track or a pale accent would not.
            backgroundColor: shine,
            borderWidth: borderWidth.outline,
            borderColor: lit ? palette.onPrimary : palette.controlBorder,
            ...themeShadow.toggleThumb(palette),
            transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [0, toggleSize.travel] }) }, { scale: swell }],
          }}
        />
      </View>
    </Press>
  );
}

/**
 * A share filling on the spring from wherever it was last drawn, never from
 * zero (`docs/UI.md` section 21). Decoration: the figure beside it is the text.
 * `tall` is for a summary card's headline figure. `budget` is the tallest and takes the colour of what the
 * share has reached; on its way up past a level it is felt once and tells `onCross`, whose caller says it aloud.
 */
export function ProgressBar({ value, color, tall = false, budget = false, onCross }: { value: number; color?: string; tall?: boolean; budget?: boolean; onCross?: (level: "warn" | "over") => void }) {
  const { palette } = useTheme();
  const [width, setWidth] = useState(0);
  // Past the end the fill would slide off the track's left side.
  const share = Math.min(1, value);
  const [progress] = useState(() => new Animated.Value(share));
  useSpringTo(progress, share);
  const level = budget ? budgetLevel(value) : null;
  const reached = useRef(level);
  useEffect(() => {
    const before = reached.current;
    reached.current = level;
    if (level == null || level === before || before === "over") return;
    if (level === "over") errorNotice();
    else warningNotice();
    onCross?.(level);
  }, [level, onCross]);
  const height = budget ? progressBar.budget : tall ? progressBar.tall : progressBar.height;
  const fill = level === "over" ? palette.error : level === "warn" ? palette.warning : (color ?? palette.primary);
  return (
    <View
      accessible={false}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={{ height, borderRadius: circle(height), backgroundColor: budget ? palette.surfaceStrong : palette.surfaceAlt, overflow: "hidden" }}
    >
      {/* Slid in from the left rather than widened, so the spring runs on the
          native driver and the rounded end stays round. Not there until measured:
          a width that arrived mid-spring left an iPhone's bar drawn full. */}
      {width ? (
        <Animated.View
          style={{
            height,
            borderRadius: circle(height),
            backgroundColor: fill,
            transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [-width, 0] }) }],
          }}
        />
      ) : null}
    </View>
  );
}

/**
 * What makes a pressable one answer of a radio group: its role and state, and
 * a press that touches and answers only when it is not the answer already.
 */
export function radioChoice({ label, hint, selected, disabled = false, onPress }: { label: string; hint?: string; selected: boolean; disabled?: boolean; onPress: () => void }) {
  return {
    accessibilityRole: "radio",
    accessibilityLabel: label,
    accessibilityHint: hint,
    "aria-checked": selected,
    accessibilityState: { checked: selected, disabled },
    disabled,
    onPress: () => {
      if (selected) return;
      selectionTap();
      onPress();
    },
  } as const;
}

/** The disc in the corner of a tile that holds a picture. Without `ink` it is the bare dot a palette's tile shows before it is chosen. */
export function CornerDisc({ fill, ink }: { fill: string; ink?: string }) {
  return (
    <View
      style={{
        position: "absolute",
        right: spacing.sm,
        top: spacing.sm,
        width: appearanceTile.dot,
        height: appearanceTile.dot,
        borderRadius: circle(appearanceTile.dot),
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: fill,
      }}
    >
      {ink ? <Check accessible={false} size={appearanceTile.checkIcon} color={ink} strokeWidth={appearanceTile.checkStroke} /> : null}
    </View>
  );
}

/** Where a chosen tile's tick goes (`optionTile`). A row keeps its room before it is chosen, so the words never re-wrap. */
function TileTick({ row, pictured, selected, disabled, palette }: { row: boolean; pictured: boolean; selected: boolean; disabled: boolean; palette: Palette }) {
  if (row) return <Check accessible={false} size={optionTile.tick} color={!selected ? "transparent" : disabled ? palette.textSecondary : palette.primary} strokeWidth={iconStroke.mark} />;
  if (!selected || !pictured) return null;
  return disabled ? <CornerDisc fill={palette.surfaceStrong} ink={palette.textSecondary} /> : <CornerDisc fill={palette[checkMark.fill]} ink={palette[checkMark.ink]} />;
}

/**
 * One tile, one answer. The shell will not let a caller change the box when
 * it is chosen — a bolder label or a ring that took room would re-wrap the row —
 * so the accent's ring, its tint and the accessible state carry the choice, and a tick
 * where it covers nothing (`optionTile`). Pressed again, a
 * chosen tile does nothing: no touch, and no write for its caller to make.
 */
export function ChoiceTile({
  label,
  accessibilityLabel,
  accessibilityHint,
  description,
  selected,
  onPress,
  disabled = false,
  children,
  layout = "stack",
  minHeight,
  basis,
  surface,
}: {
  label: string;
  /** What a screen reader hears, where the label is short for the eye: "Pzt" is "Pazartesi". */
  accessibilityLabel?: string;
  accessibilityHint?: string;
  description?: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
  children?: ReactNode;
  /** `stack` puts the content over the label; `row` beside it. */
  layout?: "stack" | "row";
  minHeight: number;
  /** `flexBasis` for a wrapping grid; omit to share the row evenly. */
  basis?: `${number}%`;
  /** Draw in a palette the app is not wearing — the appearance card previews its choices. */
  surface?: Palette;
}) {
  const { palette } = useTheme();
  const p = surface ?? palette;
  const row = layout === "row";
  const chosen = selected && !disabled;
  const edge = chosen ? borderWidth.selected : borderWidth.outline;
  return (
    <Press
      {...radioChoice({ label: accessibilityLabel ?? label, hint: accessibilityHint, selected, disabled, onPress })}
      style={(state) => ({
        flexGrow: 1,
        flexBasis: basis ?? 0,
        minWidth: 0,
        minHeight,
        // The edge comes out of the padding, so a tile keeps its box as it is chosen.
        padding: spacing.sm + borderWidth.selected - edge,
        gap: row ? spacing.md : spacing.xs,
        flexDirection: row ? "row" : "column",
        alignItems: "center",
        justifyContent: "center",
        borderRadius: radius.md,
        borderWidth: edge,
        borderColor: chosen ? p.primary : p.controlBorder,
        // Disabled is said in colour, never by fading: a refused control still explains itself.
        ...interactionSurface(p, state, {
          base: chosen ? p.primary + alpha.selectedTint : p.surfaceAlt,
          enabled: !disabled,
        }),
      })}
    >
      {children}
      <View style={row ? { flex: 1, minWidth: 0, justifyContent: "center" } : { minWidth: 0 }}>
        <Text
          style={[
            description ? type.body : type.small,
            {
              color: disabled ? p.textSecondary : selected ? p.textStrong : p.text,
              fontWeight: weight.semibold,
              textAlign: row ? "left" : "center",
              flexShrink: 1,
            },
          ]}
        >
          {label}
        </Text>
        {description ? (
          <Text style={[type.small, { color: p.textSecondary, marginTop: offset.tuck, textAlign: row ? "left" : "center", flexShrink: 1 }]}>
            {description}
          </Text>
        ) : null}
      </View>
      <TileTick row={row} pictured={children != null} selected={selected} disabled={disabled} palette={p} />
    </Press>
  );
}

/**
 * What a chip paints inside its 44-point box (`FOCUS_BOX`): the pill, filled with the accent once chosen. A refused
 * one has no fill and a fainter edge: its ink is the quietest that reads already, so ink cannot say it.
 */
export function chipPill(palette: Palette, state: PressableStateCallbackType, selected: boolean, disabled = false): ViewStyle {
  return {
    minHeight: controlSize.compact,
    paddingHorizontal: chip.padX,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs + offset.tight,
    borderRadius: chip.radius,
    borderWidth: borderWidth.outline,
    borderColor: disabled ? palette.border : selected ? palette.primary : palette.controlBorder,
    ...interactionSurface(palette, state, { base: disabled ? undefined : selected ? palette.primary : palette.surfaceAlt, enabled: !disabled }),
  };
}

type ButtonVariant = "primary" | "secondary" | "ghost";

function buttonLook(palette: Palette, variant: ButtonVariant, quiet: boolean): { background?: string; foreground: string; boxShadow?: string } {
  if (variant === "primary") {
    if (!quiet) return { background: palette.primary, foreground: palette.onPrimary, boxShadow: pillButton.topLight };
    // The edge is a shadow, which takes no room: a border would resize the button as it is enabled.
    const edge = `inset 0 0 0 ${disabledPrimary.edgeWidth}px ${palette[disabledPrimary.edge]}${disabledPrimary.edgeAlpha}`;
    return { background: palette[disabledPrimary.fill], foreground: palette[disabledPrimary.label], boxShadow: edge };
  }
  if (variant === "secondary") return { background: palette.surfaceAlt, foreground: quiet ? palette.textSecondary : palette.text };
  return { foreground: quiet ? palette.textSecondary : palette.accentText };
}

/**
 * One face of a working button: it arrives from below and leaves at the top. `stays` keeps a face that has left
 * in the layout, unseen; any other is unmounted, so a hidden spinner turns for nobody.
 */
function Roll({ shown, stays = false, from = 1, ms = motion.springWindow.entrance, style, children }: { shown: boolean; stays?: boolean; from?: number; ms?: number; style: ViewStyle; children: ReactNode }) {
  const reducedMotion = useReducedMotion();
  // 0 is below, 1 in place and 2 above.
  const [place] = useState(() => new Animated.Value(shown ? 1 : 0));
  const was = useRef(shown);
  const [left, setLeft] = useState(!shown);
  if (shown && left) setLeft(false);
  useEffect(() => {
    const same = was.current === shown;
    was.current = shown;
    if (reducedMotion) return place.setValue(shown ? 1 : 0);
    if (same) return;
    if (shown) {
      place.setValue(0);
      Animated.spring(place, { toValue: 1, useNativeDriver: ON_UI, ...springOver(ms) }).start();
    } else {
      Animated.timing(place, { toValue: 2, duration: motion.standard, easing: Easing.inOut(Easing.quad), useNativeDriver: ON_UI }).start(({ finished }) => {
        if (finished) setLeft(true);
      });
    }
  }, [shown, place, ms, reducedMotion]);
  if (!stays && !shown && (left || reducedMotion)) return null;
  const inputRange = [0, 1, 2];
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: place.interpolate({ inputRange, outputRange: [0, 1, 0] }),
          transform: [
            { translateY: place.interpolate({ inputRange, outputRange: [buttonWork.travel, 0, -buttonWork.travel] }) },
            { scale: place.interpolate({ inputRange, outputRange: [from, 1, 1] }) },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

const spinnerStyles = StyleSheet.create({
  // The browser turns it on its own clock, as react-native-web's ActivityIndicator does: `Animated` would redraw it from JS on every frame of the wait.
  turning: {
    animationKeyframes: [{ "0%": { transform: "rotate(0deg)" }, "100%": { transform: "rotate(360deg)" } }],
    animationDuration: `${buttonWork.turn}ms`,
    animationTimingFunction: "linear",
    animationIterationCount: "infinite",
  } as ViewStyle,
});

/** The open ring that says work is running; it stands still where motion is reduced. */
export function Spinner({ color, size = buttonWork.spinner, stroke = buttonWork.stroke }: { color: string; size?: number; stroke?: number }) {
  const reducedMotion = useReducedMotion();
  const [turn] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!ON_UI || reducedMotion) return;
    const loop = Animated.loop(Animated.timing(turn, { toValue: 1, duration: buttonWork.turn, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [turn, reducedMotion]);
  const ring = [{ width: size, height: size, borderRadius: circle(size), borderWidth: stroke }, { borderColor: color, borderTopColor: "transparent" }];
  if (!ON_UI) return <View style={[ring, !reducedMotion && spinnerStyles.turning]} />;
  return <Animated.View style={[ring, { transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }) }] }]} />;
}

/** What a button shows: its label, the wait, or the mark, which gives way to the label by itself however long `done` stays set. */
function useButtonPhase(loading: boolean, done: boolean): "rest" | "work" | "done" {
  const [read, setRead] = useState(false);
  useEffect(() => {
    if (!done) return;
    successNotice();
    const timer = setTimeout(() => setRead(true), buttonWork.doneHold);
    return () => {
      clearTimeout(timer);
      setRead(false);
    };
  }, [done]);
  return done && !read ? "done" : loading ? "work" : "rest";
}

/**
 * The main button's fill while it works: its two ends come together round the ring and part again once the tick is
 * read. Two circles and a bar that thins between them, since a width that shrinks lays the page out every frame.
 * `drawn` is `null` once it is a whole button again, which then wears its own fill.
 */
function useWorkRing(main: boolean, phase: "rest" | "work" | "done", fill: string): { drawn: ReactNode; onLayout: (event: LayoutChangeEvent) => void } {
  const reducedMotion = useReducedMotion();
  const works = main && !reducedMotion && phase !== "rest";
  const [pull] = useState(() => new Animated.Value(0));
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [drawn, setDrawn] = useState(false);
  if (works && !drawn) setDrawn(true);
  useEffect(() => {
    if (!drawn) return;
    const moving = Animated.timing(pull, { toValue: works ? 1 : 0, duration: buttonWork.ring, easing: curve(motion.webEase), useNativeDriver: ON_UI });
    moving.start(({ finished }) => finished && !works && setDrawn(false));
    return () => moving.stop();
  }, [works, drawn, pull]);
  return { drawn: drawn && box.width > box.height ? <WorkRing size={box} pull={pull} fill={fill} /> : null, onLayout: ({ nativeEvent: { layout } }) => setBox({ width: layout.width, height: layout.height }) };
}

function WorkRing({ size: { width, height }, pull, fill }: { size: { width: number; height: number }; pull: Animated.Value; fill: string }) {
  const travel = (width - height) / 2;
  const end = { position: "absolute", top: 0, width: height, height, borderRadius: circle(height), backgroundColor: fill } as const;
  const to = (x: number) => ({ transform: [{ translateX: pull.interpolate({ inputRange: [0, 1], outputRange: [0, x] }) }] });
  return (
    <View aria-hidden style={[StyleSheet.absoluteFill, { pointerEvents: "none" }]}>
      <Animated.View style={{ position: "absolute", top: 0, bottom: 0, left: circle(height), right: circle(height), backgroundColor: fill, transform: [{ scaleX: pull.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }] }} />
      <Animated.View style={[end, { left: 0 }, to(travel)]} />
      <Animated.View style={[end, { right: 0 }, to(-travel)]} />
    </View>
  );
}

const FACE = { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" } as const;

/**
 * `primary` for the one action a surface is for, `secondary`
 * for an action beside something else (a row's "Şimdi Güncelle"), `ghost` for
 * the way out. `loading` holds the button while its work runs, and `done` then answers with a tick; a main button
 * draws together into a ring meanwhile. The label keeps its room, so the page around it stays still.
 */
export function Button({
  label,
  accessibilityLabel = label,
  testID,
  onPress,
  variant = "primary",
  disabled = false,
  loading,
  done,
  icon: Icon,
  size = "md",
  expanded,
}: {
  label: string;
  /** What a screen reader hears, where the label leaves out which record it acts on. It keeps the label's words, which voice control listens for. */
  accessibilityLabel?: string;
  testID?: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  /** The work succeeded: the tick shows for `buttonWork.doneHold`, felt as a success, and the label returns. Clear it before the next press. */
  done?: boolean;
  icon?: LucideIcon;
  size?: "md" | "sm";
  /** Set on a button that shows and hides what follows it, as Helix's does. */
  expanded?: boolean;
}) {
  const { palette } = useTheme();
  const reducedMotion = useReducedMotion();
  const phase = useButtonPhase(loading === true, done === true);
  const works = loading !== undefined || done !== undefined;
  const small = size === "sm";
  const held = disabled || phase !== "rest";
  const look = buttonLook(palette, variant, disabled && phase === "rest");
  const ring = useWorkRing(variant === "primary" && !small, phase, palette.primary);
  const text = [small ? type.buttonCompact : type.button, { color: look.foreground, textAlign: "center", flexShrink: 1 }] as const;
  const face = { flexDirection: "row", gap: spacing.sm, alignItems: "center", justifyContent: "center" } as const;
  const content = (
    <>
      {Icon ? <Icon accessible={false} size={small ? iconSize.compact : iconSize.control} color={look.foreground} strokeWidth={iconStroke.regular} /> : null}
      <Text style={text}>{label}</Text>
    </>
  );
  return (
    <Press
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      aria-expanded={expanded}
      // react-native-web reads no `accessibilityState`.
      aria-busy={loading === true}
      accessibilityState={{ disabled: held, busy: loading === true, expanded }}
      disabled={held}
      onPress={onPress}
      wave={variant === "primary"}
      light={variant !== "primary"}
      onLayout={works ? ring.onLayout : undefined}
      style={(state) => ({
        ...interactionSurface(palette, state, { base: look.background, enabled: !held }),
        ...(ring.drawn ? { backgroundColor: "transparent" } : { boxShadow: look.boxShadow }),
        borderRadius: pillButton.radius,
        borderCurve: "continuous",
        paddingVertical: small ? spacing.sm : spacing.md,
        paddingHorizontal: pillButton.padX,
        // The box is the minimum target even when small: `hitSlop` does nothing on the web.
        minHeight: controlSize.minimumTarget,
        minWidth: works && !small ? buttonWork.minWidth : undefined,
        ...face,
      })}
    >
      {works ? (
        <>
          {ring.drawn}
          <Roll shown={phase === "rest"} stays ms={buttonWork.labelBack} style={{ ...face, flexShrink: 1 }}>
            {content}
          </Roll>
          <Roll shown={phase === "work"} style={FACE}>
            {reducedMotion ? <Text style={text}>{tr.feedback.sending}</Text> : <Spinner color={look.foreground} />}
          </Roll>
          <Roll shown={phase === "done"} from={buttonWork.enterScale} style={FACE}>
            <SuccessMark size={iconSize.tile} ink={look.foreground} />
          </Roll>
        </>
      ) : (
        content
      )}
    </Press>
  );
}

function iconFill(palette: Palette, { adds, tinted, inBar }: { adds: boolean; tinted: boolean; inBar: boolean }): string | undefined {
  if (adds) return palette.primary;
  if (tinted) return palette.primarySoft;
  return inBar ? undefined : palette.surfaceAlt;
}

/** Set by the pane a page's controls share: an `IconButton` in it draws neither a fill nor an edge of its own. */
export const InBar = createContext(false);

const floatSide = (field: boolean | "float") => (field === "float" ? { width: fieldSize.float.height, height: fieldSize.float.height } : null);

/**
 * The pressable box is the 44-point minimum, the chip
 * painted inside it the compact one. Its label is required, because an icon
 * alone says nothing to a screen reader — and a record's control names the
 * record. `text` writes words beside the icon, for a row that offers several of
 * one action, which the icon alone cannot tell apart.
 */
export function IconButton({
  icon: Icon,
  label,
  text,
  onPress,
  tone = "default",
  disabled = false,
  on,
  expanded,
  field = false,
}: {
  icon: LucideIcon;
  label: string;
  text?: string;
  /** Beside a text field: the chip is the field's own height, so the two line up top and bottom. `float` is the field whose name stands inside it. */
  field?: boolean | "float";
  onPress: () => void;
  tone?: "default" | "danger" | "primary";
  disabled?: boolean;
  /** A toggle's state: on fills the icon and the button, and a screen reader hears it pressed. */
  on?: boolean;
  /** A button that shows and hides what it controls, as `Button`'s `expanded` does. */
  expanded?: boolean;
}) {
  const { palette } = useTheme();
  const inBar = useContext(InBar);
  // The button that adds what the field beside it holds is that row's main one, and filled.
  const adds = field && tone === "primary";
  const tinted = on || (tone === "primary" && !inBar);
  const fill = iconFill(palette, { adds: adds && !disabled, tinted, inBar });
  // Red reads 3:1 on this fill, enough for the icon and not for words: those stay in the text's own ink.
  const color = disabled
    ? palette.textMuted
    : tone === "danger" ? palette.errorText : adds ? palette.onPrimary : tone === "primary" || on ? palette.accentText : text ? palette.text : palette.textSecondary;
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-pressed={on}
      aria-expanded={expanded}
      // A phone has no `aria-pressed` (React Native 0.86 maps none): there the state is `selected`.
      accessibilityState={Platform.OS === "web" ? { disabled, expanded } : { disabled, selected: on, expanded }}
      disabled={disabled}
      onPress={onPress}
      // Beside words the chip is as wide as they are, and the round scale would pull its ends in too far.
      round={!text}
      style={{ minWidth: controlSize.minimumTarget, minHeight: controlSize.minimumTarget, alignItems: "center", justifyContent: "center" }}
    >
      {(state) => (
        <View
          {...FOCUS_BOX}
          style={{
            width: text ? undefined : field ? fieldSize.height : controlSize.compact,
            height: field ? fieldSize.height : controlSize.compact,
            ...floatSide(field),
            paddingHorizontal: text ? spacing.md : undefined,
            flexDirection: "row",
            gap: spacing.xs,
            borderRadius: field ? fieldSize.radius : radius.full,
            ...interactionSurface(palette, state, { base: fill, enabled: !disabled }),
            alignItems: "center",
            justifyContent: "center",
            borderWidth: inBar ? 0 : StyleSheet.hairlineWidth,
            // The grey edge reads under 3:1 on the tint and on the pane around it; the accent parts from both.
            borderColor: tinted ? palette.primary : palette.controlBorder,
          }}
        >
          <Icon accessible={false} size={iconSize[text ? (inBar ? "control" : "compact") : inBar ? "tile" : "control"]} color={color} fill={on ? color : "none"} strokeWidth={iconStroke.regular} />
          {text ? (
            <Text maxFontSizeMultiplier={maxFontScale.measuredBox} style={[type.buttonCompact, { color: tone === "danger" && !disabled ? palette.text : color }]}>
              {text}
            </Text>
          ) : null}
        </View>
      )}
    </Press>
  );
}
