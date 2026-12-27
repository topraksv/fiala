import { useEffect, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, Animated, Easing, Platform, type EmitterSubscription } from "react-native";
import { motion } from "../../ui/theme";

let reducedMotion = false;
let nativeSubscription: EmitterSubscription | null = null;
const listeners = new Set<() => void>();

function updateReducedMotion(next: boolean) {
  if (reducedMotion === next) return;
  reducedMotion = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    void AccessibilityInfo.isReduceMotionEnabled().then(updateReducedMotion).catch(() => {});
    nativeSubscription = AccessibilityInfo.addEventListener("reduceMotionChanged", updateReducedMotion);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      nativeSubscription?.remove();
      nativeSubscription = null;
    }
  };
}

/** One shared native listener backs every animated primitive in the app. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, () => reducedMotion, () => false);
}

/**
 * A wait's breath: nothing before `motion.reveal`, then 0 → 1 → 0 over twice
 * `period`, held at `still` under Reduce Motion. `null` while hidden.
 */
export function useWaitBreath(period: number, still: number): Animated.Value | null {
  const reduced = useReducedMotion();
  const [breath] = useState(() => new Animated.Value(0));
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), motion.reveal);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!shown) return;
    if (reduced) return void breath.setValue(still);
    const step = (toValue: number) => Animated.timing(breath, { toValue, duration: period, easing: Easing.inOut(Easing.quad), useNativeDriver: Platform.OS !== "web" });
    const loop = Animated.loop(Animated.sequence([step(1), step(0)]));
    loop.start();
    return () => loop.stop();
  }, [shown, reduced, breath, period, still]);
  return shown ? breath : null;
}

/**
 * The same answer without subscribing, for a style a Pressable already
 * re-renders to produce: a hook there adds a subscriber per control on screen.
 */
export function isReducedMotion(): boolean {
  return reducedMotion;
}

/** A token holds CSS's `cubic-bezier(…)` and `Animated.timing` takes a function: the curve is read from it, never retyped. */
export function curve(css: string): (t: number) => number {
  const [x1 = 0, y1 = 0, x2 = 1, y2 = 1] = (css.match(/[\d.]+/g) ?? []).map(Number);
  return Easing.bezier(x1, y1, x2, y2);
}

/**
 * The spring every moving part shares, so a gesture's settle and a mount's
 * arrival feel alike. `native: false` is for geometry the native driver cannot
 * move, such as an SVG dash.
 */
export function springTo(value: Animated.Value, toValue: number, native = true): Animated.CompositeAnimation {
  return Animated.spring(value, { toValue, useNativeDriver: native && Platform.OS !== "web", ...motion.spring.entrance });
}

/** Springs `value` to `target` whenever the target moves; under reduced motion it jumps there. */
export function useSpringTo(value: Animated.Value, target: number, native = true): void {
  const reducedMotion = useReducedMotion();
  useEffect(() => {
    if (reducedMotion) {
      value.setValue(target);
      return;
    }
    const animation = springTo(value, target, native);
    animation.start();
    return () => animation.stop();
  }, [value, target, reducedMotion, native]);
}

let reduceTransparency = false;
let transparencySubscription: EmitterSubscription | null = null;
const transparencyListeners = new Set<() => void>();

function updateReduceTransparency(next: boolean) {
  if (reduceTransparency === next) return;
  reduceTransparency = next;
  for (const listener of transparencyListeners) listener();
}

let transparencyQuery: MediaQueryList | null = null;

/**
 * react-native-web's AccessibilityInfo has no transparency query; the browser's media query answers, and its
 * `matches` is live, so a first render already reads the truth. `null` on the server and without `matchMedia`.
 */
function webTransparency(): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null;
  return (transparencyQuery ??= window.matchMedia("(prefers-reduced-transparency: reduce)"));
}

function subscribeTransparency(listener: () => void) {
  if (Platform.OS === "web") {
    const query = webTransparency();
    query?.addEventListener("change", listener);
    return () => query?.removeEventListener("change", listener);
  }
  transparencyListeners.add(listener);
  // Android has no such setting: its query always answers false and it sends no change.
  if (transparencyListeners.size === 1 && Platform.OS === "ios") {
    void AccessibilityInfo.isReduceTransparencyEnabled().then(updateReduceTransparency).catch(() => {});
    transparencySubscription = AccessibilityInfo.addEventListener("reduceTransparencyChanged", updateReduceTransparency);
  }
  return () => {
    transparencyListeners.delete(listener);
    if (transparencyListeners.size === 0) {
      transparencySubscription?.remove();
      transparencySubscription = null;
    }
  };
}

function systemReduceTransparency(): boolean {
  return Platform.OS === "web" ? webTransparency()?.matches === true : reduceTransparency;
}

/**
 * What the system asks: iOS "Reduce Transparency", or a browser's `prefers-reduced-transparency`. Android cannot
 * report it, so it is false there. What a pane obeys is `useReduceTransparency` in `glass-state.ts`, which adds
 * the person's own switch.
 */
export function useSystemReduceTransparency(): boolean {
  return useSyncExternalStore(subscribeTransparency, systemReduceTransparency, () => false);
}
