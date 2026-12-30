/**
 * The living ground on a phone: the kit's shader as a Skia runtime effect, its clock on the UI thread, so
 * React renders it once and never per frame. The browser's twin is `ground.tsx`.
 *
 * What the redesign's spike measured on the iOS simulator and the Android emulator, each a trap:
 * - Every frame is drawn, a third of the window's size. A 30 fps gate inside the frame callback slowed
 *   Android's callbacks to 33 ms; without one they come every 16.7 ms.
 * - The frame callback holds numbers only. A JavaScript error on the UI thread, such as a shared array
 *   changed in place, closes Expo Go.
 * - The canvas is never `opaque`, which on Android makes it a SurfaceView, a window of its own. A TextureView
 *   is a view like any other: it takes the stretch and lies under the cards. It has no animated ancestor,
 *   and it is the app's only canvas that stays (Skia issue 4039); a theme change's lives under a second.
 * - Skia numbers its canvases from 1000 in every JavaScript runtime, and keeps the numbers in the process. Expo Go
 *   opens the next app in the same process, where 1000 is marked as closed and its picture is thrown away: the
 *   ground stayed flat until Expo Go itself was closed. So each launch counts from a number of its own.
 * - Skia's own `useClock` cannot be paused, so the clock is a frame callback stopped with `setActive`.
 */

import { useEffect, useRef, useState } from "react";
import { AppState, View } from "react-native";
import { Canvas, Fill, Shader, Skia } from "@shopify/react-native-skia";
import { SkiaViewNativeId } from "@shopify/react-native-skia/src/views/SkiaViewNativeId";
import { useDerivedValue, useFrameCallback, useSharedValue } from "react-native-reanimated";
import { useSafeAreaFrame } from "react-native-safe-area-context";

import { PACE, SKSL, type UNIFORMS } from "./ground-shader.js";
import { onGroundPress, useGroundLook } from "./ground-state";

// The native side reads the number as an int32.
SkiaViewNativeId.current = Date.now() % 2 ** 31;

/** Null when Skia refuses the shader: nothing is drawn then, and the page's flat colour shows. */
const effect = Skia.RuntimeEffect.Make(SKSL);

/** How many times smaller than the window the canvas is each way, before it is stretched back: the folds are soft. */
const SHRINK = 3;

// Read here as plain numbers: the UI thread must not reach into the plain module.
const { start: START, step: STEP, ease: EASE, ripple: RIPPLE } = PACE;

/** Tested by what the app is known not to be: before its first event the state is `unknown` or none, and the app is in front. */
const away = (state: typeof AppState.currentState) => state === "background" || state === "inactive";

/** Mounted once, as the first thing the root draws. */
export function Ground() {
  const look = useGroundLook();
  // The root's own size: in Expo Go on Android the window's leaves the system bars out.
  const { width, height } = useSafeAreaFrame();
  const [front, setFront] = useState(() => !away(AppState.currentState));
  const moving = effect != null && look.on && front;

  const time = useSharedValue<number>(START);
  const calmNow = useSharedValue(look.calm);
  const calmAsked = useSharedValue(look.calm);
  const warmNow = useSharedValue(look.warm);
  const warmAsked = useSharedValue(look.warm);
  const ringX = useSharedValue(0);
  const ringY = useSharedValue(0);
  const ringR = useSharedValue(0);
  const age = useSharedValue(0);

  const clock = useFrameCallback((frame) => {
    "worklet";
    const s = Math.min(STEP, (frame.timeSincePreviousFrame ?? 0) / 1000);
    time.value += s;
    const closer = 1 - Math.exp(-s * EASE);
    calmNow.value += (calmAsked.value - calmNow.value) * closer;
    warmNow.value += (warmAsked.value - warmNow.value) * closer;
    if (ringR.value > 0) {
      age.value += s;
      if (age.value > RIPPLE) ringR.value = 0;
    }
  }, false);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => setFront(!away(state)));
    return () => subscription.remove();
  }, []);

  const drawnDark = useRef(look.dark);
  useEffect(() => {
    // `set`, not `.value`: the React Compiler refuses a write to what a hook returned.
    calmAsked.set(look.calm);
    warmAsked.set(look.warm);
    // A still ground has no later frame to arrive in, and a scheme changes at once: the theme animates that change itself.
    if (!moving || drawnDark.current !== look.dark) {
      calmNow.set(look.calm);
      warmNow.set(look.warm);
    }
    // A wave caught mid-flight would stay drawn.
    if (!moving) ringR.set(0);
    drawnDark.current = look.dark;
    clock.setActive(moving);
  }, [look.calm, look.warm, look.dark, moving, clock, calmAsked, calmNow, warmAsked, warmNow, ringR]);

  useEffect(
    () =>
      onGroundPress((x, y, r) => {
        // Only a ground that is moving answers.
        if (!moving) return;
        ringX.set(x / SHRINK);
        ringY.set(y / SHRINK);
        age.set(0);
        ringR.set(r / SHRINK);
      }),
    [moving, ringX, ringY, ringR, age],
  );

  const w = Math.ceil(width / SHRINK);
  const h = Math.ceil(height / SHRINK);
  const { dark, day, night } = look;
  // Typed by the shader's own list: a uniform it declares and this leaves out throws on the UI thread.
  const uniforms = useDerivedValue(
    (): Record<(typeof UNIFORMS)[number], number | readonly number[]> => ({
      size: [w, h],
      time: time.value,
      dark: dark ? 1 : 0,
      calm: calmNow.value,
      warm: warmNow.value,
      // The wrapper turns the picture over, so the body counts `ring` from the bottom.
      ring: [ringX.value, h - ringY.value, ringR.value],
      age: age.value,
      // The steady ripple is notal's record button; no screen of the apps holds one.
      loop: 0,
      d0: day[0],
      d1: day[1],
      d2: day[2],
      d3: day[3],
      n0: night[0],
      n1: night[1],
      n2: night[2],
      n3: night[3],
    }),
  );

  if (!effect) return null;
  return (
    <View
      pointerEvents="none"
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: "absolute", left: 0, top: 0, width: w, height: h, transform: [{ scale: SHRINK }], transformOrigin: "0 0" }}
    >
      <Canvas style={{ flex: 1 }}>
        <Fill>
          <Shader source={effect} uniforms={uniforms} />
        </Fill>
      </Canvas>
    </View>
  );
}
