/**
 * A press-and-drag list for rows of their own heights: an item with a note is
 * taller than one without. Only the grip starts a drag, so the rest of
 * a row stays tappable; the lifted row rises under the finger and the rows it
 * crosses slide out of its way. The order is committed on release, and the
 * grip's increment and decrement move a row without a drag.
 *
 * PanResponder and Animated rather than gesture-handler: this runs on the web,
 * where `row-swipe.tsx` keeps gesture-handler out of the bundle.
 */

import ChevronDown from "lucide-react-native/icons/chevron-down";
import ChevronUp from "lucide-react-native/icons/chevron-up";
import GripVertical from "lucide-react-native/icons/grip-vertical";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Animated, Easing, PanResponder, Platform, StyleSheet, View, type GestureResponderHandlers, type ViewStyle } from "react-native";

import { tr } from "../../i18n/tr";
import { controlSize, density, drag, iconSize, motion, radius, themeShadow, useTheme } from "../../ui/theme";
import { IconButton } from "./controls";
import { appError } from "./dialog";
import { errorNotice, mediumTap, selectionTap } from "./haptics";
import { webKeys } from "./keys";
import { curve, springTo, useReducedMotion } from "./motion";
import { follow } from "./reorder";

export interface DragHandle {
  panHandlers: GestureResponderHandlers;
  /** This row is the one held. */
  lifted: boolean;
  disabled: boolean;
  moveUp: () => void;
  moveDown: () => void;
}

const ON_UI = Platform.OS !== "web";

// React Native types none of these. On the web the grip says it can be held, a
// touch drag on it moves the row rather than scrolling the page, and a mouse
// drag does not select the text it passes over.
const web = (style: object) => (Platform.OS === "web" ? style : {}) as ViewStyle;
const GRIP_WEB = web({ cursor: "grab", touchAction: "none" });
const LIST_WEB = web({ userSelect: "none" });

/**
 * A mouse does not focus the grip it presses. Moved down the list, a held row is taken out of the page and put back,
 * which blurs whatever is focused in it, and react-native-web ends a gesture whose view is blurred: the row would
 * stop at the first neighbour it crossed.
 */
const GRIP_MOUSE: object =
  Platform.OS === "web"
    ? {
        onMouseDown: (event: { preventDefault: () => void; currentTarget: { blur: () => void } }) => {
          event.preventDefault();
          event.currentTarget.blur();
        },
      }
    : {};

/** What a row's grip asks of the list: read when the finger moves, so a list drawn again never rebuilds a row's gesture. */
interface DragApi {
  enabled: boolean;
  begin: (key: string) => void;
  move: (dy: number) => void;
  end: () => void;
}

export function DraggableList<T>({
  items,
  keyOf,
  gap,
  onReorder,
  onDragging,
  renderRow,
  disabled = false,
}: {
  items: readonly T[];
  keyOf: (item: T) => string;
  gap: number;
  onReorder: (orderedKeys: string[]) => Promise<void>;
  /** The screen's scroll stops while a row is held, or it takes the vertical pan. */
  onDragging: (dragging: boolean) => void;
  renderRow: (item: T, handle: DragHandle, position: number) => ReactNode;
  /** No row moves, by finger or by key: a row being edited in place, a list somebody else owns. */
  disabled?: boolean;
}) {
  const reducedMotion = useReducedMotion();
  const [order, setOrder] = useState<readonly T[]>(items);
  const orderRef = useRef(order);
  const dragging = useRef<{ key: string; at: number; shift: number } | null>(null);
  const pending = useRef<string[] | null>(null);
  const heights = useRef(new Map<string, number>());
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [dragY] = useState(() => new Animated.Value(0));
  const [lift] = useState(() => new Animated.Value(0));
  // Each row's slide out of the way, set when the order changes under it and
  // played from there once the new order is laid out.
  const offsets = useRef(new Map<string, Animated.Value>());
  const makingWay = useRef(new Map<string, number>());

  const show = (next: readonly T[]) => {
    orderRef.current = next;
    setOrder(next);
  };

  // A live query can render the old order after the drag ends but before its
  // write is read back; the dragged order is kept through that window, or the
  // row snaps back and the drag looks as if it did nothing.
  useEffect(() => {
    if (dragging.current) return;
    const take = (next: readonly T[]) => {
      orderRef.current = next;
      setOrder(next);
    };
    const incoming = items.map(keyOf);
    const local = new Set(orderRef.current.map(keyOf));
    const wanted = pending.current;
    if (!wanted || incoming.length !== local.size || !incoming.every((key) => local.has(key)) || incoming.every((key, index) => key === wanted[index])) {
      pending.current = null;
      take(items);
      return;
    }
    const byKey = new Map(items.map((item) => [keyOf(item), item]));
    take(wanted.flatMap((key) => byKey.get(key) ?? []));
  }, [items, keyOf]);

  useLayoutEffect(() => {
    for (const [key, from] of reducedMotion ? [] : makingWay.current) {
      const offset = offsets.current.get(key);
      offset?.setValue(from);
      if (offset) Animated.timing(offset, { toValue: 0, duration: motion.standard, easing: Easing.out(Easing.cubic), useNativeDriver: ON_UI }).start();
    }
    makingWay.current.clear();
  }, [order, reducedMotion]);

  const commit = (next: readonly T[]) => {
    const keys = next.map(keyOf);
    const incoming = items.map(keyOf);
    pending.current = incoming.every((key, index) => key === keys[index]) ? null : keys;
    onReorder(keys).catch(() => {
      void appError(tr.errors.saveFailed);
      pending.current = null;
      show(latest.current);
      errorNotice();
    });
  };
  // What a write that failed goes back to: the order the caller holds by then.
  const latest = useRef(items);

  const place = (next: readonly T[]) => {
    show(next);
    selectionTap();
  };

  const begin = (key: string) => {
    const at = orderRef.current.findIndex((item) => keyOf(item) === key);
    if (at < 0 || dragging.current) return;
    dragging.current = { key, at, shift: 0 };
    dragY.setValue(0);
    lift.setValue(reducedMotion ? 1 : 0);
    setActiveKey(key);
    if (!reducedMotion) Animated.timing(lift, { toValue: 1, duration: drag.lift, easing: curve(motion.webEase), useNativeDriver: ON_UI }).start();
    mediumTap();
    onDragging(true);
  };

  const move = (dy: number) => {
    const held = dragging.current;
    if (!held) return;
    const current = orderRef.current;
    const next = follow(current.map((item) => heights.current.get(keyOf(item)) ?? 0), gap, held.at, held.shift, dy);
    if (next.at !== held.at) {
      const reordered = [...current];
      const [moved] = reordered.splice(held.at, 1);
      reordered.splice(next.at, 0, moved!);
      // The rows it crossed step one held row's height the other way.
      const step = ((heights.current.get(held.key) ?? 0) + gap) * Math.sign(next.at - held.at);
      const [low, high] = next.at > held.at ? [held.at, next.at - 1] : [next.at + 1, held.at];
      for (let index = low; index <= high; index += 1) makingWay.current.set(keyOf(reordered[index]!), step);
      dragging.current = { key: held.key, ...next };
      place(reordered);
    }
    dragY.setValue(dy - next.shift);
  };

  const end = () => {
    if (!dragging.current) return;
    dragging.current = null;
    onDragging(false);
    // A second row taken up while the first still settles has the values by then, and is not put down for it.
    const settled = ({ finished }: { finished: boolean }) => {
      if (finished && !dragging.current) setActiveKey(null);
    };
    if (reducedMotion) {
      dragY.setValue(0);
      lift.setValue(0);
      settled({ finished: true });
    } else {
      Animated.parallel([
        springTo(dragY, 0),
        Animated.timing(lift, { toValue: 0, duration: drag.lift, easing: curve(motion.webEase), useNativeDriver: ON_UI }),
      ]).start(settled);
    }
    commit(orderRef.current);
  };

  const api = useRef<DragApi>({ enabled: false, begin: () => {}, move: () => {}, end: () => {} });
  useLayoutEffect(() => {
    latest.current = items;
    api.current = { enabled: !disabled, begin, move, end };
  });

  const moveBy = (key: string, delta: -1 | 1) => {
    if (disabled || dragging.current) return;
    const current = orderRef.current;
    const at = current.findIndex((item) => keyOf(item) === key);
    const to = at + delta;
    if (at < 0 || to < 0 || to >= current.length) return;
    const next = [...current];
    [next[at], next[to]] = [next[to]!, next[at]!];
    place(next);
    commit(next);
  };

  return (
    <View style={{ gap, ...LIST_WEB }}>
      {order.map((item, position) => {
        const key = keyOf(item);
        const lifted = activeKey === key;
        return (
          <DraggableRow key={key} itemKey={key} api={api} heights={heights} offsets={offsets} held={lifted ? { y: dragY, lift, scale: reducedMotion ? 1 : drag.scale } : null}>
            {(panHandlers) => renderRow(item, { panHandlers, lifted, disabled, moveUp: () => moveBy(key, -1), moveDown: () => moveBy(key, 1) }, position)}
          </DraggableRow>
        );
      })}
    </View>
  );
}

function DraggableRow({
  itemKey,
  api,
  heights,
  offsets,
  held,
  children,
}: {
  itemKey: string;
  api: RefObject<DragApi>;
  heights: RefObject<Map<string, number>>;
  offsets: RefObject<Map<string, Animated.Value>>;
  /** The finger's value and the lift's, on the row that is held. */
  held: { y: Animated.Value; lift: Animated.Value; scale: number } | null;
  children: (panHandlers: GestureResponderHandlers) => ReactNode;
}) {
  const { palette } = useTheme();
  const [offset] = useState(() => new Animated.Value(0));
  useLayoutEffect(() => {
    const rows = offsets.current;
    rows.set(itemKey, offset);
    return () => void rows.delete(itemKey);
  }, [offsets, itemKey, offset]);
  const [pan] = useState(() =>
    PanResponder.create({
      // Taken on the grip before the scroll view can claim it, and never given up.
      onStartShouldSetPanResponder: () => api.current.enabled,
      onStartShouldSetPanResponderCapture: () => api.current.enabled,
      onMoveShouldSetPanResponder: () => api.current.enabled,
      onMoveShouldSetPanResponderCapture: () => api.current.enabled,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => api.current.begin(itemKey),
      onPanResponderMove: (_event, gesture) => api.current.move(gesture.dy),
      onPanResponderRelease: () => api.current.end(),
      onPanResponderTerminate: () => api.current.end(),
    }),
  );
  return (
    <Animated.View
      onLayout={(event) => heights.current.set(itemKey, event.nativeEvent.layout.height)}
      style={
        held
          ? { zIndex: drag.layer, transform: [{ translateY: held.y }, { scale: held.lift.interpolate({ inputRange: [0, 1], outputRange: [1, held.scale] }) }] }
          : { transform: [{ translateY: offset }] }
      }
    >
      {/* A card is glass, so the held one needs a ground of its own in a card's shape, or the rows it passes over read through it. */}
      {held ? (
        <Animated.View
          aria-hidden
          style={[StyleSheet.absoluteFill, { pointerEvents: "none", backgroundColor: palette.surface, borderRadius: radius.xl, borderCurve: "continuous", opacity: held.lift, ...themeShadow.overlay(palette) }]}
        />
      ) : null}
      {children(pan.panHandlers)}
    </Animated.View>
  );
}

/**
 * The grip a row is dragged by. `adjustable`, because increment and decrement
 * move the row without a drag; the role needs a value, so the row's place is
 * published, which also makes it heard as "3 of 12". `label` names the row and
 * the act. `steps` stands an up and a down beside it, for a hand that cannot
 * drag: on where a row holds nothing but its order, off where it carries its
 * own edit and delete, which would leave a phone's row no room for its name.
 */
export function ReorderGrip({ steps = false, ...grip }: { handle: DragHandle; label: string; position: number; count: number; steps?: boolean }) {
  const { handle: { disabled, moveUp, moveDown }, label, position, count } = grip;
  if (!steps) return <Grip {...grip} />;
  return (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      <IconButton icon={ChevronUp} label={`${label}, ${tr.common.up}`} disabled={disabled || position === 1} onPress={moveUp} />
      <IconButton icon={ChevronDown} label={`${label}, ${tr.common.down}`} disabled={disabled || position === count} onPress={moveDown} />
      <Grip {...grip} />
    </View>
  );
}

function Grip({ handle, label, position, count }: { handle: DragHandle; label: string; position: number; count: number }) {
  const { palette } = useTheme();
  const { panHandlers, disabled, moveUp, moveDown } = handle;
  return (
    <View
      {...panHandlers}
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      aria-disabled={disabled}
      aria-valuemin={1}
      aria-valuemax={Math.max(count, 1)}
      aria-valuenow={position}
      accessibilityActions={disabled ? [] : [{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(event) => (event.nativeEvent.actionName === "increment" ? moveUp() : moveDown())}
      tabIndex={disabled ? -1 : 0}
      {...webKeys({ ArrowUp: moveUp, ArrowDown: moveDown })}
      {...GRIP_MOUSE}
      collapsable={false}
      style={{
        minWidth: controlSize.minimumTarget,
        minHeight: controlSize.minimumTarget,
        alignSelf: "stretch",
        alignItems: "center",
        justifyContent: "center",
        ...(disabled ? null : GRIP_WEB),
      }}
    >
      <GripVertical accessible={false} size={iconSize.control} color={disabled ? palette.textMuted : palette.textSecondary} />
    </View>
  );
}

const idOf = (item: { id: string }) => item.id;

/**
 * Sections that drag each on its own, so a row stays under its header; the
 * whole order is written, so the stored one is the order drawn.
 */
export function SortSections<T extends { id: string }>({
  sections,
  reorder,
  gripLabel,
  renderRow,
  onDragging,
  disabled,
}: {
  sections: readonly { key: string; header?: ReactNode; items: readonly T[] }[];
  reorder: (ids: string[]) => Promise<void>;
  gripLabel: (item: T) => string;
  renderRow: (item: T, grip: ReactNode, handle: DragHandle) => ReactNode;
  onDragging: (dragging: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <View style={{ gap: density.list.rowGap }}>
      {sections.map((section, at) => (
        <View key={section.key} style={{ gap: density.list.rowGap }}>
          {section.header}
          <DraggableList
            items={section.items}
            keyOf={idOf}
            gap={density.list.rowGap}
            disabled={disabled}
            onReorder={(keys) => reorder(sections.flatMap((other, index) => (index === at ? keys : other.items.map(idOf))))}
            onDragging={onDragging}
            renderRow={(item, handle, position) =>
              renderRow(item, <ReorderGrip handle={handle} label={gripLabel(item)} position={position + 1} count={section.items.length} steps />, handle)
            }
          />
        </View>
      ))}
    </View>
  );
}
