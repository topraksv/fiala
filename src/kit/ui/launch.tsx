/**
 * The cold start: the native splash's bare ground, then the mark drawing itself on
 * it, the name writing itself under it, and the app comes up from under it once it is ready and the
 * drawing is done and has rested — whichever is later, so a ready app waits
 * no longer than `brandMark.launch`. It lives as long as the root layout and leaves once, so coming
 * back from the background never replays it. Reduced motion shows the mark at
 * rest and removes the screen without a fade the moment the app is ready.
 */

import { useEffect, useState, useSyncExternalStore } from "react";
import { Animated, Appearance, Platform, StyleSheet, type ViewStyle } from "react-native";
import * as SplashScreen from "expo-splash-screen";

import { BrandMark, LAUNCH_HEIGHT, preloadBrandMark } from "../../ui/brand";
import { useReducedMotion } from "./motion";
import { brandMark, DEFAULT_PALETTE_ID, motion, PALETTES, useTheme } from "../../ui/theme";

/*
 * The native splash is the bare ground (`assets/brand/splash-blank.png`,
 * transparent: the plugin's Android 12 theme names an icon drawable whether or
 * not an image is given): a splash showing the finished mark handed over to
 * this one starting from nothing, so the owner saw the logo twice. Expo Go
 * draws it too: it shows no icon there. The mark's size is the app's
 * (`LAUNCH_HEIGHT` in `brand.tsx`).
 */

/**
 * The native splash's ground (`app.json`): the default palette's, in the
 * system's scheme, since it is drawn before any setting is read. A browser's
 * page already reads the stored palette (`src/app/+html.tsx`).
 */
const splashGround = () => (Platform.OS === "web" ? null : PALETTES[DEFAULT_PALETTE_ID][Appearance.getColorScheme() === "dark" ? "dark" : "light"].background);

let launched = false;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => (listeners.add(listener), () => void listeners.delete(listener));

let markDone = false;
const markListeners = new Set<() => void>();
const subscribeMark = (listener: () => void) => (markListeners.add(listener), () => void markListeners.delete(listener));
function markDrawn() {
  if (markDone) return;
  markDone = true;
  for (const listener of markListeners) listener();
}

/**
 * Whether the first screen may mount. On the web, only once the mark has
 * finished drawing: mounted mid-draw, its render held the main thread for a
 * frame of 80–120 ms (CPU slowed 4×), and the drawing jumped; mounted in the
 * rest after it, the same work lands while nothing moves. On a phone the mark
 * draws on the UI thread (`mark-intro.native.tsx`), so the first screen mounts
 * under it while it draws and is ready when it ends.
 */
export function useMarkDrawn(): boolean {
  return useSyncExternalStore(subscribeMark, () => markDone, () => false);
}

/** Whether the launch screen has left: a dialog opened before it would sit over the mark still drawing. */
export function useLaunched(): boolean {
  return useSyncExternalStore(subscribe, () => launched);
}

/** `shown` waits for the palette; `ready` is the app's first screen drawn under this one. */
export function Launch({ shown, ready }: { shown: boolean; ready: boolean }) {
  const { palette } = useTheme();
  const reducedMotion = useReducedMotion();
  const [drawn, setDrawn] = useState(false);
  const [drawable, setDrawable] = useState(false);
  const [gone, setGone] = useState(false);
  const [opacity] = useState(() => new Animated.Value(1));
  // Someone on another palette, or with the scheme forced, starts on a ground
  // that is not theirs: it turns into theirs as the mark draws, rather than
  // jumping the moment the splash gives way.
  const [from] = useState(splashGround);
  const [ground] = useState(() => new Animated.Value(0));
  // The palette's ground fades in over the splash's on the native driver: a
  // colour is not something it animates, an opacity is.
  const turns = from != null && from !== palette.background && !reducedMotion;
  const done = ready && (drawn || reducedMotion);

  useEffect(() => {
    let live = true;
    // A rejected chunk still ends the wait: the ground alone is the splash
    // without its mark, and the app behind it is what matters.
    const show = () => live && setDrawable(true);
    preloadBrandMark().then(show, show);
    return () => {
      live = false;
    };
  }, []);

  // A frame after the commit that holds the mark, since an effect runs after
  // the commit and not after the paint: the native splash gives way to the
  // same ground with the mark already on it.
  useEffect(() => {
    if (!shown || !drawable) return;
    const frame = requestAnimationFrame(() => SplashScreen.hide());
    return () => cancelAnimationFrame(frame);
  }, [shown, drawable]);

  useEffect(() => {
    // Reduced motion draws the mark at rest: there is nothing to wait for. A
    // phone's mark draws off the JavaScript thread, so nothing waits there either.
    if (reducedMotion || Platform.OS !== "web") markDrawn();
    if (!shown || reducedMotion) return;
    // Also ends the hold on the first screen, should the drawing's own clock not report its last frame.
    const timer = setTimeout(() => {
      markDrawn();
      setDrawn(true);
    }, brandMark.launch.draw + brandMark.launch.rest);
    return () => clearTimeout(timer);
  }, [shown, reducedMotion]);

  useEffect(() => {
    if (!shown || !turns) return;
    const animation = Animated.timing(ground, { toValue: 1, duration: motion.theme, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [shown, turns, ground]);

  useEffect(() => {
    if (!done) return;
    // Under reduced motion this screen can unmount before the frame above
    // hides the splash; it must never outlive it, and a second hide is a no-op.
    SplashScreen.hide();
    // RN Web's JS-driven opacity repaints the whole window every frame while
    // the first screen mounts under it; CSS fades it off the main thread, as
    // the theme veil does.
    if (Platform.OS === "web" || reducedMotion) {
      const timer = setTimeout(() => setGone(true), reducedMotion ? 0 : brandMark.launch.fade + motion.fadeTail);
      return () => clearTimeout(timer);
    }
    const animation = Animated.timing(opacity, { toValue: 0, duration: brandMark.launch.fade, useNativeDriver: true });
    animation.start(({ finished }) => finished && setGone(true));
    return () => animation.stop();
  }, [done, reducedMotion, opacity]);

  useEffect(() => {
    if (!gone || launched) return;
    launched = true;
    for (const listener of listeners) listener();
  }, [gone]);

  if (!shown || gone) return null;
  const leaving = done && !reducedMotion;
  return (
    <Animated.View
      pointerEvents={leaving ? "none" : "auto"}
      style={[
        StyleSheet.absoluteFill,
        {
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: turns ? from : palette.background,
        },
        Platform.OS === "web"
          ? ({
              opacity: leaving ? 0 : 1,
              transitionProperty: "opacity",
              transitionDuration: `${brandMark.launch.fade}ms`,
              transitionTimingFunction: motion.webEase,
            } as unknown as ViewStyle)
          : { opacity },
      ]}
    >
      {turns && <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: palette.background, opacity: ground }]} />}
      {drawable && <BrandMark height={LAUNCH_HEIGHT} duration={brandMark.launch.draw} named onDrawn={markDrawn} />}
    </Animated.View>
  );
}
