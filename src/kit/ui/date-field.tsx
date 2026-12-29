/**
 * A field whose month opens in place under it, so a date is picked and never typed. Imported by its own path: an app
 * with no date carries none of it.
 */

import { useEffect, useEffectEvent, useRef, useState, type ReactNode, type RefObject } from "react";
import { AccessibilityInfo, Animated, Platform, Pressable, Text, View, type ViewInstance } from "react-native";
import CalendarDays from "lucide-react-native/icons/calendar-days";
import ChevronLeft from "lucide-react-native/icons/chevron-left";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import X from "lucide-react-native/icons/x";

import { tr } from "../../i18n/tr";
import { borderWidth, circle, controlSize, field, iconSize, iconStroke, maxFontScale, motion, spacing, type, useTheme } from "../../ui/theme";
import { addMonthsToKey, monthCells, monthKeyOf, todayISO, type ISODate } from "../domain/dates";
import { rowsOf } from "./components";
import { IconButton } from "./controls";
import { fieldAccessoryStyle, FieldError, FieldLabel } from "./fields";
import { FOCUS_BOX } from "./focus-ring";
import { errorNotice, selectionTapIfChanged } from "./haptics";
import { interactionSurface } from "./interaction";
import { isReducedMotion, springTo, useReducedMotion } from "./motion";
import { Press } from "./press";
import { useRevealed } from "./reveal";

const WEEK = 7;
const WEB = Platform.OS === "web";
const ICON_RIGHT = spacing.xs + (controlSize.minimumTarget - iconSize.control) / 2;

interface Range {
  /** The earliest and the latest day that can be picked, both included. */
  min?: ISODate;
  max?: ISODate;
}

export function DateField({
  label,
  value,
  onChange,
  onClear,
  placeholder = tr.calendar.pick,
  error,
  ...range
}: Range & {
  label: string;
  value: ISODate | null;
  onChange: (day: ISODate) => void;
  /** Given, a date that is set can be taken away. */
  onClear?: () => void;
  /** What the field says while it holds no date. */
  placeholder?: string;
  /** Why the date it holds was refused, said under the field. */
  error?: string | null;
}) {
  const { palette } = useTheme();
  const face = useRef<ViewInstance>(null);
  const [open, setOpen] = useState(false);
  // Drawn past its closing, until its way out has run.
  const [drawn, setDrawn] = useState(false);
  if (open && !drawn) setDrawn(true);
  const close = () => {
    setOpen(false);
    focusOn(face.current);
  };
  useEscape(open, face, close);
  const shown = value ? tr.calendar.day(value) : placeholder;
  const clears = onClear != null && value != null;
  const edge = open ? borderWidth.selected : borderWidth.outline;
  return (
    <View>
      <FieldLabel>{label}</FieldLabel>
      <View>
        <Pressable
          ref={face}
          accessibilityRole="button"
          accessibilityLabel={tr.common.withDetail(label, shown)}
          aria-expanded={open}
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen(!open)}
          style={(state) => ({
            minHeight: field.height,
            // As a text field in focus: the edge thickens out of the padding, so the date stays where it is.
            borderWidth: edge,
            borderColor: error ? palette.error : open ? palette.focus : palette.controlBorder,
            borderRadius: field.radius,
            paddingLeft: field.padX - edge,
            // Its icon stands where a text field's own button centres one.
            paddingRight: ICON_RIGHT - edge,
            paddingVertical: spacing.md - edge,
            flexDirection: "row",
            alignItems: "center",
            ...interactionSurface(palette, state, { base: palette.surfaceAlt }),
          })}
        >
          <Text style={[type.field, { flex: 1, color: value ? palette.text : palette.textSecondary }]}>{shown}</Text>
          <View style={{ marginLeft: clears ? controlSize.minimumTarget : spacing.sm }}>
            <CalendarDays accessible={false} size={iconSize.control} color={palette.textSecondary} strokeWidth={iconStroke.regular} />
          </View>
        </Pressable>
        {/* Laid over the face rather than inside it: a button in a button is neither to a screen reader. */}
        {clears ? (
          <Press
            accessibilityRole="button"
            accessibilityLabel={tr.calendar.clear(label)}
            onPress={() => {
              onClear();
              focusOn(face.current);
            }}
            round
            style={(state) => ({ ...fieldAccessoryStyle(palette, state), right: ICON_RIGHT + iconSize.control })}
          >
            <X accessible={false} size={iconSize.control} color={palette.textSecondary} strokeWidth={iconStroke.regular} />
          </Press>
        ) : null}
      </View>
      {error ? <FieldError text={error} /> : null}
      {drawn ? (
        <Unfold open={open} onGone={() => setDrawn(false)}>
          <Month
            value={value}
            {...range}
            onPick={(day) => {
              selectionTapIfChanged(value, day);
              onChange(day);
              close();
            }}
          />
        </Unfold>
      ) : null}
    </View>
  );
}

/** What was pressed goes away with the month, and focus with it: the field takes it back. */
function focusOn(target: ViewInstance | null): void {
  if (!target) return;
  if (WEB) (target as unknown as HTMLElement).focus();
  else AccessibilityInfo.sendAccessibilityEvent(target, "focus");
}

/**
 * Escape closes the month and nothing around it. react-native-web closes a Modal on the document's keyup, so this one
 * is taken on its way down to it, wherever in the sheet focus stands, and left alone while another modal is on top.
 */
export function useEscape(open: boolean, within: RefObject<ViewInstance | null>, onEscape: () => void): void {
  const escaped = useEffectEvent(onEscape);
  useEffect(() => {
    if (!open || !WEB) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const top = Array.from(document.querySelectorAll('[aria-modal="true"]')).at(-1);
      if (top && !top.contains(within.current as unknown as Node)) return;
      event.stopImmediatePropagation();
      escaped();
    };
    window.addEventListener("keyup", onKey, true);
    return () => window.removeEventListener("keyup", onKey, true);
  }, [open, within]);
}

/** Comes down out of the field and goes back up into it; the way out is quicker, since the choice is made. */
function Unfold({ open, onGone, children }: { open: boolean; onGone: () => void; children: ReactNode }) {
  const reducedMotion = useReducedMotion();
  const [out] = useState(() => new Animated.Value(isReducedMotion() ? 1 : 0));
  const gone = useEffectEvent(onGone);
  const part = useRef<ViewInstance>(null);
  useRevealed(part, open);
  useEffect(() => {
    if (reducedMotion) {
      out.setValue(open ? 1 : 0);
      return open ? undefined : gone();
    }
    const moving = open ? springTo(out, 1) : Animated.timing(out, { toValue: 0, duration: motion.feedback, useNativeDriver: !WEB });
    moving.start(({ finished }) => {
      if (finished && !open) gone();
    });
    return () => moving.stop();
  }, [open, out, reducedMotion]);
  return (
    <Animated.View
      ref={part}
      style={{
        marginTop: spacing.sm,
        pointerEvents: open ? "auto" : "none",
        opacity: out,
        transform: [{ translateY: out.interpolate({ inputRange: [0, 1], outputRange: [-motion.travel.rise, 0] }) }],
      }}
    >
      {children}
    </Animated.View>
  );
}

function Month({ value, min, max, onPick }: Range & { value: ISODate | null; onPick: (day: ISODate) => void }) {
  const { palette } = useTheme();
  const today = todayISO();
  const [month, setMonth] = useState(monthKeyOf(value ?? today));
  const [refusal, setRefusal] = useState<string | null>(null);
  const refusalOf = (day: ISODate): string | null => {
    if (min != null && day < min) return tr.calendar.earliest(min);
    return max != null && day > max ? tr.calendar.latest(max) : null;
  };
  const press = (day: ISODate) => {
    const refused = refusalOf(day);
    setRefusal(refused);
    if (refused == null) return onPick(day);
    errorNotice();
  };
  return (
    <View>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <IconButton icon={ChevronLeft} label={tr.calendar.previous} onPress={() => setMonth(addMonthsToKey(month, -1))} />
        <Text accessibilityLiveRegion="polite" style={[type.heading, { color: palette.text }]}>
          {tr.calendar.month(month)}
        </Text>
        <IconButton icon={ChevronRight} label={tr.calendar.next} onPress={() => setMonth(addMonthsToKey(month, 1))} />
      </View>
      <View aria-hidden style={{ flexDirection: "row", marginTop: spacing.xs }}>
        {tr.calendar.weekdays.map((day) => (
          <Text key={day} style={[type.small, { flex: 1, textAlign: "center", color: palette.textSecondary }]}>
            {day}
          </Text>
        ))}
      </View>
      {rowsOf(monthCells(month), WEEK).map((week, at) => (
        <View key={at} style={{ flexDirection: "row" }}>
          {Array.from({ length: WEEK }, (_, cell) => {
            const day = week[cell];
            if (day == null) return <View key={cell} style={{ flex: 1 }} />;
            return <Day key={day} day={day} chosen={day === value} today={day === today} refused={refusalOf(day) != null} onPress={() => press(day)} />;
          })}
        </View>
      ))}
      {refusal ? <FieldError text={refusal} /> : null}
    </View>
  );
}

/** A refused day still takes the press, to say why; its label tells a screen reader first, as react-native-web calls only a dead control disabled. */
function Day({ day, chosen, today, refused, onPress }: { day: ISODate; chosen: boolean; today: boolean; refused: boolean; onPress: () => void }) {
  const { palette } = useTheme();
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={refused ? tr.calendar.refused(day) : tr.calendar.day(day)}
      aria-pressed={chosen}
      {...{ "aria-current": today ? "date" : undefined }}
      accessibilityState={WEB ? undefined : { selected: chosen, disabled: refused }}
      onPress={onPress}
      round
      style={{ flex: 1, height: controlSize.minimumTarget, alignItems: "center", justifyContent: "center" }}
    >
      {(state) => (
        <View
          {...FOCUS_BOX}
          style={{
            width: controlSize.compact,
            height: controlSize.compact,
            borderRadius: circle(controlSize.compact),
            alignItems: "center",
            justifyContent: "center",
            borderWidth: today && !chosen ? borderWidth.control : 0,
            borderColor: palette.primary,
            ...interactionSurface(palette, state, { base: chosen ? palette.primary : undefined, enabled: !refused }),
          }}
        >
          <Text
            maxFontSizeMultiplier={maxFontScale.measuredBox}
            style={[
              type.body,
              // The quiet ink is close to the text's own, so the line through it is what tells a refused day.
              { color: chosen ? palette.onPrimary : refused ? palette.textMuted : palette.text, textDecorationLine: refused ? "line-through" : "none", fontVariant: ["tabular-nums"] },
            ]}
          >
            {Number(day.slice(8))}
          </Text>
        </View>
      )}
    </Press>
  );
}
