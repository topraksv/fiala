/** What puts a layer laid out on a mark's new place back onto its old one (`shared-layer.tsx`). Kept free of React Native so its sums are tested. */

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Its centre moves by `x` and `y`, then it is scaled about that centre: one scale, the widths', so a mark is never squashed on its way. */
export function carried(from: Box, to: Box): { x: number; y: number; scale: number } {
  return {
    x: from.x + from.width / 2 - (to.x + to.width / 2),
    y: from.y + from.height / 2 - (to.y + to.height / 2),
    scale: from.width / to.width,
  };
}
