/**
 * How a knob or thumb travels between places on a track: where they stand, how far it passes the one it goes to, how
 * much its speed stretches it, and where a let-go one lands. Places are counted in slots from the first. Kept free of React
 * Native so its sums are tested.
 */

import { motion, stretch } from "../../ui/theme";

const ENTRANCE = motion.spring.entrance;
const SECOND = 1000;

type Spring = Record<keyof typeof ENTRANCE, number>;

const clamp = (value: number, last: number) => Math.min(last, Math.max(0, value));

/** Slots along `track` points, each as wide as its name and an even share of what the names leave: the same air at both sides of every one. */
export function slotsFor(names: readonly number[], track: number): { widths: number[]; centres: number[] } {
  const air = (track - names.reduce((sum, name) => sum + name, 0)) / names.length;
  let edge = 0;
  const widths = names.map((name) => name + air);
  return { widths, centres: widths.map((width) => (edge += width) - width / 2) };
}

/** The place whose centre is `x` points along the track, between two of them and past either end too. */
export function placeAt(x: number, centres: readonly number[]): number {
  const next = clamp(centres.filter((centre) => centre < x).length, centres.length - 1) || 1;
  const from = centres[next - 1] ?? 0;
  return next - 1 + (x - from) / ((centres[next] ?? 1) - from);
}

/** How many points past its place a travel of `points` carries the knob, signed as the travel is: none at an end, which has a wall behind it. */
export function overshoot(points: number, end: boolean): number {
  return end ? 0 : Math.sign(points) * Math.min(stretch.overshoot.max, Math.abs(points) * stretch.overshoot.share);
}

/** How much longer a knob is at the fastest moment of a travel across `slots`. */
export function peak(slots: number): number {
  return Math.min(stretch.peak.max, stretch.peak.base + slots * stretch.peak.step);
}

/** The slot a knob let go at `at` lands in: the nearest to where `stretch.project` milliseconds of `speed`, in slots a millisecond, would carry it. */
export function dropIndex(at: number, speed: number, count: number): number {
  return clamp(Math.round(at + speed * stretch.project), count - 1);
}

/** Where the knob is drawn for a finger at `at`: past either end it follows at `stretch.rubber`. */
export function rubber(at: number, last: number): number {
  const inside = clamp(at, last);
  return inside + (at - inside) * stretch.rubber;
}

/** A spring's fading and its swing, in radians a second: what its closed form is written in. */
function rates({ damping, stiffness, mass }: Spring) {
  const fade = damping / (2 * mass);
  return { fade, swing: Math.sqrt(stiffness / mass - fade ** 2) };
}

/** The entrance spring passes its place by 5% of the way. Where that is more than `overshoot` allows, it is damped down to it. */
function damped(points: number, end: boolean): Spring {
  if (end || points === 0) return ENTRANCE;
  const log = Math.log(points / overshoot(points, end));
  return { ...ENTRANCE, damping: Math.max(ENTRANCE.damping, (2 * Math.sqrt(ENTRANCE.stiffness * ENTRANCE.mass) * log) / Math.hypot(Math.PI, log)) };
}

/**
 * The two springs of a travel of `way` slots, each `slot` points wide: `move` brings the knob to its place, and
 * `pull`, which rests at 0, is how stretched it is on the way. A spring's speed obeys the spring's own equation, so
 * `pull`, set off by the right push, follows the speed of `move` with neither read back while they run. A tap
 * stretches to `peak`; a knob let go at `thrown` slots a millisecond keeps the drag's own stretch.
 */
export function travel(way: number, { slot, end, thrown }: { slot: number; end: boolean; thrown?: number }) {
  const slots = Math.abs(way);
  const spring = damped(slots * slot, end);
  const { fade, swing } = rates(spring);
  const force = spring.stiffness / spring.mass;
  // From rest the speed is at its most `atan(swing / fade) / swing` seconds in.
  const top = Math.sqrt(force) * Math.exp((-fade / swing) * Math.atan2(swing, fade));
  const push =
    thrown === undefined
      ? (peak(slots) * force) / top
      : ((stretch.velocity * slot) / SECOND) * (force * slots - 2 * fade * thrown * SECOND * Math.sign(way));
  return {
    move: { ...spring, velocity: (thrown ?? 0) * SECOND, overshootClamping: end },
    pull: { ...spring, velocity: push },
  };
}

/** Once arrived, the entrance spring's speed swings back by this share of the most it was. */
const SWING_BACK = (({ fade, swing }) => Math.exp((-Math.PI * fade) / swing))(rates(ENTRANCE));

/** `pull` as the knob's scale: longer, and flatter by half as much. The dip of the swing back is small, so the whole of it draws `stretch.land`: at its own size the landing could not be seen. */
export const pullScale = {
  pull: [-peak(1) * SWING_BACK, 0, stretch.peak.max],
  across: [stretch.land[0], 1, 1 + stretch.peak.max],
  tall: [stretch.land[1], 1, 1 - stretch.peak.max / 2],
};

const SWAY_STEPS = 40;
const LEAN = rates(motion.spring.lean);

/** The loosest spring, which sways past its place and back, over its whole rest: how an icon turns in. It is sampled because a native value takes no easing. */
export const sway = Array.from({ length: SWAY_STEPS + 1 }, (_, step) => {
  const at = step / SWAY_STEPS;
  const time = (at * motion.springWindow.lean) / SECOND;
  const left = Math.exp(-LEAN.fade * time) * (Math.cos(LEAN.swing * time) + (LEAN.fade / LEAN.swing) * Math.sin(LEAN.swing * time));
  return { at, place: at === 1 ? 1 : 1 - left };
});
