/**
 * The cold start: the native splash's bare ground, then the mark drawing itself on
 * it, the name writing itself under it. Once the app is ready and the drawing is done,
 * whichever is later, the mark rests a moment, grows and goes, a ring opens round it and the cover fades off the first
 * screen (`launchMelt`). It lives as long as the root layout and leaves once, so coming back from the
 * background never replays it. Reduced motion shows the mark at rest for `launchMelt.still`, or until the
 * app is ready where that is later, and removes the screen without a fade.
 */

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Animated, Appearance, Easing, Platform, StyleSheet, type ViewStyle } from "react-native";
import * as SplashScreen from "expo-splash-screen";

import { tr } from "../../i18n/tr";
import { BrandMark, LAUNCH_HEIGHT, preloadBrandMark } from "../../ui/brand";
import { curve, useReducedMotion } from "./motion";
import { borderWidth, brandMark, circle, DEFAULT_PALETTE_ID, launchMelt, motion, PALETTES, useTheme } from "../../ui/theme";

/*
 * The native splash is the bare ground (`assets/brand/splash-blank.png`,
 * transparent: the plugin's Android 12 theme names an icon drawable whether or
 * not an image is given): a splash showing the finished mark handed over to
 * this one starting from nothing, so the owner saw the logo twice. Expo Go
 * draws it too: it shows no icon there. The mark's size is the app's
 * (`LAUNCH_HEIGHT` in `brand.tsx`).
 */

/**
 * The native splash's ground (`app.json`): every palette's, in the system's
 * scheme, since it is drawn before any setting is read. A browser's page
 * already wears the stored scheme's (`src/app/+html.tsx`).
 */
const splashGround = () => (Platform.OS === "web" ? null : PALETTES[DEFAULT_PALETTE_ID][Appearance.getColorScheme() === "dark" ? "dark" : "light"].background);

const { ms: MELT, hold, mark, ring, home } = launchMelt;
/** How long the mark stays before it grows: the ring comes up behind it meanwhile. */
const MARK_STAYS = mark.fadeFrom * mark.ms;

// The browser's own clock: RN Web's JS-driven values repaint the whole window every frame while the first
// screen mounts under this one. A phone runs the same melt on the native driver.
const KEYFRAMES = `
@keyframes kit-launch-cover { 0%, ${hold * 100}% { opacity: 1; } to { opacity: 0; } }
@keyframes kit-launch-mark { 0%, ${mark.fadeFrom * 100}% { transform: none; opacity: 1; animation-timing-function: ${motion.webEase}; } to { transform: scale(${mark.to}); opacity: 0; } }
@keyframes kit-launch-ring { from { transform: scale(${ring.from}); opacity: 0; } ${mark.fadeFrom * 100}% { transform: scale(${ring.from}); opacity: ${ring.opacity}; animation-timing-function: ${motion.webEase}; } to { transform: scale(${ring.to}); opacity: 0; } }
`;
if (typeof document !== "undefined" && !document.getElementById("kit-launch-keyframes")) {
  const style = document.createElement("style");
  style.id = "kit-launch-keyframes";
  style.textContent = KEYFRAMES;
  document.head.append(style);
  // The mark is the first thing a browser paints, and asked for after the first commit its drawing held that paint by a request.
  void preloadBrandMark().catch(() => {});
}
const played = (part: "cover" | "mark" | "ring", lasts: number) => ({ animation: `kit-launch-${part} ${lasts}ms linear both` }) as unknown as ViewStyle;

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

/** The view that holds the first screen, grown to its size as the cover fades off it. */
const grown = Platform.OS === "web" ? null : new Animated.Value(1);
export const firstScreen = grown ? { flex: 1, transform: [{ scale: grown }] } : { flex: 1 };

const between = (value: Animated.Value, from: number, to: number) => value.interpolate({ inputRange: [0, 1], outputRange: [from, to] });

/** The ring that opens round the mark as it goes: it comes up over `arrive`, and leaves over the mark's own `grow`. */
function Ring({ arrive, grow }: { arrive: Animated.Value; grow: Animated.Value }) {
  const { palette } = useTheme();
  return (
    <Animated.View
      style={[
        {
          position: "absolute",
          width: LAUNCH_HEIGHT,
          height: LAUNCH_HEIGHT,
          borderRadius: circle(LAUNCH_HEIGHT),
          borderWidth: borderWidth.selected,
          borderColor: palette.primary,
        },
        Platform.OS === "web"
          ? played("ring", mark.ms)
          : { opacity: Animated.multiply(arrive, between(grow, ring.opacity, 0)), transform: [{ scale: between(grow, ring.from, ring.to) }] },
      ]}
    />
  );
}

/** `shown` waits for the palette; `ready` is the app's first screen drawn under this one. */
export function Launch({ shown, ready }: { shown: boolean; ready: boolean }) {
  const { palette } = useTheme();
  const reducedMotion = useReducedMotion();
  const [drawn, setDrawn] = useState(false);
  const [drawable, setDrawable] = useState(false);
  const [gone, setGone] = useState(false);
  const [cover] = useState(() => new Animated.Value(1));
  const [arrive] = useState(() => new Animated.Value(0));
  const [grow] = useState(() => new Animated.Value(0));
  // Someone on another palette, or with the scheme forced, starts on a ground
  // that is not theirs: it turns into theirs as the mark draws, rather than
  // jumping the moment the splash gives way.
  const [from] = useState(splashGround);
  const [ground] = useState(() => new Animated.Value(0));
  // The palette's ground fades in over the splash's on the native driver: a
  // colour is not something it animates, an opacity is.
  const turns = from != null && from !== palette.background && !reducedMotion;
  const done = ready && drawn;
  const finish = useCallback(() => {
    markDrawn();
    setDrawn(true);
  }, []);

  useEffect(() => {
    let live = true;
    const show = () => live && setDrawable(true);
    // A rejected chunk still ends the wait: the ground alone is the splash
    // without its mark, and the app behind it is what matters.
    preloadBrandMark().then(show, finish);
    return () => {
      live = false;
    };
  }, [finish]);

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
    if (!shown) return;
    // The drawing says itself when it is done (`onDrawn`); this only ends the wait should it never say so.
    const timer = setTimeout(finish, reducedMotion ? launchMelt.still : 2 * brandMark.launch.draw);
    return () => clearTimeout(timer);
  }, [shown, reducedMotion, finish]);

  useEffect(() => {
    if (!shown || !turns) return;
    const animation = Animated.timing(ground, { toValue: 1, duration: motion.theme, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [shown, turns, ground]);

  useEffect(() => {
    if (!done || gone) return;
    // Under reduced motion this screen can unmount before the frame above
    // hides the splash; it must never outlive it, and a second hide is a no-op.
    SplashScreen.hide();
    if (Platform.OS === "web" && !reducedMotion) document.getElementById("first")!.animate({ scale: [home, home, 1], easing: motion.webEase }, MELT);
    if (Platform.OS === "web" || reducedMotion) {
      grown?.setValue(1);
      const timer = setTimeout(() => setGone(true), reducedMotion ? 0 : MELT + motion.fadeTail);
      return () => clearTimeout(timer);
    }
    grown!.setValue(home);
    const animation = Animated.parallel([
      Animated.timing(grown!, { toValue: 1, delay: MELT / 2, duration: MELT / 2, easing: curve(motion.webEase), useNativeDriver: true }),
      Animated.timing(cover, { toValue: 0, delay: hold * MELT, duration: MELT - hold * MELT, easing: Easing.linear, useNativeDriver: true }),
      Animated.timing(arrive, { toValue: 1, duration: MARK_STAYS, easing: Easing.linear, useNativeDriver: true }),
      Animated.timing(grow, { toValue: 1, delay: MARK_STAYS, duration: mark.ms - MARK_STAYS, easing: curve(motion.webEase), useNativeDriver: true }),
    ]);
    animation.start(({ finished }) => finished && setGone(true));
    return () => animation.stop();
  }, [done, gone, reducedMotion, cover, arrive, grow]);

  useEffect(() => {
    if (!gone || launched) return;
    launched = true;
    for (const listener of listeners) listener();
  }, [gone]);

  if (!shown || gone) return null;
  const leaving = done && !reducedMotion;
  const web = Platform.OS === "web";
  return (
    // It takes every touch until it is gone: for the first part of the melt the screen under it cannot be seen.
    <Animated.View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={tr.common.opening}
      aria-busy
      style={[
        StyleSheet.absoluteFill,
        {
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: turns ? from : palette.background,
        },
        web ? leaving && played("cover", MELT) : { opacity: cover },
      ]}
    >
      {turns && <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: palette.background, opacity: ground }]} />}
      {leaving && <Ring arrive={arrive} grow={grow} />}
      {drawable && (
        <Animated.View style={web ? leaving && played("mark", mark.ms) : { opacity: between(grow, 1, 0), transform: [{ scale: between(grow, 1, mark.to) }] }}>
          <BrandMark height={LAUNCH_HEIGHT} duration={brandMark.launch.draw} named onDrawn={finish} />
        </Animated.View>
      )}
    </Animated.View>
  );
}
