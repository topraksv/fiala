/**
 * A theme change on a phone: a disc in the new theme's ground opens from the control that asked and covers the page,
 * the page changes under it, and the disc fades off the changed page. The disc is one view that is always there, moved
 * on the UI thread, so it answers the press in the next frame however long the page then takes to draw itself again.
 * A picture of the page being left, with a hole growing in it, was the first way: taking one held the screen for 100
 * to 300 ms on the simulator, whatever its size, and drawing every tab as long again, before anything moved.
 * A change nobody asked for here (the system's own scheme) fades out of the background being left. Where motion is
 * reduced the change shows at once. The browser's twin is `theme-transition.tsx`.
 */

import { useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";
import { useColorScheme } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaFrame } from "react-native-safe-area-context";
import { scheduleOnUI } from "react-native-worklets";

import { choose, type Appearance, type Origin } from "./appearance";
import { isReducedMotion } from "./motion";
import { curve } from "./success-mark.native";
import { circle, motion, PALETTES, useTheme } from "../../ui/theme";

export { subscribeAppearance, type Appearance } from "./appearance";

const EASE = curve(motion.webEase);
/** Its radius nearly keeps one pace: on the family's ease it was over the page in a third of the time, and then stood there. */
const COVER = Easing.out(Easing.quad);
/** The share of the disc's growth after which the page begins to draw. */
const DRAW_AT = 0.65;
/** A frame that came this soon after the last, in ms, came on time: the changed page has reached the screen. */
const ON_TIME = 25;
/** Light enough to keep the interface legible through a change that has no disc. */
const VEIL_STRENGTH = 0.42;

let cover: ((next: Partial<Appearance>, commit: () => void, origin: Origin) => void) | null = null;

/** The settings screen's one door into the theme. `origin` is the middle of the control that asked, where the disc opens. */
export function setAppearance(next: Partial<Appearance>, _fromBackground: string, origin?: Origin) {
  const commit = choose(next);
  if (cover && origin && !isReducedMotion()) cover(next, commit, origin);
  else commit();
}

/** Rendered last in the root, over everything it changes. */
export function ThemeDissolve() {
  const { palette, scheme, paletteId, preference } = useTheme();
  const system = useColorScheme();
  const { width, height } = useSafeAreaFrame();
  const radius = Math.ceil(Math.hypot(width, height));

  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const grown = useSharedValue(0);
  const shade = useSharedValue(0);
  /** The disc has reached every corner. */
  const full = useSharedValue(false);
  const colour = useSharedValue<string>(palette.background);
  const disc = useAnimatedStyle(() => ({
    opacity: shade.value,
    backgroundColor: colour.value,
    transform: [{ translateX: x.value }, { translateY: y.value }, { scale: grown.value }],
  }));

  /** What the disc shows once it covers the page: more than one where a second control was pressed while it grew. */
  const waiting = useRef<(() => void)[]>([]);
  const covered = useRef(false);

  const change = () => {
    const commits = waiting.current;
    waiting.current = [];
    covered.current = commits.length > 0;
    for (const commit of commits) commit();
  };
  const open = useEffectEvent((next: Partial<Appearance>, commit: () => void, at: Origin) => {
    const wanted = next.theme ?? preference;
    const to = { paletteId: next.palette ?? paletteId, scheme: wanted === "system" ? (system === "dark" ? "dark" : "light") : wanted } as const;
    const growing = waiting.current.length > 0;
    // Nothing to see: the same look under another name.
    if (!growing && to.paletteId === paletteId && to.scheme === scheme) return commit();
    waiting.current.push(commit);
    colour.set(PALETTES[to.paletteId][to.scheme].background);
    if (growing) return;
    x.set(at.x - radius);
    y.set(at.y - radius);
    shade.set(1);
    full.set(false);
    grown.set(0);
    const reach = Math.hypot(Math.max(at.x, width - at.x), Math.max(at.y, height - at.y));
    grown.set(withTiming(reach / radius, { duration: motion.themeCover, easing: COVER }, () => {
      "worklet";
      full.value = true;
    }));
    // The page takes as long to draw as the disc still has to grow, so it lands under a disc that covers it.
    setTimeout(change, motion.themeCover * DRAW_AT);
  });
  useEffect(() => {
    cover = (next, commit, origin) => open(next, commit, origin);
    return () => {
      cover = null;
      // The disc is the change's dress, never its condition.
      for (const commit of waiting.current) commit();
    };
  }, []);

  const identity = `${paletteId}|${scheme}`;
  const seen = useRef({ identity, background: palette.background });
  useLayoutEffect(() => {
    const left = seen.current;
    seen.current = { identity, background: palette.background };
    if (left.identity === identity || isReducedMotion()) return;
    if (!covered.current) {
      colour.set(left.background);
      x.set(width / 2 - radius);
      y.set(height / 2 - radius);
      grown.set(1);
      shade.set(VEIL_STRENGTH);
      shade.set(withTiming(0, { duration: motion.theme, easing: EASE }));
      return;
    }
    covered.current = false;
    // Putting the changed page on screen holds the UI thread, and a fade begun before it would skip what it missed.
    scheduleOnUI(() => {
      "worklet";
      const lift = (last: number) =>
        requestAnimationFrame((now) => {
          if (full.value && now - last < ON_TIME) shade.value = withTiming(0, { duration: motion.themeLift, easing: EASE });
          else lift(now);
        });
      lift(0);
    });
  }, [identity, palette.background, width, height, radius, colour, x, y, grown, shade, full]);

  return (
    <Animated.View
      pointerEvents="none"
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ position: "absolute", left: 0, top: 0, width: radius * 2, height: radius * 2, borderRadius: circle(radius * 2) }, disc]}
    />
  );
}
