/**
 * A row that swipes, and the root gesture-handler reads touches under.
 *
 * `ReduceMotion.System` is not optional: a Reanimated animation does not ask
 * `useReducedMotion`, so without it this would be the one motion that ignores
 * the setting. The `.native` split keeps Reanimated and gesture-handler out of
 * the web bundle.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { View } from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";

import { iconSize, iconStroke, motion, radius, rowSwipe, spacing, useTheme } from "../../ui/theme";
import { selectionTap } from "./haptics";
import { SwipeSides, type RowAction } from "./rows";
import type { RowSwipeProps } from "./row-swipe";

/** Gesture-handler reads touches only under this root; mounted once, above the router. */
export function GestureRoot({ children }: { children: ReactNode }) {
  return <GestureHandlerRootView style={{ flex: 1 }}>{children}</GestureHandlerRootView>;
}

const home = { ...motion.spring.entrance, reduceMotion: ReduceMotion.System };

/** Which way a row released at `x` acts: past `rowSwipe.threshold` either way, or not at all. A side with no action never gets there. */
function releaseSide(x: number): 1 | -1 | 0 {
  "worklet";
  return x >= rowSwipe.threshold ? 1 : x <= -rowSwipe.threshold ? -1 : 0;
}

/**
 * A row that swipes (`docs/UI.md` section 21): each side runs the action it is
 * given, or travels not at all. The row follows the thumb and draws its action in
 * after it; past `rowSwipe.threshold` the icon grows with a tap, and on release
 * it acts if, and only if, it was past: one rule for the feel and the outcome,
 * so a flick that never grew the icon never acts. Before it acts the action's
 * colour crosses the whole row (`crossMs`), so what is about to happen is seen
 * and not only said by the undo bar. A row that stays comes home after `holdMs`;
 * one that leaves does so under that colour.
 */
export function RowSwipe({ children, right, left }: RowSwipeProps) {
  const canRight = right != null;
  const canLeft = left != null;
  const x = useSharedValue(0);
  const origin = useSharedValue(0);
  // The side the thumb last pulled towards, so the spring's overshoot on the way home does not show the other one.
  const towards = useSharedValue<1 | -1>(1);
  // Where the last release acted. The gesture writes only shared values and
  // the actions are read from a ref, so neither the gesture nor the reaction
  // changes when a list re-render hands every row new closures; were they to,
  // each render would rebuild every row's gesture and send it to the native side.
  const released = useSharedValue<1 | -1 | 0>(0);
  // From the release that acts until the row is home: a finger does not take it back.
  const crossing = useSharedValue(false);
  const width = useSharedValue(0);
  const sides = useRef({ right, left });
  useEffect(() => {
    sides.current = { right, left };
  });
  // The actions mount for a swipe and leave when the row is home: forty rows
  // at rest carry none of their icons.
  const [swiping, setSwiping] = useState(false);
  const back = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(back.current), []);
  const goHome = useCallback(() => {
    "worklet";
    x.set(
      withSpring(0, home, (finished) => {
        if (!finished) return;
        crossing.set(false);
        scheduleOnRN(setSwiping, false);
      }),
    );
  }, [x, crossing]);
  const run = useCallback((side: 1 | -1) => {
    (side === 1 ? sides.current.right : sides.current.left)?.run();
    back.current = setTimeout(() => scheduleOnUI(goHome), rowSwipe.holdMs);
  }, [goHome]);

  useAnimatedReaction(
    () => released.get(),
    (side) => {
      if (side === 0) return;
      released.set(0);
      scheduleOnRN(run, side);
    },
    [run],
  );
  useAnimatedReaction(
    () => releaseSide(x.get()) !== 0,
    (past, before) => {
      if (past && before === false) scheduleOnRN(selectionTap);
    },
    [],
  );

  const pan = useMemo(() => Gesture.Pan()
    // No action on either side: the row is a plain row, and the tree is the same.
    .enabled(canRight || canLeft)
    // Sideways first, or it is a scroll: a vertical drag that drifts is never a swipe.
    .activeOffsetX([-rowSwipe.slop, rowSwipe.slop])
    .failOffsetY([-rowSwipe.slop, rowSwipe.slop])
    .onStart(() => {
      if (crossing.get()) return;
      origin.set(x.get());
      scheduleOnRN(setSwiping, true);
    })
    .onUpdate((event) => {
      if (crossing.get()) return;
      const next = origin.get() + event.translationX;
      // A side with no action does not travel.
      x.set(next > 0 ? (canRight ? next : 0) : canLeft ? next : 0);
      if (next !== 0) towards.set(next > 0 ? 1 : -1);
    })
    .onEnd((_event, success) => {
      if (crossing.get()) return;
      const side = success ? releaseSide(x.get()) : 0;
      if (side === 0) return goHome();
      crossing.set(true);
      x.set(withTiming(side * (width.get() + spacing.sm), { duration: rowSwipe.crossMs, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }, () => released.set(side)));
    }), [canRight, canLeft, x, origin, towards, released, crossing, width, goHome]);

  const follow = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));

  return (
    // Clipped only while it swipes: at rest the clip would cut the shadow a card's rim draws outside it. Never
    // flattened, or the view would be made anew under the thumb as the clip comes on.
    <View collapsable={false} onLayout={(event) => width.set(event.nativeEvent.layout.width)} style={{ borderRadius: radius.xl, borderCurve: "continuous", overflow: swiping ? "hidden" : "visible" }}>
      <GestureDetector gesture={pan}>
        <Animated.View style={follow}>
          <SwipeSides.Provider value={{ right, left }}>{children}</SwipeSides.Provider>
          {swiping ? <SwipeActions x={x} towards={towards} right={right} left={left} /> : null}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

function SwipeActions({ x, towards, right, left }: { x: SharedValue<number>; towards: SharedValue<1 | -1>; right?: RowAction; left?: RowAction }) {
  // Held from the swipe's start: the action lands while the row springs home,
  // and the icon beside it must not turn into its own undo.
  const [held] = useState({ right, left });
  return (
    <>
      {held.right ? <SwipeAction x={x} towards={towards} side={1} action={held.right} /> : null}
      {held.left ? <SwipeAction x={x} towards={towards} side={-1} action={held.left} /> : null}
    </>
  );
}

/** Beside the row and carried by it, never under it: a card is glass, and its action would read through its words. */
function SwipeAction({
  x,
  towards,
  side,
  action,
}: {
  x: SharedValue<number>;
  towards: SharedValue<1 | -1>;
  /** 1 for the action a rightward swipe brings in, -1 for the leftward one. */
  side: 1 | -1;
  action: RowAction;
}) {
  const { palette } = useTheme();
  const Icon = action.icon;
  const shown = useAnimatedStyle(() => ({ opacity: towards.get() === side ? 1 : 0 }));
  const lift = useAnimatedStyle(() => ({
    transform: [{ scale: withSpring(releaseSide(x.get()) === side ? rowSwipe.iconLift : 1, home) }],
  }));
  return (
    <Animated.View
      style={[
        {
          position: "absolute",
          top: 0,
          bottom: 0,
          width: "100%",
          backgroundColor: palette[action.tone],
          borderRadius: radius.xl,
          borderCurve: "continuous",
          alignItems: "center",
          ...(side === 1 ? { right: "100%", marginRight: spacing.sm, flexDirection: "row-reverse" } : { left: "100%", marginLeft: spacing.sm, flexDirection: "row" }),
        },
        shown,
      ]}
    >
      <Animated.View style={[{ width: rowSwipe.threshold - spacing.sm, alignItems: "center" }, lift]}>
        <Icon accessible={false} size={iconSize.control} color={palette[ON[action.tone]]} strokeWidth={iconStroke.mark} />
      </Animated.View>
    </Animated.View>
  );
}

const ON = { secondary: "onSecondary", primary: "onPrimary", destructive: "onDestructive" } as const;
