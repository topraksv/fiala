/**
 * Themed alert and prompt: the one replacement for
 * `window.alert` and native `Alert.alert`, promise-based so a call site reads
 * like the blocking API it replaces:
 *
 *   await appError(message);
 *   const name = await appPrompt(title, message, { confirmLabel, initialValue });
 *
 * The hosts render inside the newest open sheet, or at the root when none is
 * open (`presenterOf`): iOS presents one modal from a controller at a time.
 * An answer settles once its modal has gone. A confirm is only for what the
 * undo bar cannot take back, which a list's delete is not.
 */

import { useContext, useEffect, useEffectEvent, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  Animated,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type ModalProps,
  type ViewStyle,
  type ViewInstance,
} from "react-native";
import { useSafeAreaFrame, useSafeAreaInsets } from "react-native-safe-area-context";
import { create } from "zustand";
import { tr } from "../../i18n/tr";
import { Held, useModalAccessibility } from "./accessibility";
import { Button, InBar } from "./controls";
import { TextField } from "./fields";
import { pane } from "./glass";
import { useReduceTransparency } from "./glass-state";
import { errorNotice } from "./haptics";
import { KeyboardSafeScrollView } from "./keyboard-safe";
import { PanelMotion } from "./layout-motion";
import { isReducedMotion, springTo, useReducedMotion } from "./motion";
import { closeRequest, emptyRequestQueue, enqueueRequest, presenterOf, type OpenModal, type RequestQueue } from "./request-queue";
import { shouldPresentOptionsAsSheet } from "./responsive";
import { InCard } from "./rows";
import { pickDetent } from "./sheet-rules";
import { Body } from "./states";
import { alertBox, circle, controlSize, dialog, motion, sheet, sheetDrag, spacing, type, useTheme, weight } from "../../ui/theme";

interface DialogRequest {
  /** Keys the dialog, so each one opens, and leaves, as its own modal. */
  id: number;
  title: string;
  message: string;
  /** The action a confirm asks for; an error has none and only closes. */
  confirmLabel: string | null;
  resolve: (confirmed: boolean) => void;
}

const useDialogStore = create<RequestQueue<DialogRequest>>(() => emptyRequestQueue<DialogRequest>());
let dialogId = 0;

function ask(request: Omit<DialogRequest, "id" | "resolve">): Promise<boolean> {
  return new Promise((resolve) => {
    useDialogStore.setState(enqueueRequest(useDialogStore.getState(), { ...request, id: ++dialogId, resolve }));
  });
}

/** A failure, which says so on the device too. Resolves when dismissed. */
export function appError(message: string): Promise<void> {
  errorNotice();
  return ask({ title: tr.errors.title, message, confirmLabel: null }).then(() => {});
}

/** True only for the named action, never for a tap outside. */
export function appConfirm(title: string, message: string, confirmLabel: string): Promise<boolean> {
  return ask({ title, message, confirmLabel });
}

interface PromptRequest {
  /** Keys the field, so each prompt opens with its own value rather than the last one's. */
  id: number;
  title: string;
  message: string;
  placeholder: string;
  /** Rotating examples (`placeholders.ts`), in place of a fixed hint. */
  examples?: readonly string[];
  confirmLabel: string;
  initialValue: string;
  maxLength: number | undefined;
  multiline: boolean | undefined;
  kind: PromptKind;
  /** Emptying a value held confirms, as a way to clear it. */
  clearable: boolean | undefined;
  /** What had focus when the prompt was asked for. Its field takes focus as it mounts, so the modal cannot read that itself. */
  opener: RefObject<ViewInstance | null>;
  resolve: (value: string | null) => void;
}

/** What the field holds, which decides its keyboard and what the phone may fill in. */
type PromptKind = "text" | "amount" | "day" | "email" | "password" | "new-password";

const usePromptStore = create<RequestQueue<PromptRequest>>(() => emptyRequestQueue<PromptRequest>());
let promptId = 0;

/** Themed input dialog. Resolves the entered value, or `null` on cancel or a tap outside. */
export function appPrompt(
  title: string,
  message: string,
  opts: { confirmLabel: string; placeholder?: string; examples?: readonly string[]; initialValue?: string; maxLength?: number; multiline?: boolean; kind?: PromptKind; clearable?: boolean },
): Promise<string | null> {
  return new Promise((resolve) => {
    const request: PromptRequest = {
      id: ++promptId,
      title,
      message,
      placeholder: opts.placeholder ?? "",
      examples: opts.examples,
      confirmLabel: opts.confirmLabel,
      initialValue: opts.initialValue ?? "",
      maxLength: opts.maxLength,
      multiline: opts.multiline,
      kind: opts.kind ?? "text",
      clearable: opts.clearable,
      opener: { current: Platform.OS === "web" && typeof document !== "undefined" ? (document.activeElement as unknown as ViewInstance) : null },
      resolve,
    };
    usePromptStore.setState(enqueueRequest(usePromptStore.getState(), request));
  });
}

const useOpenModals = create<{ open: OpenModal[] }>(() => ({ open: [] }));
let modalId = 0;
const nextModalId = () => (modalId += 1);
/** Longer than a modal takes to leave; one that reported itself gone is let go at once. */
const LEAVE_MS = 500;

const STAYS = { leaving: false, gone: () => {} };

/**
 * Around every sheet a screen opens with `{open ? <Sheet /> : null}`. Taken away in the same frame, a sheet vanished
 * and the page behind it jumped into place; so the sheet stays as it last was until its way out has run.
 */
export function Leave({ children }: { children: ReactNode }) {
  const [last, setLast] = useState<ReactNode>(null);
  if (children && children !== last) setLast(children);
  return <Held value={{ leaving: !children, gone: () => setLast(null) }}>{children || last}</Held>;
}

/**
 * Registers a modal while it is open, and returns what it must render inside
 * itself: the prompt and dialog hosts, when it is the one to present them. On
 * iOS a modal closed in React is still leaving the screen, so it is held as
 * leaving until it has, and nothing is presented beside it meanwhile.
 */
export function useModalSlot(kind: OpenModal["kind"], staying = true): { slot: ReactNode; onGone: () => void } {
  const [id] = useState(nextModalId);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    useOpenModals.setState((state) => ({ open: [...state.open, { id, kind }] }));
    return () => {
      const drop = () => useOpenModals.setState((state) => ({ open: state.open.filter((modal) => modal.id !== id) }));
      if (Platform.OS !== "ios" || gone.current) return drop();
      useOpenModals.setState((state) => ({ open: state.open.map((modal) => (modal.id === id ? { ...modal, leaving: true } : modal)) }));
      setTimeout(drop, LEAVE_MS);
    };
  }, [id, kind]);
  useEffect(() => {
    useOpenModals.setState((state) => ({ open: state.open.map((modal) => (modal.id === id ? { ...modal, leaving: !staying } : modal)) }));
  }, [id, staying]);
  return { slot: <OverlaySlot at={id} />, onGone: () => (gone.current = true) };
}

/** The prompt and dialog hosts, drawn wherever `presenterOf` puts them; the root layout renders the root's. */
export function OverlaySlot({ at = null }: { at?: number | null }) {
  const holdsPrompt = useOpenModals((state) => presenterOf(state.open, "prompt") === at);
  const holdsDialog = useOpenModals((state) => presenterOf(state.open, "dialog") === at);
  return (
    <>
      {holdsPrompt ? <PromptHost /> : null}
      {holdsDialog ? <DialogHost /> : null}
    </>
  );
}

/**
 * An answer given now and settled once its modal has gone: presenting the next
 * modal, or closing the sheet under it, while this one still leaves strands it
 * on an iPhone. iOS and the web report the modal gone, Android's says so itself
 * (`useGone`), and the timer settles a modal that never presented.
 */
export function useAnswer<T>(settle: (value: T) => void): { visible: boolean; answer: (value: T) => void; gone: () => void } {
  const given = useRef<{ value: T } | null>(null);
  const [visible, setVisible] = useState(true);
  const gone = () => {
    const answered = given.current;
    given.current = null;
    if (answered) settle(answered.value);
  };
  const answer = (value: T) => {
    if (given.current || !visible) return;
    given.current = { value };
    setVisible(false);
    setTimeout(gone, LEAVE_MS);
  };
  return { visible, answer, gone };
}

/** Says a modal has gone where nothing else does: Android, which never tells, and an iPhone's that never came up. */
function useGone(shown: boolean, gone: () => void) {
  const say = useEffectEvent(gone);
  useEffect(() => {
    if (shown) return;
    const timer = setTimeout(() => say(), Platform.OS === "android" ? 0 : LEAVE_MS);
    return () => clearTimeout(timer);
  }, [shown]);
}

export interface ControlBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Where a control stands, and the size of what it stands in (`useControlWindow`), both as `ControlModal` counts
 * them. React Native's own window leaves the system bars out in Expo Go on Android.
 */
export const measureControl = (control: ViewInstance | null, then: (box: ControlBox) => void) =>
  Platform.OS === "web"
    ? control?.measureInWindow((x, y, width, height) => then({ x, y, width, height }))
    : control?.measure((_x, _y, width, height, x, y) => then({ x, y, width, height }));
export const useControlWindow = Platform.OS === "android" ? useSafeAreaFrame : useWindowDimensions;

/** How long after `onShow` a modal's window surely takes the keyboard: 30 ms was once too soon on an emulator. */
const KEYBOARD_MS = 300;

/**
 * On Android an `autoFocus` field in a modal has the focus and no keyboard: the window takes none until after `onShow`,
 * and a field that has the focus does not ask for one. So it lets go and asks again. The page's own field is left alone.
 */
function AndroidModal(props: ModalProps) {
  const [before] = useState(() => TextInput.State.currentlyFocusedInput());
  const ask = () => {
    const field = TextInput.State.currentlyFocusedInput();
    if (field == null || field === before) return;
    field.blur();
    field.focus();
  };
  return (
    <Modal
      {...props}
      onShow={() => {
        setTimeout(ask, KEYBOARD_MS);
      }}
    />
  );
}

// Chosen out here: the React Compiler keeps a branch taken inside a component in the web bundle.
const AppModal = Platform.OS === "android" ? AndroidModal : Modal;

/**
 * What opens out of a control on the page rather than over all of it: a menu, a panel grown from its button. No
 * dim, and a touch anywhere else closes it; to a screen reader that is a button, as the phone's own menus have it.
 * It animates itself, so the caller answers (`useAnswer`) once its way out has run.
 */
export function ControlModal({ label, visible, onClose, onGone, children }: { label: string; visible: boolean; onClose: () => void; onGone: () => void; children: ReactNode }) {
  const modal = useModalSlot("sheet");
  useGone(visible, onGone);
  return (
    <AppModal
      aria-label={label}
      transparent
      animationType="none"
      visible={visible}
      // The control was measured in the whole window, so the modal must begin where that does.
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
      onDismiss={() => {
        modal.onGone();
        onGone();
      }}
    >
      <Pressable accessibilityRole="button" accessibilityLabel={tr.common.close} tabIndex={-1} style={StyleSheet.absoluteFill} onPress={onClose} />
      {children}
      {modal.slot}
    </AppModal>
  );
}

const WEB = Platform.OS === "web";

/**
 * How far the sheet over the page has come up, 0 closed and 1 open, moving with the finger that pulls it. A sheet
 * over a sheet does not move it.
 */
const sheetProgress = new Animated.Value(0);

const FILL = { flex: 1 } as const;
const SET_BACK = { transform: [{ scale: sheetProgress.interpolate({ inputRange: [0, 1], outputRange: [1, 1 - sheetDrag.recede] }) }] };

/**
 * The page a sheet comes up over, drawn by the root layout around its routes: it sets back as the sheet rises and
 * comes forward with the finger that pulls the sheet down, so which layer is in front is seen, not read. A wide
 * window shows the same panel in its middle and the page stays put, as it does for whoever asked for less motion.
 */
export function SetBack({ children }: { children: ReactNode }) {
  const { width } = useWindowDimensions();
  const still = useReducedMotion() || !shouldPresentOptionsAsSheet(width);
  return <Animated.View style={[FILL, still ? null : SET_BACK]}>{children}</Animated.View>;
}

const timed = (value: Animated.Value, toValue: number, duration: number) => Animated.timing(value, { toValue, duration, useNativeDriver: !WEB });

/**
 * What arrives over the page and leaves it: `rise` carries the panel and `shade` the dim behind it. The Modal's own
 * fade is off: a browser's is an opacity around the panel, which switches the glass's blur off for as long as it
 * runs, and a phone's left the page behind to jump.
 */
function useArrival(kind: OpenModal["kind"], visible: boolean): { rise: Animated.Value; shade: Animated.Value; shown: boolean } {
  const reducedMotion = useReducedMotion();
  const [rise] = useState(() => new Animated.Value(isReducedMotion() ? 1 : 0));
  const [shade] = useState(() => (kind === "sheet" && !useOpenModals.getState().open.some((modal) => modal.kind === "sheet") ? sheetProgress : new Animated.Value(0)));
  const [left, setLeft] = useState(false);
  useEffect(() => {
    if (reducedMotion) {
      rise.setValue(1);
      return shade.setValue(1);
    }
    const moving = visible
      ? Animated.parallel([springTo(rise, 1), timed(shade, 1, motion.sheet.enter)])
      : Animated.parallel([timed(rise, 0, motion.sheet.exit), timed(shade, 0, motion.sheet.exit)]);
    // Not `finished`: a finger on the handle moves the same shade, which ends this unfinished with the sheet still up.
    let replaced = false;
    moving.start(() => replaced || setLeft(!visible));
    return () => {
      replaced = true;
      moving.stop();
    };
  }, [rise, shade, visible, reducedMotion]);
  useEffect(() => () => shade.setValue(0), [shade]);
  return { rise, shade, shown: visible || (!reducedMotion && !left) };
}

/** A window that covers the page whole and draws its own inside (a photo, the privacy notice): it fades in, and out under a `Leave`. */
export function FadeModal({ slot = false, children, ...props }: ModalProps & { slot?: boolean }) {
  const held = useContext(Held);
  const { shade, shown } = useArrival("dialog", !held.leaving);
  const modal = useModalSlot("sheet", !held.leaving);
  const gone = () => {
    modal.onGone();
    held.gone();
  };
  useGone(shown, gone);
  return (
    <Modal {...props} transparent animationType="none" visible={shown} statusBarTranslucent navigationBarTranslucent onDismiss={gone}>
      <Animated.View style={[FILL, { opacity: shade, pointerEvents: held.leaving ? "none" : "auto" }]}>
        <Held value={STAYS}>{children}</Held>
      </Animated.View>
      {slot ? modal.slot : null}
    </Modal>
  );
}

/** Movement before a drag claims the gesture, so a tap still reaches a control inside. */
const DRAG_CLAIM = 6;

interface SheetDrag {
  /** Its own height, which takes it out of the window. */
  height: number;
  /** It also rests half way. */
  detents?: boolean;
  /** It asks before it goes (a dirty draft): it springs back to where it stood and asks, rather than leaving off-screen. */
  held?: boolean;
  onClose: () => void;
}

/** What a finger has done to a sheet so far: where it stands, and whether the click a browser sends as a drag ends is still to come. */
interface Grip {
  y: Animated.Value;
  shade: Animated.Value;
  rest: number;
  dragged: boolean;
}

function sheetGesture(grip: Grip, { height, detents, held, onClose }: SheetDrag) {
  const stops = detents ? [0, height * (sheetDrag.half / sheetDrag.travel), height] : [0, 2 * dialog.dragAway];
  const dim = (y: number) => 1 - Math.min(1, Math.max(0, y / height));
  let from = 0;
  const at = (dy: number) => (from + dy < 0 ? (from + dy) * sheetDrag.overdrag : from + dy);
  const settle = (to: number) => {
    grip.rest = to;
    if (isReducedMotion()) {
      grip.y.setValue(to);
      return grip.shade.setValue(dim(to));
    }
    springTo(grip.y, to).start();
    timed(grip.shade, dim(to), sheetDrag.dimFade).start();
  };
  const release = () => {
    setTimeout(() => {
      grip.dragged = false;
    }, 0);
  };
  return PanResponder.create({
    // Claimed on touch-down too, or the panel, itself a responder, is never asked on the move. A control inside
    // still gets the press, since the deepest view is asked first; its drag is taken on the move.
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_event, { dx, dy }) => {
      if (Math.abs(dy) <= DRAG_CLAIM || Math.abs(dy) <= Math.abs(dx)) return false;
      // Here, because the distance starts again from nothing once it is claimed.
      grip.dragged = true;
      return true;
    },
    onPanResponderGrant: () => {
      from = grip.rest;
      grip.y.stopAnimation((y) => {
        from = y;
      });
      grip.shade.stopAnimation();
    },
    onPanResponderMove: (_event, { dy }) => {
      if (Math.abs(dy) > DRAG_CLAIM) grip.dragged = true;
      grip.y.setValue(at(dy));
      grip.shade.setValue(dim(at(dy)));
    },
    // Held once claimed: the sheet's scroll view asks for a long move.
    onPanResponderTerminationRequest: () => false,
    onPanResponderRelease: (_event, { dy, vy }) => {
      release();
      const to = pickDetent(at(dy), vy, stops);
      if (to !== stops.at(-1)) return settle(to);
      if (held) {
        settle(grip.rest);
        return onClose();
      }
      if (isReducedMotion()) return onClose();
      Animated.parallel([timed(grip.y, height, motion.feedback), timed(grip.shade, 0, motion.feedback)]).start(onClose);
    },
    onPanResponderTerminate: () => {
      release();
      settle(grip.rest);
    },
  });
}

/**
 * A sheet under a finger, by its handle and title: the body's fields and lists take vertical drags first. The title
 * is unselectable: a browser drags selected text.
 */
function useSheetDrag(shade: Animated.Value, { height, detents, held, onClose }: SheetDrag) {
  const [grip] = useState<Grip>(() => ({ y: new Animated.Value(0), shade, rest: 0, dragged: false }));
  // A new responder drops the gesture in flight, so it is rebuilt only when an argument changes. A drag
  // re-renders nothing, so a caller's inline `onClose` rebuilds it between gestures, never during one.
  const { panHandlers } = useMemo(() => sheetGesture(grip, { height, detents, held, onClose }), [grip, height, detents, held, onClose]);
  return { grip, panHandlers };
}

const [SHEET_TOP, SHEET_SIDE, SHEET_BOTTOM] = sheet.padding;
const [ALERT_TOP, ALERT_SIDE, ALERT_BOTTOM] = alertBox.padding;
/** A box in the middle: an alert at every width, and a sheet from a tablet up, which has no handle to leave room for. */
const BOX = {
  alert: { width: alertBox.width, radius: alertBox.radius, padding: { paddingTop: ALERT_TOP, paddingHorizontal: ALERT_SIDE, paddingBottom: ALERT_BOTTOM } },
  sheet: { width: dialog.maxWidth, radius: sheet.radius, padding: { paddingTop: SHEET_SIDE, paddingHorizontal: SHEET_SIDE, paddingBottom: SHEET_BOTTOM } },
} as const;

/**
 * The handle: pulled down it closes the sheet, and pressed it does the same, for whoever cannot pull. Its box is
 * the least a finger needs, and takes only the drawn bar's room from the layout.
 */
function Grab({ onPress }: { onPress: () => void }) {
  const { palette } = useTheme();
  const past = circle(sheet.grab.height) - circle(controlSize.minimumTarget);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={tr.common.close}
      onPress={onPress}
      style={{
        zIndex: 1,
        alignSelf: "center",
        width: controlSize.minimumTarget,
        height: controlSize.minimumTarget,
        marginTop: past,
        marginBottom: past + spacing.sm,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <View style={{ width: sheet.grab.width, height: sheet.grab.height, borderRadius: sheet.grab.radius, backgroundColor: palette.textSecondary, opacity: sheet.grab.opacity }} />
    </Pressable>
  );
}

/**
 * A panel's glass and what lies over it. Each has its own opacity as it arrives: one around both would switch the
 * blur off. A tap on it is the panel's, not the scrim's behind it.
 */
function Pane({ rise, glass, style, onHeight, children }: { rise: Animated.Value; glass: ReactNode; style: ViewStyle; onHeight?: (height: number) => void; children: ReactNode }) {
  return (
    <Pressable accessible={false} tabIndex={-1} onPress={() => {}} onLayout={(event) => onHeight?.(event.nativeEvent.layout.height)}>
      {glass}
      <Animated.View style={[style, { opacity: rise }]}>{children}</Animated.View>
    </Pressable>
  );
}

export function Heading({ title, titleRef, action }: { title: string; titleRef: RefObject<ViewInstance | null>; action?: ReactNode }) {
  const { palette } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: controlSize.compact, marginBottom: spacing.sm }}>
      <View ref={titleRef} accessible accessibilityRole="header" aria-level={2} tabIndex={-1} style={{ flex: 1 }}>
        <Text style={[type.heading, { color: palette.text }]}>{title}</Text>
      </View>
      {action}
    </View>
  );
}

/** How the scroll view stands around its panel: over the bottom edge, or in the middle. */
function frameOf(asSheet: boolean, topInset: number) {
  if (!asSheet) return { contentContainerStyle: { flexGrow: 1, justifyContent: "center", padding: spacing.lg } } as const;
  return {
    // A sheet taller than the window stops short of the status bar, with the page showing above it: flush with the
    // top edge, its handle sat under the notch, where a pull is the phone's own (the owner, 2026-09-30). A margin
    // rather than padding, so the handle and title, held at the top as its body scrolls, stop there too. The
    // corners are for that sheet as well, whose own have scrolled away.
    style: { marginTop: topInset + spacing.xl, marginHorizontal: sheet.inset, borderTopLeftRadius: sheet.radius, borderTopRightRadius: sheet.radius },
    contentContainerStyle: { flexGrow: 1, justifyContent: "flex-end", paddingBottom: sheet.inset },
    // A sheet's handle and title stay in reach however far its body is scrolled: they are what pulls it away
    // (2026-10-09).
    stickyHeaderIndices: [0],
  } as const;
}

/**
 * The overlay every dialog and sheet renders, so what must not drift between
 * them is written once: the scrim that dismisses, the container Pressables
 * marked `accessible={false}` (or they swallow their children), the modal's
 * name, and the heading that takes focus. An alert is a small box in the middle at every width; a sheet floats
 * over a phone's bottom edge, and is a box in the middle from a tablet up.
 */
export function DialogShell({
  title,
  message,
  messageId,
  titleRef,
  onDismiss,
  dirty,
  detents,
  headless,
  action,
  kind = "sheet",
  visible = true,
  onGone,
  children,
}: {
  title: string;
  /** What it may hold above it (`presenterOf`); a prompt or a dialog is drawn by its host. */
  kind?: OpenModal["kind"];
  /** False once answered: the modal leaves, and `onGone` runs when it has. */
  visible?: boolean;
  onGone?: () => void;
  /** Beside the title: a control that acts on the whole thing the dialog is about, the item panel's star. */
  action?: ReactNode;
  message?: string;
  /** For the field that takes focus past the message, to be described by it. */
  messageId?: string;
  /** The children draw the heading themselves, and give it `titleRef`: the tour's slides each carry their own. */
  headless?: boolean;
  titleRef: RefObject<ViewInstance | null>;
  onDismiss: () => void;
  /** A panel holding an unsaved draft: its `onDismiss` asks first, so a drag springs home rather than leaving. */
  dirty?: boolean;
  /** A sheet that also rests half way down, for one looked at beside the page behind it. It opens whole. */
  detents?: boolean;
  children: ReactNode;
}) {
  const { palette, scheme } = useTheme();
  const flat = useReduceTransparency();
  const { height, width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const alert = kind !== "sheet";
  const asSheet = !alert && shouldPresentOptionsAsSheet(width);
  const box = BOX[alert ? "alert" : "sheet"];
  const held = useContext(Held);
  const staying = visible && !held.leaving;
  // A sheet alone: a prompt or a dialog marked as leaving would take away the host that still draws it.
  const modal = useModalSlot(kind, !held.leaving);
  const { rise, shade, shown } = useArrival(kind, staying);
  const gone = () => {
    modal.onGone();
    onGone?.();
    held.gone();
  };
  useGone(shown, gone);
  const [headerHeight, setHeaderHeight] = useState(0);
  const [bodyHeight, setBodyHeight] = useState(0);
  // Before it is measured, and for one taller than the window, the window's.
  const travel = Math.min(height, bodyHeight ? headerHeight + bodyHeight + sheet.inset : height);
  const { grip, panHandlers } = useSheetDrag(shade, { height: travel, detents, held: dirty, onClose: onDismiss });
  const [scrolled] = useState(() => new Animated.Value(0));
  const dismiss = () => {
    if (!grip.dragged) onDismiss();
  };

  const glass = (more: ViewStyle) => <Animated.View style={[StyleSheet.absoluteFill, pane(scheme, "thick", flat), { borderCurve: "continuous", opacity: rise }, more]} />;
  const heading = headless ? null : <Heading title={title} titleRef={titleRef} action={action} />;
  const body = (
    <>
      {message ? <Body id={messageId} muted style={alert && ALERT_TEXT}>{message}</Body> : null}
      <InCard value="padded">{children}</InCard>
    </>
  );
  return (
    // On the web the Modal is the element with `role="dialog"`, and takes the
    // name there; a label on a generic element inside it names nothing.
    <AppModal
      aria-label={title}
      transparent
      animationType="none"
      visible={shown}
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onDismiss}
      onDismiss={gone}
    >
      <Held value={STAYS}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: palette.scrim, opacity: shade, pointerEvents: "none" }]} />
        {/* Opened from a page's header, its buttons are still a panel's. */}
        <InBar value={false}>
          <Pressable accessible={false} tabIndex={-1} style={{ flex: 1, pointerEvents: staying ? "auto" : "none" }} onPress={dismiss}>
            <Animated.View style={{ flex: 1, transform: [{ translateY: grip.y }, { translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [motion.travel[asSheet ? "sheet" : "rise"], 0] }) }] }}>
              <KeyboardSafeScrollView
                // The panel carries the dialog's name on a phone, or a screen reader
                // announces an anonymous dialog as it takes focus.
                accessibilityViewIsModal
                aria-label={title}
                {...frameOf(asSheet, insets.top)}
                onScroll={(event) => scrolled.setValue(event.nativeEvent.contentOffset.y)}
                scrollEventThrottle={16}
                bottomOffset={Math.min(dialog.keyboardGap, Math.round(height * dialog.keyboardGapShare))}
                extraKeyboardSpace={spacing.lg}
                keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
                keyboardShouldPersistTaps="handled"
                automaticallyAdjustContentInsets={false}
                showsVerticalScrollIndicator={false}
                bounces={false}
              >
                {asSheet ? (
                  // One pane under two parts: the body draws it, reaching up behind
                  // the header, which does not scroll.
                  [
                    <View key="header" style={{ zIndex: 1, userSelect: "none" } as ViewStyle} {...panHandlers}>
                      <Pane
                        rise={rise}
                        onHeight={setHeaderHeight}
                        style={{ paddingTop: SHEET_TOP, paddingHorizontal: SHEET_SIDE }}
                        // Once the body runs under it the header has a ground of its own, and a solid one on a phone, which
                        // does not blur what passes behind a pane.
                        glass={
                          <Animated.View
                            style={[
                              StyleSheet.absoluteFill,
                              pane(scheme, "thick", flat || !WEB),
                              { borderCurve: "continuous", borderTopLeftRadius: sheet.radius, borderTopRightRadius: sheet.radius, opacity: scrolled.interpolate({ inputRange: [0, spacing.md], outputRange: [0, 1], extrapolate: "clamp" }) },
                            ]}
                          />
                        }
                      >
                        <Grab onPress={dismiss} />
                        {heading}
                      </Pane>
                    </View>,
                    <PanelMotion key="body">
                      <Pane rise={rise} onHeight={setBodyHeight} style={{ paddingHorizontal: SHEET_SIDE, paddingBottom: Math.max(SHEET_BOTTOM, insets.bottom) }} glass={glass({ top: -headerHeight, borderRadius: sheet.radius })}>
                        {body}
                      </Pane>
                    </PanelMotion>,
                  ]
                ) : (
                  <View style={{ alignSelf: "center", width: "100%", maxWidth: box.width }}>
                    <PanelMotion>
                      <Pane rise={rise} style={box.padding} glass={glass({ borderRadius: box.radius })}>
                        {heading}
                        {body}
                      </Pane>
                    </PanelMotion>
                  </View>
                )}
              </KeyboardSafeScrollView>
            </Animated.View>
          </Pressable>
        </InBar>
        {modal.slot}
      </Held>
    </AppModal>
  );
}

/** An alert's sentence is set a step under a sheet's. */
const ALERT_TEXT = [type.button, { fontWeight: weight.regular }];

export function Actions({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: spacing.sm, flexWrap: "wrap", marginTop: spacing.lg }}>{children}</View>;
}

function PromptBody({ request }: { request: PromptRequest }) {
  const [value, setValue] = useState(request.initialValue);
  const messageId = useId();
  const { visible, answer: onClose, gone } = useAnswer((answer: string | null) => closeRequest(usePromptStore, request, (open) => open.resolve(answer)));
  const titleRef = useModalAccessibility(visible, request.id, { heading: false, returnTo: request.opener });
  const ready = value.trim() !== "" || (request.clearable === true && request.initialValue.trim() !== "");
  return (
    <DialogShell kind="prompt" visible={visible} onGone={gone} title={request.title} message={request.message} messageId={messageId} titleRef={titleRef} onDismiss={() => onClose(null)}>
      <TextField
        value={value}
        maxLength={request.maxLength}
        onChangeText={setValue}
        accessibilityLabel={request.title}
        accessibilityHint={request.message}
        // A browser reads no hint. React Native types no `aria-describedby`.
        {...{ "aria-describedby": messageId }}
        placeholder={request.placeholder}
        examples={request.examples}
        autoFocus
        // A rename opens on the whole name selected, so typing replaces it.
        selectTextOnFocus={request.initialValue !== ""}
        multiline={request.multiline}
        {...fieldFor(request.kind)}
        // Enter in a multi-line field is a new line and never submits, so
        // only the button confirms it, and the key must not promise more.
        returnKeyType={request.multiline ? "default" : "done"}
        onSubmitEditing={() => ready && onClose(value)}
        style={[{ marginTop: spacing.lg }, request.multiline && { height: dialog.multilineHeight, textAlignVertical: "top" }]}
      />
      <Actions>
        <Button label={tr.common.cancel} variant="ghost" onPress={() => onClose(null)} />
        <Button label={request.confirmLabel} disabled={!ready} onPress={() => onClose(value)} />
      </Actions>
    </DialogShell>
  );
}

function fieldFor(kind: PromptKind) {
  if (kind === "text") return {};
  if (kind === "amount") return { keyboardType: "decimal-pad" } as const;
  if (kind === "day") return { keyboardType: "numbers-and-punctuation" } as const;
  if (kind === "email") return { autoCapitalize: "none", autoCorrect: false, autoComplete: "email", keyboardType: "email-address", textContentType: "emailAddress" } as const;
  const fresh = kind === "new-password";
  return {
    autoCapitalize: "none",
    secureTextEntry: true,
    autoComplete: fresh ? "new-password" : "current-password",
    textContentType: fresh ? "newPassword" : "password",
  } as const;
}

function PromptHost() {
  const current = usePromptStore((s) => s.current);
  return current ? <PromptBody key={current.id} request={current} /> : null;
}

function DialogHost() {
  const current = useDialogStore((s) => s.current);
  return current ? <DialogBody key={current.id} request={current} /> : null;
}

function DialogBody({ request }: { request: DialogRequest }) {
  const { visible, answer: close, gone } = useAnswer((confirmed: boolean) => closeRequest(useDialogStore, request, (open) => open.resolve(confirmed)));
  const titleRef = useModalAccessibility(visible, request.id);
  return (
    <DialogShell kind="dialog" visible={visible} onGone={gone} title={request.title} message={request.message} titleRef={titleRef} onDismiss={() => close(false)}>
      <Actions>
        {request.confirmLabel ? (
          <>
            <Button label={tr.common.cancel} variant="ghost" onPress={() => close(false)} />
            <Button label={request.confirmLabel} onPress={() => close(true)} />
          </>
        ) : (
          <Button label={tr.common.done} onPress={() => close(false)} />
        )}
      </Actions>
    </DialogShell>
  );
}
