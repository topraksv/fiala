/**
 * The undo bar: it takes back what just happened, confirms what has nothing to take back, and stays beside work
 * that runs on until it has answered. Bars wait behind one another (`undo-stack.ts`), the newest in front.
 */

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Animated, Easing, PanResponder, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions, type ViewStyle } from "react-native";
import Check from "lucide-react-native/icons/check";
import TriangleAlert from "lucide-react-native/icons/triangle-alert";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { create } from "zustand";
import { tr } from "../../i18n/tr";
import { springOver } from "./control-rules";
import { Button, Spinner } from "./controls";
import { appError } from "./dialog";
import { pane } from "./glass";
import { useReduceTransparency } from "./glass-state";
import { errorNotice, selectionTap, successNotice } from "./haptics";
import { KeyboardRaised } from "./keyboard-safe";
import { webKeys } from "./keys";
import { isReducedMotion, springTo, useReducedMotion, useSpringTo } from "./motion";
import { announce, SuccessPop } from "./states";
import { dropBar, holdStack, NO_BARS, nextLeave, pushBar, restored, settleBar, tickStack, type StackedBar, type UndoStack } from "./undo-stack";
import { alpha, borderWidth, circle, dialog, iconStroke, motion, navigationInset, offset, pillButton, rowSwipe, spacing, type, undoBar, useTheme, weight } from "../../ui/theme";

const ON_UI = Platform.OS !== "web";

export interface UndoDetail {
  /** A second line, for what the message alone leaves open: a balance before and after. */
  text?: string;
  /** Another way on from here, beside taking it back. */
  action?: { label: string; run: () => void };
}

interface Bar extends StackedBar {
  message: string;
  /** `warning` once an undo has failed and the bar is offering it again; `busy` while its work runs. */
  tone: "success" | "warning" | "error" | "busy";
  /** The whole of its time, which the line is drawn against. */
  hold: number;
  detail?: UndoDetail;
  onUndo?: () => Promise<unknown>;
  onRetry?: () => void;
}

const useBars = create<UndoStack<Bar>>(() => NO_BARS);

let leaveTimer: ReturnType<typeof setTimeout> | null = null;
let lastId = 0;

function put(stack: UndoStack<Bar>): void {
  if (leaveTimer) clearTimeout(leaveTimer);
  useBars.setState(stack);
  const wait = nextLeave(stack);
  leaveTimer = wait == null ? null : setTimeout(() => put(tickStack(useBars.getState(), Date.now())), wait);
}

function present(bar: Omit<Bar, "id">): number {
  lastId += 1;
  put(pushBar(useBars.getState(), { ...bar, id: lastId }, Date.now()));
  announce(bar.detail?.text ? `${bar.message}. ${bar.detail.text}` : bar.message);
  return lastId;
}

const standing = (id: number): Bar | undefined => useBars.getState().bars.find((bar) => bar.id === id);
const change = (id: number, to: Partial<Omit<Bar, "id">>): void => put(settleBar(useBars.getState(), id, to, Date.now()));
const drop = (id: number): void => put(dropBar(useBars.getState(), id, Date.now()));

/** Also at an account change: an offer to undo the last account's delete must not reach the next one. */
export function clearUndo(): void {
  put(NO_BARS);
}

/**
 * Offer to take back what just happened. The caller plays the event's own
 * haptic; the bar plays none, or a delete would be felt twice.
 */
export function showUndo(message: string, onUndo: () => Promise<unknown>, tone: "success" | "warning" = "success", detail?: UndoDetail): void {
  present({ message, tone, detail, onUndo, left: motion.undoHold, hold: motion.undoHold });
}

/** With nothing to take back, a shorter hold; as long as an undo's where there is more to read or a way on to reach. */
export function showNotice(message: string, detail?: UndoDetail): void {
  const hold = detail ? motion.undoHold : motion.noticeHold;
  present({ message, tone: "success", detail, left: hold, hold });
}

/**
 * Work that goes on while the person does something else: the bar waits as long as it takes, then says how it
 * ended. `retry` starts the work again from the same bar. A bar cleared meanwhile takes its answer with it, so
 * work whose failure must be heard after an account change is not this function's.
 */
export function showPending(message: string, work: Promise<unknown>, answers: Answers): void {
  follow(present({ message, tone: "busy", left: null, hold: motion.noticeHold }), message, work, answers);
}

/** `done` and `failed` are read when the work ends, for work whose ending decides what is said. */
interface Answers {
  done: string | (() => string);
  failed: string | (() => string);
  retry?: () => Promise<unknown>;
}

const said = (answer: string | (() => string)) => (typeof answer === "string" ? answer : answer());

function follow(id: number, message: string, work: Promise<unknown>, answers: Answers): void {
  const { retry } = answers;
  work.then(
    () => {
      if (!standing(id)) return;
      const done = said(answers.done);
      successNotice();
      announce(done);
      change(id, { message: done, tone: "success", left: motion.noticeHold, hold: motion.noticeHold });
    },
    () => {
      if (!standing(id)) return;
      const failed = said(answers.failed);
      errorNotice();
      announce(failed);
      const onRetry = retry && (() => {
        change(id, { message, tone: "busy", left: null, onRetry: undefined });
        follow(id, message, Promise.resolve().then(retry), answers);
      });
      change(id, { message: failed, tone: "error", left: motion.undoHold, hold: motion.undoHold, onRetry });
    },
  );
}

async function takeBack(id: number): Promise<void> {
  const bar = standing(id);
  // Its time is stopped while the undo runs, so a second tap finds none.
  if (!bar?.onUndo || bar.left == null) return;
  selectionTap();
  change(id, { left: null });
  if (await restored(bar.onUndo)) return drop(id);
  // A failed restore must never look like a successful one: the bar stays
  // for another try, and the dialog says what happened.
  change(id, { tone: "warning", left: motion.undoHold, hold: motion.undoHold });
  void appError(tr.errors.undoFailed);
}

const MARK = {
  success: { ink: "successText", icon: Check, size: undoBar.markIcon },
  warning: { ink: "warningText", icon: TriangleAlert, size: undoBar.actionIcon },
  error: { ink: "errorText", icon: TriangleAlert, size: undoBar.actionIcon },
} as const;

const styles = StyleSheet.create({
  bar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    minHeight: undoBar.minHeight,
    borderRadius: undoBar.radius,
    borderCurve: "continuous",
    justifyContent: "center",
    paddingVertical: offset.tight,
    // The mark stands as far from the end as from the top, so the two circles share a centre.
    paddingLeft: circle(undoBar.minHeight) - circle(undoBar.mark),
  },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  mark: { width: undoBar.mark, height: undoBar.mark, flexShrink: 0, borderRadius: circle(undoBar.mark), alignItems: "center", justifyContent: "center" },
  line: { position: "absolute", left: 0, right: 0, bottom: 0, height: undoBar.line, transformOrigin: "left" },
  clip: { ...StyleSheet.absoluteFill, borderRadius: undoBar.radius, overflow: "hidden", pointerEvents: "none" },
});

function Mark({ tone }: { tone: Bar["tone"] }) {
  const { palette } = useTheme();
  if (tone === "busy") {
    return (
      <View accessible={false} style={styles.mark}>
        <Spinner color={palette.textSecondary} size={undoBar.spinner} stroke={borderWidth.selected} />
      </View>
    );
  }
  const { ink, icon: Icon, size } = MARK[tone];
  return (
    <SuccessPop key={tone}>
      <View accessible={false} style={[styles.mark, { backgroundColor: palette[tone] + alpha.noticeTint }]}>
        <Icon size={size} color={palette[ink]} strokeWidth={iconStroke.mark} />
      </View>
    </SuccessPop>
  );
}

interface TimeProps {
  left: number;
  hold: number;
  held: boolean;
}

/** On the browser's own clock, as the button's spinner is: `Animated` there redraws from JavaScript on every frame of the wait. */
const DRAIN = {
  animationKeyframes: [{ "0%": { transform: "scaleX(1)" }, "100%": { transform: "scaleX(0)" } }],
  animationTimingFunction: "linear",
  animationFillMode: "both",
} as ViewStyle;

/** The time a bar has left, drained along its bottom edge. Mounted anew whenever the stack's clock is read, so it starts from the true time and never drifts. */
function TimeLine({ left, hold, held }: TimeProps) {
  const { palette } = useTheme();
  const [share] = useState(() => new Animated.Value(left / hold));
  useEffect(() => {
    if (!ON_UI || held) return;
    const drain = Animated.timing(share, { toValue: 0, duration: left, easing: Easing.linear, useNativeDriver: true });
    drain.start();
    return () => drain.stop();
  }, [share, left, held]);
  const line = [styles.line, { backgroundColor: palette.primary }];
  return (
    <View aria-hidden style={styles.clip}>
      {ON_UI ? (
        <Animated.View style={[line, { transform: [{ scaleX: share }] }]} />
      ) : (
        <View style={[line, DRAIN, { animationDuration: `${hold}ms`, animationDelay: `${left - hold}ms`, animationPlayState: held ? "paused" : "running" } as ViewStyle]} />
      )}
    </View>
  );
}

const SECOND = 1000;

/** `TimeLine` where motion is reduced: the seconds counted down. Mounted anew as it is. */
function SecondsLeft({ left, held }: TimeProps) {
  const { palette } = useTheme();
  const [now, setNow] = useState(left);
  useEffect(() => {
    if (held) return;
    const timer = setInterval(() => setNow((was) => was - SECOND), SECOND);
    return () => clearInterval(timer);
  }, [held]);
  return (
    <Text aria-hidden accessible={false} style={[type.small, { color: palette.textSecondary, flexShrink: 0 }]}>
      {tr.common.seconds(Math.max(1, Math.ceil(now / SECOND)))}
    </Text>
  );
}

const { fade, over, past, flick } = undoBar.dismiss;
const { offset: PEEK, shrink, open: APART, enter, enterMs } = undoBar.stack;
/** `open` is measured on a bar of one line: what is kept between two of any height is the rest of it. */
const AIR = APART - undoBar.minHeight;

/** The browser keeps a finger's vertical pan for the page, and a mouse that drags the bar selects none of its text. */
const DRAGGED = Platform.OS === "web" ? ({ touchAction: "pan-y", userSelect: "none" } as ViewStyle) : null;

/** How far a finger has pushed a bar, and whether the click a browser sends as it lets go is still to come. */
interface Push {
  x: Animated.Value;
  dragged: boolean;
}

interface PushRules {
  id: number;
  /** Its work runs, whose answer it still owes: it stays where it is. */
  running: boolean;
  /** The window's width, which takes it out of sight. */
  width: number;
  onTouch: (id: number | null) => void;
  onTap: () => void;
}

function pushGesture(push: Push, { id, running, width, onTouch, onTap }: PushRules) {
  const letGo = () => {
    onTouch(null);
    setTimeout(() => {
      push.dragged = false;
    }, 0);
  };
  const home = () => {
    letGo();
    if (isReducedMotion()) return push.x.setValue(0);
    springTo(push.x, 0).start();
  };
  return PanResponder.create({
    // Claimed on touch-down, which stops the time and may be a tap. A button inside still gets its press, since the
    // deepest view is asked first; its drag is taken on the move.
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_event, { dx, dy }) => {
      if (running || Math.abs(dx) <= rowSwipe.slop || Math.abs(dx) <= Math.abs(dy)) return false;
      // Here, because the distance starts again from nothing once it is claimed.
      push.dragged = true;
      return true;
    },
    onPanResponderGrant: () => onTouch(id),
    onPanResponderMove: (_event, { dx }) => {
      if (running) return;
      if (Math.abs(dx) > rowSwipe.slop) push.dragged = true;
      push.x.setValue(dx);
    },
    onPanResponderTerminationRequest: () => false,
    onPanResponderRelease: (_event, { dx, vx }) => {
      if (!push.dragged) onTap();
      if (!push.dragged || (Math.abs(dx) <= past && Math.abs(vx) <= flick)) return home();
      const gone = () => {
        letGo();
        drop(id);
      };
      if (isReducedMotion()) return gone();
      Animated.timing(push.x, { toValue: Math.sign(Math.abs(dx) > past ? dx : vx) * width, duration: motion.feedback, useNativeDriver: ON_UI }).start(gone);
    },
    onPanResponderTerminate: home,
  });
}

/** A bar pushed aside, either way: past `past`, or on a flick, it leaves; short of it, it springs home. */
function useDragAside(id: number, running: boolean, onTouch: (id: number | null) => void, onTap: () => void) {
  const { width } = useWindowDimensions();
  const [push] = useState<Push>(() => ({ x: new Animated.Value(0), dragged: false }));
  // Rebuilt only when an argument changes: a new responder drops the gesture in flight.
  const { panHandlers } = useMemo(() => pushGesture(push, { id, running, width, onTouch, onTap }), [push, id, running, width, onTouch, onTap]);
  return { push, panHandlers };
}

/** Where a bar stands among the others, moved there on the spring; a new one rises into its place. */
function usePlace({ place, size, covered }: { place: number; size: number; covered: boolean }) {
  const [rise] = useState(() => new Animated.Value(isReducedMotion() ? 1 : 0));
  const [y] = useState(() => new Animated.Value(place));
  const [scale] = useState(() => new Animated.Value(size));
  const [words] = useState(() => new Animated.Value(covered ? 0 : 1));
  useEffect(() => {
    const arrival = Animated.spring(rise, { toValue: 1, useNativeDriver: ON_UI, ...springOver(enterMs) });
    arrival.start();
    return () => arrival.stop();
  }, [rise]);
  useSpringTo(y, place);
  useSpringTo(scale, size);
  useSpringTo(words, covered ? 0 : 1);
  return { rise, scale, words, lift: Animated.add(y, rise.interpolate({ inputRange: [0, 1], outputRange: [enter, 0] })) };
}

/** What a bar offers: a detail's own action, and taking it back or trying again. A drag that ends on one of them is not a press. */
function BarActions({ bar: { id, detail, left, onUndo, onRetry }, push }: { bar: Bar; push: Push }) {
  const more = detail?.action;
  const pressed = (run: () => void) => () => {
    if (!push.dragged) run();
  };
  return (
    <>
      {more ? (
        <Button
          label={more.label}
          variant="ghost"
          onPress={pressed(() => {
            selectionTap();
            drop(id);
            more.run();
          })}
        />
      ) : null}
      {onUndo ? <Button label={tr.common.undo} variant="secondary" disabled={left == null} onPress={pressed(() => void takeBack(id))} /> : null}
      {onRetry ? <Button label={tr.common.retry} variant="secondary" onPress={pressed(onRetry)} /> : null}
    </>
  );
}

/** The mark, the words and the actions. Two actions and a sentence do not share a phone's width, so a detail's own action puts both on a line below. */
function BarWords({ bar, push, time }: { bar: Bar; push: Push; time: ReactNode }) {
  const { palette } = useTheme();
  const { message, detail, tone } = bar;
  const below = detail?.action != null;
  const actions = <BarActions bar={bar} push={push} />;
  return (
    <>
      <View style={[styles.row, below && { paddingRight: pillButton.padX }]}>
        <Mark tone={tone} />
        <View style={{ flex: 1, minWidth: 0, paddingVertical: spacing.xs }}>
          <Text style={[type.button, { color: palette.text, fontWeight: weight.medium }]}>{message}</Text>
          {detail?.text ? <Text style={[type.small, { color: palette.textSecondary }]}>{detail.text}</Text> : null}
        </View>
        {time}
        {below ? null : actions}
      </View>
      {below ? <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: spacing.xs }}>{actions}</View> : null}
    </>
  );
}

/** A mouse leaves the button it pressed focused too, which would stop the time for good: only the focus a browser shows a ring for counts. */
const byKeyboard = () => ON_UI || document.activeElement?.matches(":focus-visible") === true;

interface UndoBarProps {
  bar: Bar;
  /** Newest first; every other is behind it. */
  depth: number;
  /** How far above the front bar's own place it stands. */
  place: number;
  open: boolean;
  held: boolean;
  /** When the bar's `left` was true. */
  at: number;
  onTouch: (id: number | null) => void;
  onTap: () => void;
  onHeight: (id: number, height: number) => void;
  onFocus: (id: number, on: boolean) => void;
}

function UndoBar({ bar, depth, place, open, held, at, onTouch, onTap, onHeight, onFocus }: UndoBarProps) {
  const { scheme } = useTheme();
  const flat = useReduceTransparency();
  const reducedMotion = useReducedMotion();
  const { id, left, hold, tone } = bar;
  // A button that goes with the bar's last state goes with the focus on it, and a browser may send no blur.
  useEffect(() => () => onFocus(id, false), [id, tone, onFocus]);
  // Behind another bar only its edge shows: its words would run through the front bar's, which no phone blurs.
  const covered = depth > 0 && !open;
  const { rise, scale, words, lift } = usePlace({ place, size: open ? 1 : 1 - depth * shrink, covered });
  const { push, panHandlers } = useDragAside(id, left == null, onTouch, onTap);
  const acts = Boolean(bar.onUndo ?? bar.onRetry ?? bar.detail?.action);
  const Time = reducedMotion ? SecondsLeft : TimeLine;
  const time = left == null ? null : <Time key={at} left={left} hold={hold} held={held} />;
  return (
    <Animated.View
      {...panHandlers}
      {...webKeys({ Escape: () => left != null && drop(id) })}
      onFocus={() => byKeyboard() && onFocus(id, true)}
      onBlur={() => onFocus(id, false)}
      onLayout={(event) => onHeight(id, event.nativeEvent.layout.height)}
      // Announced, because for a delete this is the only confirmation.
      // Polite: it reports what the person just did and must not interrupt.
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
      style={[
        styles.bar,
        pane(scheme, "thick", flat),
        {
          zIndex: undoBar.stack.max - depth,
          paddingRight: acts ? offset.tight : pillButton.padX,
          // On the pane itself: on a view around it, opacity would switch the backdrop's blur off.
          opacity: Animated.multiply(rise, push.x.interpolate({ inputRange: [-over * fade, 0, over * fade], outputRange: [1 - fade, 1, 1 - fade], extrapolate: "clamp" })),
          transform: [{ translateX: push.x }, { translateY: lift }, { scale }],
        },
        DRAGGED,
      ]}
    >
      <Animated.View style={{ opacity: words, pointerEvents: covered ? "none" : "auto" }}>
        <BarWords bar={bar} push={push} time={reducedMotion ? time : null} />
      </Animated.View>
      {reducedMotion || covered ? null : time}
    </Animated.View>
  );
}

/** The bars as they stand: one behind another, or apart while a pointer or the keyboard is on them, or after a tap. Their time stops under a pointer, a finger or the keyboard. */
function Stack({ stack: { bars, held, at } }: { stack: UndoStack<Bar> }) {
  const [tapped, setTapped] = useState(false);
  const [pointed, setPointed] = useState(false);
  // The bar, not a flag: one that leaves under a finger may never report it lifted.
  const [touched, setTouched] = useState<number | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const [heights, setHeights] = useState<Readonly<Record<number, number>>>({});
  const onTap = useCallback(() => setTapped((was) => !was), []);
  const onFocus = useCallback((id: number, on: boolean) => setFocused((was) => (on ? id : was === id ? null : was)), []);
  const onHeight = useCallback((id: number, height: number) => setHeights((was) => (was[id] === height ? was : { ...was, [id]: height })), []);

  const typing = focused != null;
  const hold = pointed || typing || bars.some((bar) => bar.id === touched);
  useEffect(() => {
    if (useBars.getState().held !== hold) put(holdStack(useBars.getState(), hold, Date.now()));
  }, [hold]);
  if (tapped && bars.length < 2) setTapped(false);
  const open = bars.length > 1 && (tapped || pointed || typing);

  const tall = bars.map((bar) => heights[bar.id] ?? undoBar.minHeight);
  const front = tall[0] ?? undoBar.minHeight;
  const apart = (depth: number) => tall.slice(0, depth).reduce((sum, height) => sum + height + AIR, 0);
  // A lower bar behind a taller one is raised by the difference, or nothing would say it is there.
  const places = tall.map((height, depth) => (open ? -apart(depth) : -(depth * PEEK + Math.max(0, front - height))));
  return (
    <Pressable
      accessible={false}
      tabIndex={-1}
      onHoverIn={() => setPointed(true)}
      onHoverOut={() => setPointed(false)}
      // As tall as what it holds: Android sends a child no touch outside its parent, and a pointer crossing from one
      // bar to the next must not leave the stack.
      style={{ width: "100%", maxWidth: dialog.maxWidth, height: open ? apart(bars.length) - AIR : front + (bars.length - 1) * PEEK }}
    >
      {bars.map((bar, depth) => (
        <UndoBar key={bar.id} bar={bar} place={places[depth]!} depth={depth} open={open} held={held} at={at} onTouch={setTouched} onTap={onTap} onHeight={onHeight} onFocus={onFocus} />
      ))}
    </Pressable>
  );
}

export function UndoSnackbar() {
  const stack = useBars();
  const insets = useSafeAreaInsets();
  if (stack.bars.length === 0) return null;
  const nav = navigationInset({ bottomInset: insets.bottom, isWeb: Platform.OS === "web" });
  return (
    <KeyboardRaised
      room={nav.bottom}
      // It floats over the tab bar's clearance, not a hard-coded offset that drifts when the bar changes.
      style={{ position: "absolute", left: spacing.lg, right: spacing.lg, bottom: nav.bottom + spacing.md, alignItems: "center", pointerEvents: "box-none" }}
    >
      <Stack stack={stack} />
    </KeyboardRaised>
  );
}
