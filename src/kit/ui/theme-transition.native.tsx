/**
 * A theme change on a phone, as the browser draws it (`theme-transition.tsx`): the page in its new theme opens as a
 * circle from the control that asked. The page being left stands over the new one as a picture, and a growing hole
 * in it shows what is under. The new theme is drawn only once that picture is on screen, so the redraw of every kept
 * screen is not seen either. A change nobody asked for here (the system's own scheme) fades out of the background
 * being left. Where motion is reduced the change shows at once.
 */

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { Platform, StyleSheet, TurboModuleRegistry, View, type TurboModule, type ViewInstance } from "react-native";
import { Canvas, Circle, Image, makeImageFromView, Skia, type SkImage } from "@shopify/react-native-skia";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaFrame } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";

import { choose, type Appearance, type Origin } from "./appearance";
import { isReducedMotion } from "./motion";
import { curve } from "./success-mark.native";
import { motion, useTheme } from "../../ui/theme";

export { subscribeAppearance, type Appearance } from "./appearance";

/** `react-native-view-shot`'s native half, which Expo Go carries: the package is not installed, and without it iOS fades the change. */
interface ViewShot extends TurboModule {
  captureScreen: (options: { format: "jpg"; quality: number; result: "base64" }) => Promise<string>;
}

/**
 * The page as it stands. Each platform has one way that works. Skia's moves the view into another window on iOS,
 * which left it blank and closed Expo Go (the routes hold view controllers); ViewShot's draws the ground over the
 * page on Android, and drawing the layers by hand on iOS took a second over the shadows.
 */
async function take(host: ViewInstance): Promise<SkImage | null> {
  if (Platform.OS === "android") return makeImageFromView({ current: host.parentNode } as unknown as Parameters<typeof makeImageFromView>[0]);
  const jpg = await TurboModuleRegistry.getEnforcing<ViewShot>("RNViewShot").captureScreen({ format: "jpg", quality: 0.95, result: "base64" });
  return Skia.Image.MakeImageFromEncoded(Skia.Data.fromBase64(jpg));
}

interface Picture {
  id: number;
  image: SkImage;
  origin?: Origin;
  commit: () => void;
}

/** Frames the picture's canvas takes to reach the screen, and then the new theme under it. */
const SETTLE = 4;

const OUT = curve(motion.webEase);
/** Light enough to keep the interface legible through the change. */
const VEIL_STRENGTH = 0.42;

let leave: ((commit: () => void, origin?: Origin) => void) | null = null;

/** The settings screen's one door into the theme. `origin` is the middle of the control that asked, where the circle opens. */
export function setAppearance(next: Partial<Appearance>, _fromBackground: string, origin?: Origin) {
  const commit = choose(next);
  if (leave && !isReducedMotion()) leave(commit, origin);
  else commit();
}

/**
 * Rendered last in the root and outside every animated view, as Skia's canvas asks (`ground.native.tsx`). The view
 * around it is the page that is pictured, so it is `collapsable={false}`: otherwise it holds its colour alone.
 */
export function ThemeDissolve() {
  const host = useRef<ViewInstance>(null);
  const [pictures, setPictures] = useState<Picture[]>([]);

  useEffect(() => {
    leave = (commit, origin) => {
      take(host.current!)
        .then((image) => {
          if (image) setPictures((shown) => [...shown, { id: (shown.at(-1)?.id ?? 0) + 1, image, origin, commit }]);
          else commit();
        })
        // The picture is the change's dress, never its condition.
        .catch(commit);
    };
    return () => void (leave = null);
  }, []);

  return (
    <View ref={host} collapsable={false} pointerEvents="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
      <Veil armed={pictures.length === 0} />
      {pictures.map((picture) => (
        <Opening key={picture.id} {...picture} onOpen={() => setPictures((shown) => shown.filter(({ id }) => id > picture.id))} />
      ))}
    </View>
  );
}

function Opening({ image, origin, commit, onOpen }: Picture & { onOpen: () => void }) {
  const { width, height } = useSafeAreaFrame();
  const { x, y } = origin ?? { x: width / 2, y: height / 2 };
  const r = useSharedValue(0);

  const open = useEffectEvent(() => {
    const reach = Math.hypot(Math.max(x, width - x), Math.max(y, height - y));
    r.set(withTiming(reach, { duration: motion.themeCircle, easing: OUT }, () => {
      "worklet";
      scheduleOnRN(onOpen);
    }));
  });
  const end = useEffectEvent(() => {
    commit();
    image.dispose();
  });
  useEffect(() => {
    let passed = 0;
    let frame = requestAnimationFrame(function step() {
      passed += 1;
      if (passed === SETTLE) commit();
      if (passed === 2 * SETTLE) open();
      else frame = requestAnimationFrame(step);
    });
    return () => {
      cancelAnimationFrame(frame);
      end();
    };
  }, [commit]);

  return (
    <Canvas style={StyleSheet.absoluteFill} colorSpace="srgb" androidWarmup>
      <Image image={image} x={0} y={0} width={width} height={height} fit="fill" />
      <Circle cx={x} cy={y} r={r} color="black" blendMode="clear" />
    </Canvas>
  );
}

/** The background being left, faded off a change that has no picture. */
function Veil({ armed }: { armed: boolean }) {
  const { palette, scheme, paletteId } = useTheme();
  const identity = `${paletteId}|${scheme}`;
  const seen = useRef({ identity, background: palette.background });
  const [from, setFrom] = useState<string>();
  const strength = useSharedValue(0);
  const fading = useAnimatedStyle(() => ({ opacity: strength.value }));
  useLayoutEffect(() => {
    const left = seen.current;
    seen.current = { identity, background: palette.background };
    if (left.identity === identity || !armed || isReducedMotion()) return;
    setFrom(left.background);
    strength.set(VEIL_STRENGTH);
    strength.set(withTiming(0, { duration: motion.theme, easing: OUT }));
  }, [identity, palette.background, armed, strength]);
  return from ? <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: from }, fading]} /> : null;
}
