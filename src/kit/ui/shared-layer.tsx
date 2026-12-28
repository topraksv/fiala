/**
 * A row's mark carried, as one layer, into the screen its press opens: `carry` at the press, `Carried` round the mark
 * at both ends, `SharedLayer` once in the root layout. Reanimated's own shared transition is behind a build flag Expo
 * Go cannot set. Forward only, and drawn only once both ends are known (`docs/FAMILY.md` decision 91).
 */
import { createRef, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Animated, Platform, StyleSheet, View, type ViewInstance } from "react-native";
import { create } from "zustand";

import { motion, sharedLayer } from "../../ui/theme";
import { carried, type Box } from "./carry";
import { isReducedMotion, springTo } from "./motion";

/** A press gives it `from` alone; the new screen's mark adds the rest, and only then is anything drawn or hidden. */
interface Flight {
  id: string;
  from: Box;
  to?: Box;
  base?: Box;
  drawing?: ReactNode;
}

const useFlight = create<{ flight: Flight | null }>(() => ({ flight: null }));
const sources = new Map<string, RefObject<ViewInstance | null>>();
const layer = createRef<ViewInstance>();

// One store write takes the layer away and shows both ends: two would paint a frame with neither.
const end = () => useFlight.setState({ flight: null });

/** Called by the press that opens the screen, before it navigates. */
export function carry(id: string): void {
  const from = isReducedMotion() ? undefined : sources.get(id)?.current?.getBoundingClientRect();
  if (!from?.width) return;
  const flight: Flight = { id, from };
  useFlight.setState({ flight });
  // A screen with no such mark, or one that draws it too late to follow, was carried nothing.
  setTimeout(() => useFlight.getState().flight === flight && end(), sharedLayer.within);
}

/** One end of a carried mark, round the mark itself: where it leaves a row, or with `lands` its place in the screen that opens. */
export function Carried({ id, lands = false, children }: { id: string; lands?: boolean; children: ReactNode }) {
  const mark = useRef<ViewInstance>(null);
  // The landing end is unseen from the press on, so from its first render; the row's only once the layer is out.
  const out = useFlight(({ flight }) => flight?.id === id && (lands || flight.to != null));
  const land = useEffectEvent(() => {
    const flight = useFlight.getState().flight;
    if (flight?.id !== id || flight.to) return;
    const to = mark.current?.getBoundingClientRect();
    const base = layer.current?.getBoundingClientRect();
    useFlight.setState({ flight: to?.width && base ? { ...flight, to, base, drawing: children } : null });
  });
  // A layout effect, or the new screen paints a frame with the mark nowhere.
  useLayoutEffect(() => {
    if (!lands) {
      sources.set(id, mark);
      return () => void (sources.get(id) === mark && sources.delete(id));
    }
    land();
    return () => void (useFlight.getState().flight?.id === id && end());
  }, [id, lands]);
  return (
    <View ref={mark} testID={lands ? "carried-to" : "carried-from"} collapsable={false} style={{ opacity: out ? 0 : 1 }}>
      {children}
    </View>
  );
}

/** The one layer, drawn by the root layout beside `OverlaySlot`: over the routes and outside what a sheet sets back. */
export function SharedLayer() {
  const flight = useFlight((state) => state.flight);
  return (
    <View ref={layer} collapsable={false} pointerEvents="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
      {flight?.to && flight.base ? <Flying key={flight.id} from={flight.from} to={flight.to} base={flight.base} drawing={flight.drawing} /> : null}
    </View>
  );
}

function Flying({ from, to, base, drawing }: { from: Box; to: Box; base: Box; drawing: ReactNode }) {
  const node = useRef<ViewInstance>(null);
  const [gone] = useState(() => new Animated.Value(0));
  const { x, y, scale } = carried(from, to);
  // A layout effect, or a browser paints the layer once on the mark's new place before it starts from the old.
  useLayoutEffect(() => {
    if (Platform.OS !== "web") {
      const spring = springTo(gone, 1);
      spring.start(({ finished }) => void (finished && end()));
      return () => spring.stop();
    }
    // The browser's own animation: RN Web's Animated renders this component on every frame, while the screen under it mounts.
    const flown = (node.current as unknown as HTMLElement).animate(
      [{ transform: `translate(${x}px, ${y}px) scale(${scale})` }, { transform: "none" }],
      { duration: motion.springWindow.entrance, easing: motion.webEase },
    );
    flown.onfinish = end;
    return () => flown.cancel();
  }, [gone, x, y, scale]);
  const home = (start: number, rest: number) => gone.interpolate({ inputRange: [0, 1], outputRange: [start, rest] });
  // Placed against the layer's own box, so where the window begins on each platform is nobody's assumption.
  const place = { position: "absolute", left: to.x - base.x, top: to.y - base.y, width: to.width, height: to.height } as const;
  // In a browser the style is the resting place alone, so the animation's end is the landing and no frame snaps back.
  return (
    <Animated.View ref={node} testID="shared-layer" style={[place, Platform.OS !== "web" && { transform: [{ translateX: home(x, 0) }, { translateY: home(y, 0) }, { scale: home(scale, 1) }] }]}>
      {drawing}
    </Animated.View>
  );
}
