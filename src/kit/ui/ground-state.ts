/**
 * What the app asks of its living ground: the person's switch for it and a wave from a pressed main button.
 * `ground.tsx` (WebGL) and `ground.native.tsx` (Skia) draw the one answer, `useGroundLook`.
 */

import { useSyncExternalStore } from "react";

import { APP } from "../../parts/identity";
import { ground, PALETTES, useTheme, type PaletteFamily } from "../../ui/theme";
import { kvSwitch } from "../services/kv";
import type { Fold, Folds, GroundLook } from "./ground-gl.js";
import { useReducedMotion } from "./motion";

const GROUND_KEY = `${APP}.ground`;

/** "Canlı zemin" in settings, on this device. Off, the folds stay as one still picture; only their motion goes. */
export const groundSwitch = kvSwitch(GROUND_KEY);

type Wave = (x: number, y: number, r: number) => void;
let wave: Wave | null = null;

/** A wave from a pressed main button: where it was pressed and half its short side, in the window's points. */
export function pressGround(x: number, y: number, r: number): void {
  wave?.(x, y, r);
}

/** The ground on screen takes the waves; returns its release. One slot: there is one ground. */
export function onGroundPress(listener: Wave): () => void {
  wave = listener;
  return () => {
    if (wave === listener) wave = null;
  };
}

const channel = (hex: string, at: number) => Number.parseInt(hex.slice(at, at + 2), 16);
const fold = (hex: string): Fold => [channel(hex, 1), channel(hex, 3), channel(hex, 5)];
// Spelled out, not mapped: a mapped tuple is an array to TypeScript, and a fold the shader misses throws on a phone.
const folds = ([a, b, c, d]: PaletteFamily["ground"]["light"]): Folds => [fold(a), fold(b), fold(c), fold(d)];

/**
 * What the ground draws now, the same on every platform. Its calm is the scheme's own (`ground.calm`): `live`
 * while the folds move, `still` when the person switched them off or the device reduces motion.
 */
export function useGroundLook(): GroundLook {
  const { scheme, paletteId } = useTheme();
  const reducedMotion = useReducedMotion();
  const switchedOn = useSyncExternalStore(groundSwitch.subscribe, groundSwitch.get, groundSwitch.get);
  const on = switchedOn && !reducedMotion;
  const { light, dark } = PALETTES[paletteId].ground;
  const calm = ground.calm[scheme];
  return {
    dark: scheme === "dark",
    day: folds(light),
    night: folds(dark),
    calm: on ? calm.live : calm.still,
    warm: 0,
    on,
  };
}
