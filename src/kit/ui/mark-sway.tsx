/**
 * How a mark beside words waits and answers, on the web: CSS animations on layers that are drawn once. The twin is
 * `mark-sway.native.tsx`, with the same props.
 */

import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import type { Stem } from "./mark-parts";
import { markSway } from "../../ui/theme";

/** `lives` while it is seen and may move; `moment` counts the times it was asked to answer. */
export type Sway = { lives: boolean; moment: number };

const { ms, lag, leaf, rock, answer } = markSway;
const KEYFRAMES = `
@keyframes kit-mark-sway { from { transform: rotate(calc(var(--kit-mark-turn) * ${-leaf}deg)); } to { transform: rotate(calc(var(--kit-mark-turn) * ${leaf}deg)); } }
@keyframes kit-mark-rock { from { transform: rotate(${-rock}deg); } to { transform: rotate(${rock}deg); } }
@keyframes kit-mark-answer { 30% { transform: rotate(calc(var(--kit-mark-turn) * ${answer.turn}deg)) scale(${answer.fold}); } 66% { transform: rotate(calc(var(--kit-mark-turn) * ${answer.back}deg)) scale(${answer.swell}); } }
@keyframes kit-mark-bump { 35% { transform: scale(${answer.wide}, ${answer.low}); } 70% { transform: scale(${answer.low}, ${answer.wide}); } }
`;
if (typeof document !== "undefined" && !document.getElementById("kit-mark-sway-keyframes")) {
  const style = document.createElement("style");
  style.id = "kit-mark-sway-keyframes";
  style.textContent = KEYFRAMES;
  document.head.append(style);
}

export function useSway(lives: boolean, moment: number): Sway {
  return { lives, moment };
}

const waits = (name: string, { lives }: Sway, index: number) =>
  ({ animation: `${name} ${ms}ms ease-in-out ${-ms / 2 - index * lag}ms infinite alternate`, animationPlayState: lives ? "running" : "paused" }) as object;

/** A leaf on its stem, each a little behind the one before it. */
export function Leaf({ sway, index, stem: { pivot: [x, y], turn }, children }: { sway: Sway; index: number; stem: Stem; children: ReactNode }) {
  // Said as text: React Native Web makes pixels of a bare number.
  const on = { transformOrigin: [x, y, 0] as [number, number, number], "--kit-mark-turn": String(turn || 1) };
  return (
    <View style={[StyleSheet.absoluteFill, on, waits("kit-mark-sway", sway, index)]}>
      {/* A new key plays it again. */}
      <View key={sway.moment} style={[StyleSheet.absoluteFill, on, sway.moment > 0 && ({ animation: `kit-mark-answer ${answer.ms}ms ease-in-out ${index * answer.lag}ms both` } as object)]}>{children}</View>
    </View>
  );
}

/** The whole mark on the point it hangs from; a mark that hangs from nothing only answers with its leaves. */
export function Rock({ sway, pivot, children }: { sway: Sway; pivot?: readonly [number, number]; children: ReactNode }) {
  if (!pivot) return children;
  const on = { transformOrigin: [...pivot, 0] as [number, number, number] };
  return (
    <View style={[StyleSheet.absoluteFill, on, waits("kit-mark-rock", sway, 0)]}>
      <View key={sway.moment} style={[StyleSheet.absoluteFill, on, sway.moment > 0 && ({ animation: `kit-mark-bump ${answer.ms}ms ease-in-out both` } as object)]}>{children}</View>
    </View>
  );
}
