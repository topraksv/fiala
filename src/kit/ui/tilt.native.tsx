/**
 * A band of light on a card that moves and turns as the phone tilts, by its transform alone. It is the first child of the one card a screen gives it
 * to: that card clips it (`Card` hides its overflow) and its text is drawn over it. The sensor is read and the band
 * moved on the UI thread, so React renders nothing while the phone turns.
 *
 * The sensor runs only while something mounts `Following`, so a covered screen, or a phone that asks for less
 * motion, reads none and keeps the light in the middle. A pane where nothing may show through has no light.
 */

import { useState } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import { useIsFocused } from "expo-router";
import Animated, { SensorType, useAnimatedSensor, useAnimatedStyle } from "react-native-reanimated";

import { motion, shine, tilt, useTheme } from "../../ui/theme";
import { useReduceTransparency } from "./glass-state";
import { alphaHex } from "./interaction";
import { useReducedMotion } from "./motion";

const { width: SHARE, angle: LEAN } = motion.skeleton.sheen;
const RANGE = tilt.range;
const DEGREES = 180 / Math.PI;

interface Size {
  width: number;
  height: number;
}

export function TiltLight() {
  const reducedMotion = useReducedMotion();
  const flat = useReduceTransparency();
  const focused = useIsFocused();
  const [card, setCard] = useState<Size | null>(null);
  if (flat) return null;
  return (
    <View
      aria-hidden
      onLayout={({ nativeEvent: { layout } }) => setCard({ width: layout.width, height: layout.height })}
      style={[StyleSheet.absoluteFill, { pointerEvents: "none" }]}
    >
      {card == null ? null : focused && !reducedMotion ? <Following card={card} /> : <Band card={card} />}
    </View>
  );
}

/** Gravity rather than the phone's rotation: its angles jump as a phone held upright passes the vertical. */
function Following({ card }: { card: Size }) {
  const { sensor } = useAnimatedSensor(SensorType.GRAVITY);
  const { width } = card;
  const style = useAnimatedStyle(() => {
    const { x, y, z } = sensor.value;
    // How far its right side is down from level, however far it leans back. At `range` the band is at the card's edge.
    const turned = Math.atan2(x, Math.hypot(y, z)) * DEGREES;
    const share = Math.min(RANGE, Math.max(-RANGE, turned)) / RANGE;
    return { transform: [{ translateX: share * (width / 2) }, { rotate: `${share * tilt.turn}deg` }] };
  });
  return (
    <Animated.View style={[StyleSheet.absoluteFill, style]}>
      <Band card={card} />
    </Animated.View>
  );
}

/** As wide and as leaning as the skeleton's, in light. */
function Band({ card: { width, height } }: { card: Size }) {
  const { scheme } = useTheme();
  const band: ViewStyle = {
    position: "absolute",
    left: (width - (width * Number.parseFloat(SHARE)) / 100) / 2,
    width: SHARE,
    // Taller than the card by its own height on each side, so leaning never brings an end into view.
    top: -height,
    bottom: -height,
    backgroundImage: `linear-gradient(90deg, ${shine}${alphaHex(0)}, ${shine}${alphaHex(tilt.light[scheme])}, ${shine}${alphaHex(0)})`,
    transform: [{ rotate: LEAN }],
  };
  return <View style={band} />;
}
