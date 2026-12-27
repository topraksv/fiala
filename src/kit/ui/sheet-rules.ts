/** Where a dragged sheet comes to rest: pure, so a test holds it and `dialog.tsx` only moves the sheet there. */

import { sheetDrag } from "../../ui/theme";

/** So a stop the sheet stands on, a fraction of a point off, is not the next one. */
const ON_IT = 1;

/**
 * The stop a sheet let go at `y` goes to; `stops` run from open to closed, `vy` in points a millisecond, down
 * being positive. A flick goes one stop on in its direction, and anything slower to the nearest.
 */
export function pickDetent(y: number, vy: number, stops: readonly number[]): number {
  const [open = 0] = stops;
  if (vy > sheetDrag.flick) return stops.find((stop) => stop > y + ON_IT) ?? stops.at(-1) ?? open;
  if (vy < -sheetDrag.flick) return stops.findLast((stop) => stop < y - ON_IT) ?? open;
  return stops.reduce((near, stop) => (Math.abs(stop - y) < Math.abs(near - y) ? stop : near), open);
}
