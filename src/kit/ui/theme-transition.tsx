/**
 * A theme change that does not read as a reload. In a browser with View Transitions the page in its new theme opens
 * as a circle from the control that asked, or cross-fades when no control is named. Everywhere else, phones
 * included, `ThemeDissolve` fades the PREVIOUS background over the new theme, armed before the change commits so the
 * first frame is veiled. Where motion is reduced the change shows at once.
 */

import { useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { Animated, Easing, Platform, StyleSheet, type ViewStyle } from "react-native";
import { APPEARANCE_KEYS, kv } from "../services/kv";
import { isReducedMotion, useReducedMotion } from "./motion";
import { motion, useTheme, type PaletteId, type ThemePreference } from "../../ui/theme";

type ViewTransition = { ready: Promise<void>; finished: Promise<void> };
type ViewTransitionStarter = { startViewTransition: (callback: () => void) => ViewTransition & { skipTransition: () => void } };

/** A place in the window, in its own points. */
interface Origin {
  x: number;
  y: number;
}

// The old page stays whole underneath and the new one is cut to a growing circle over it. Only under the root's
// attribute, so a change that names no control keeps the browser's own cross-fade.
const CIRCLE = `
:root[data-kit-theme-circle]::view-transition-old(root) { animation: none; z-index: 0; }
:root[data-kit-theme-circle]::view-transition-new(root) { animation: kit-theme-circle ${motion.themeCircle}ms ${motion.webEase} both; z-index: 1; }
@keyframes kit-theme-circle {
  from { clip-path: circle(0 at var(--kit-theme-x) var(--kit-theme-y)); }
  to { clip-path: circle(var(--kit-theme-r) at var(--kit-theme-x) var(--kit-theme-y)); }
}
`;

if (typeof document !== "undefined" && !document.getElementById("kit-theme-circle")) {
  const style = document.createElement("style");
  style.id = "kit-theme-circle";
  style.textContent = CIRCLE;
  document.head.append(style);
}

/** The circle now opening: a change made during it starts another, and the first one's end must not close that one. */
let opening = 0;

/** Readies the root for the circle; its return ends it. The radius reaches the window's farthest corner. */
function openCircle({ x, y }: Origin): () => void {
  const mine = ++opening;
  const root = document.documentElement;
  const reach = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  root.style.setProperty("--kit-theme-x", `${x}px`);
  root.style.setProperty("--kit-theme-y", `${y}px`);
  root.style.setProperty("--kit-theme-r", `${reach}px`);
  root.toggleAttribute("data-kit-theme-circle", true);
  return () => {
    if (mine === opening) root.toggleAttribute("data-kit-theme-circle", false);
  };
}

let pendingBackground: string | null = null;

/** The document, where the browser can draw the change itself. */
function viewTransitionDocument(): ViewTransitionStarter | null {
  const doc = typeof document === "undefined" ? null : (document as unknown as Partial<ViewTransitionStarter>);
  return typeof doc?.startViewTransition === "function" ? (doc as ViewTransitionStarter) : null;
}

export interface Appearance {
  theme: ThemePreference;
  palette: PaletteId;
}

const appearanceListeners = new Set<(next: Partial<Appearance>) => void>();

export function subscribeAppearance(listener: (next: Partial<Appearance>) => void): () => void {
  appearanceListeners.add(listener);
  return () => void appearanceListeners.delete(listener);
}

/**
 * The settings screen's one door into the theme. `fromBackground` is what the veil fades out of; `origin` is the
 * middle of the control that asked, where a browser's circle opens. A phone takes the veil whatever `origin` says.
 */
export function setAppearance(next: Partial<Appearance>, fromBackground: string, origin?: Origin) {
  // A write the keychain refuses still leaves the choice applied for this run.
  if (next.theme) kv.set(APPEARANCE_KEYS.theme, next.theme).catch(() => {});
  if (next.palette) kv.set(APPEARANCE_KEYS.palette, next.palette).catch(() => {});
  let committed = false;
  const commit = () => {
    if (committed) return;
    committed = true;
    for (const listener of appearanceListeners) listener(next);
  };
  if (isReducedMotion()) return commit();
  const doc = viewTransitionDocument();
  pendingBackground = doc ? null : fromBackground;
  if (!doc) return commit();
  const close = origin ? openCircle(origin) : () => {};
  try {
    // React 19 flushes a click synchronously, so the commit lands before the "after" snapshot.
    // `flushSync` through a dynamic import never resolved in the Metro web bundle.
    const circle = doc.startViewTransition(commit);
    // Until it ends the page is a picture that takes no press, so a press ends it. A mouse's click would still go to
    // the picture, where its button went down: the capture gives it to what stands there.
    const skip = (e: PointerEvent) => {
      circle.skipTransition();
      document.elementFromPoint(e.clientX, e.clientY)?.setPointerCapture(e.pointerId);
    };
    const done = () => {
      document.removeEventListener("pointerdown", skip, true);
      close();
    };
    document.addEventListener("pointerdown", skip, true);
    // A transition cut short by the next one, or by a press, refuses `ready`; the change itself was made.
    circle.ready.catch(() => {});
    circle.finished.then(done, done);
  } catch {
    // A backgrounded document can refuse a transition; the preference still applies.
    close();
    commit();
  }
}

/** Light enough to keep the interface legible through the change. */
const VEIL_STRENGTH = 0.42;

// A layout effect, or the new theme paints un-veiled for one frame. Chosen at
// module scope so hook order never changes and a static web render never calls it.
const useThemeChangeEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Rendered last in the root, so the palette being left covers everything while it fades. */
export function ThemeDissolve() {
  // Out of the React Compiler: this reads `pendingBackground`, armed outside React, and compiled the
  // veil's style was cached on hook inputs alone, so the native fade froze at full strength.
  "use no memo";
  const { palette, scheme, paletteId, preference } = useTheme();
  const reducedMotion = useReducedMotion();
  const identity = `${paletteId}|${scheme}`;
  const previous = useRef(identity);
  const previousBackground = useRef(palette.background);
  const browserCrossFades = viewTransitionDocument() != null;
  const [progress] = useState(() => new Animated.Value(0));
  const [from, setFrom] = useState<string | null>(null);
  const [webVeiled, setWebVeiled] = useState(false);
  const [, redraw] = useReducer((drawn: number) => drawn + 1, 0);
  const prepared = pendingBackground;
  const veil = from ?? prepared;

  // Keyed on `preference` too: a choice that resolves to the scheme already
  // showing still armed the veil, and only this effect disarms it.
  useThemeChangeEffect(() => {
    const before = previous.current;
    const background = pendingBackground ?? previousBackground.current;
    pendingBackground = null;
    previous.current = identity;
    previousBackground.current = palette.background;
    if (before === identity || reducedMotion || browserCrossFades) {
      setFrom(null);
      // `from` was null already: without this the veil this render armed would stay up.
      return redraw();
    }
    setFrom(background);
    // RN Web's JS-driven Animated repaints a full-screen opacity every frame and
    // hitches against the theme repaint; mount the veil once and let CSS fade it.
    if (Platform.OS === "web") {
      setWebVeiled(true);
      const frame = window.requestAnimationFrame(() => setWebVeiled(false));
      const timer = window.setTimeout(() => setFrom(null), motion.theme + motion.fadeTail);
      return () => {
        window.cancelAnimationFrame(frame);
        window.clearTimeout(timer);
        setFrom(null);
      };
    }
    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: motion.theme,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished) setFrom(null);
    });
    return () => {
      animation.stop();
      setFrom(null);
    };
  }, [identity, preference, palette.background, progress, reducedMotion, browserCrossFades]);

  if (!veil) return null;
  return (
    <Animated.View
      testID="theme-dissolve"
      pointerEvents="none"
      aria-hidden
      style={[
        StyleSheet.absoluteFill,
        { backgroundColor: veil },
        Platform.OS === "web"
          ? ({
              opacity: webVeiled || prepared ? VEIL_STRENGTH : 0,
              transitionProperty: "opacity",
              transitionDuration: `${motion.theme}ms`,
              transitionTimingFunction: motion.webEase,
              willChange: "opacity",
            } as unknown as ViewStyle)
          : { opacity: prepared ? VEIL_STRENGTH : progress.interpolate({ inputRange: [0, 1], outputRange: [VEIL_STRENGTH, 0] }) },
      ]}
    />
  );
}
