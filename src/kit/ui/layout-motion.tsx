/**
 * Rows that make room on the web, without Reanimated: its web support runs layout animations in JavaScript without
 * springs, and pulling it into the entry bundle would cost every visitor the download, the boundary
 * `keyboard-safe.tsx` draws too. The browser's own animations move `transform` and `opacity` alone, off the main
 * thread. A panel still changes without motion here; the `.native` file moves both.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Animated, View, type ViewInstance } from "react-native";

import { drag, motion, rowBirth } from "../../ui/theme";
import { isReducedMotion, springTo } from "./motion";

interface Place {
  top: number;
  left: number;
  width: number;
}

/** A list some of whose children are `RowMotion` rows, each with the place it was last laid out at. */
interface List {
  rows: Map<HTMLElement, Place | null>;
  mounted: number;
  sizes: ResizeObserver;
  children: MutationObserver;
}

const lists = new WeakMap<HTMLElement, List>();

// Of the layout alone: a row halfway through a glide still answers with where it is going.
const placeOf = (row: HTMLElement): Place => ({ top: row.offsetTop, left: row.offsetLeft, width: row.offsetWidth });

/**
 * Fades a removed row where it stood. The node itself, which React has let go of by now: a copy would lose what is
 * drawn in a canvas or typed in a field.
 */
function fadeAway(list: HTMLElement, row: HTMLElement, { top, left, width }: Place): void {
  row.inert = true;
  row.ariaHidden = "true";
  Object.assign(row.style, { position: "absolute", top: `${top}px`, left: `${left}px`, width: `${width}px`, pointerEvents: "none" });
  list.append(row);
  const fade = row.animate([{ opacity: 1 }, { opacity: 0 }], { duration: motion.feedback, fill: "forwards" });
  fade.onfinish = fade.oncancel = () => row.remove();
}

/** Starts a row from where it stood, `by` points from its new place, and from wherever a glide it interrupts had got to. */
function glide(row: HTMLElement, by: { x: number; y: number }, delay: number): void {
  const running = row.getAnimations();
  const midway = running.length > 0 ? new DOMMatrixReadOnly(getComputedStyle(row).transform) : null;
  const x = by.x + (midway?.m41 ?? 0);
  const y = by.y + (midway?.m42 ?? 0);
  for (const animation of running) animation.cancel();
  // A long list moves whole: the rows that neither leave the window nor come into it are left still.
  const { top, bottom } = row.getBoundingClientRect();
  if (Math.max(bottom, bottom + y) < 0 || Math.min(top, top + y) > window.innerHeight) return;
  // Held back at its old place while the removed row fades: the fill, or it would jump and only then glide.
  row.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }], { duration: motion.standard, delay, easing: motion.hoverLift.ease, fill: "backwards" });
}

/** Runs when React has put the list's children in and out and before the browser paints them, which is when a `MutationObserver` is told. */
function makeRoom(node: HTMLElement, { rows }: List): void {
  const still = isReducedMotion();
  const gone = [...rows].filter(([row]) => row.parentElement !== node);
  for (const [row] of gone) rows.delete(row);
  // Every place is read before the first animation starts, so the page is laid out once.
  const moved = [...rows].map(([row, was]) => ({ row, was, now: placeOf(row) }));
  for (const [row, was] of gone) if (was && !still && !row.isConnected) fadeAway(node, row, was);
  for (const { row, was, now } of moved) {
    rows.set(row, now);
    if (was && !still && (was.top !== now.top || was.left !== now.left)) glide(row, { x: was.left - now.left, y: was.top - now.top }, gone.length > 0 ? motion.feedback : 0);
  }
}

function track(node: HTMLElement): List {
  const rows: List["rows"] = new Map();
  const list: List = {
    rows,
    mounted: 0,
    // A row that grows, or a window that narrows, moves the rest: their places are kept true for the next change.
    sizes: new ResizeObserver(() => {
      for (const row of rows.keys()) if (row.parentElement === node) rows.set(row, placeOf(row));
    }),
    children: new MutationObserver(() => makeRoom(node, list)),
  };
  list.sizes.observe(node);
  list.children.observe(node, { childList: true });
  lists.set(node, list);
  return list;
}

function join(row: HTMLElement): () => void {
  const node = row.parentElement;
  if (!node) return () => {};
  const list = lists.get(node) ?? track(node);
  list.mounted += 1;
  list.rows.set(row, null);
  list.sizes.observe(row);
  return () => {
    list.mounted -= 1;
    list.sizes.unobserve(row);
    // After the observer has been told of this row, which is taken out once this returns.
    setTimeout(() => {
      if (list.mounted > 0) return;
      list.sizes.disconnect();
      list.children.disconnect();
      if (lists.get(node) === list) lists.delete(node);
    });
  };
}

/** The controls whose list has been drawn: a row that mounts with its screen is not born from one, a row that comes later is. */
const drawn = new WeakSet<object>();

/**
 * A row of a list: the others glide into the gap it leaves or out of its way, and it fades as it goes.
 *
 * `bornFrom` is the control that adds rows. Every row of the list takes it, and one that arrives once the list has
 * been drawn grows into its place from that control's centre. The first row of an empty list has nothing drawn
 * before it and is simply there.
 */
export function RowMotion({ children, bornFrom }: { children: ReactNode; bornFrom?: RefObject<ViewInstance | null> }) {
  const row = useRef<ViewInstance>(null);
  const [control] = useState(() => (bornFrom && drawn.has(bornFrom) ? bornFrom : null));
  useLayoutEffect(() => join(row.current as unknown as HTMLElement), []);
  useEffect(() => {
    if (bornFrom) drawn.add(bornFrom);
  }, [bornFrom]);
  return (
    <View ref={row} style={control ? { zIndex: drag.layer } : undefined}>
      {control ? <Born from={control}>{children}</Born> : children}
    </View>
  );
}

function Born({ from, children }: { from: RefObject<ViewInstance | null>; children: ReactNode }) {
  const row = useRef<ViewInstance>(null);
  const [grown] = useState(() => new Animated.Value(0));
  const [away] = useState(() => new Animated.ValueXY());
  // It sets off from under the pointer that pressed the control, which would leave it lit as if hovered.
  const [clear, setClear] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setClear(true), motion.standard);
    return () => clearTimeout(timer);
  }, []);
  useLayoutEffect(() => {
    const here = row.current?.getBoundingClientRect();
    const there = from.current?.getBoundingClientRect();
    if (isReducedMotion() || !here || !there) return grown.setValue(1);
    away.setValue({ x: there.left + there.width / 2 - (here.left + here.width / 2), y: there.top + there.height / 2 - (here.top + here.height / 2) });
    springTo(grown, 1).start();
  }, [from, grown, away]);
  const rest = grown.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
  return (
    <Animated.View
      ref={row}
      style={{
        pointerEvents: clear ? "auto" : "none",
        opacity: grown,
        transform: [
          { translateX: Animated.multiply(away.x, rest) },
          { translateY: Animated.multiply(away.y, rest) },
          { scale: grown.interpolate({ inputRange: [0, 1], outputRange: [rowBirth.from, 1] }) },
        ],
      }}
    >
      {children}
    </Animated.View>
  );
}

export function PanelMotion({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

export function PanelPart({ children }: { children: ReactNode; appears?: boolean }) {
  return <>{children}</>;
}
