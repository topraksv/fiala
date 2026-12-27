/**
 * What the app asks of its living ground: the person's switch for it, what the screen in front needs behind
 * its text, and a wave from a pressed main button. `ground.tsx` (WebGL) and `ground.native.tsx` (Skia) draw
 * the one answer, `useGroundLook`.
 */

import { useCallback, useSyncExternalStore } from "react";
import { useFocusEffect } from "expo-router";

import { APP } from "../../parts/identity";
import { ground, PALETTES, useTheme, type PaletteFamily } from "../../ui/theme";
import { kvSwitch } from "../services/kv";
import type { Fold, Folds, GroundLook } from "./ground-gl.js";
import { useReducedMotion } from "./motion";

const GROUND_KEY = `${APP}.ground`;

/** "Canlı zemin" in settings, on this device. Off, the folds stay as one still picture; only their motion goes. */
export const groundSwitch = kvSwitch(GROUND_KEY);

interface Ask {
  calm: boolean;
  warm: boolean;
}

const NOTHING: Ask = { calm: false, warm: false };
// A set, not one slot: the screen being left lets go and the one arriving asks in either order.
const asks = new Set<Ask>();
let asked = NOTHING;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function hold(ask: Ask): () => void {
  const change = () => {
    asked = { calm: [...asks].some((each) => each.calm), warm: [...asks].some((each) => each.warm) };
    listeners.forEach((listener) => listener());
  };
  asks.add(ask);
  change();
  return () => {
    asks.delete(ask);
    change();
  };
}

/**
 * What a screen needs of the ground while it is the one in front: `calm` dims the folds all the way behind
 * dense text, `warm` turns them warm. Held by focus, not by mount: a covered screen stays mounted.
 */
export function useGroundAsk({ calm = false, warm = false }: Partial<Ask>): void {
  useFocusEffect(useCallback(() => hold({ calm, warm }), [calm, warm]));
}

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
  const ask = useSyncExternalStore(subscribe, () => asked, () => NOTHING);
  const on = switchedOn && !reducedMotion;
  const { light, dark } = PALETTES[paletteId].ground;
  const calm = ground.calm[scheme];
  return {
    dark: scheme === "dark",
    day: folds(light),
    night: folds(dark),
    calm: Math.max(on ? calm.live : calm.still, ask.calm ? 1 : 0),
    warm: ask.warm ? 1 : 0,
    on,
  };
}
