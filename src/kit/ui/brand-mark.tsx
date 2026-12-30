/**
 * An app's mark: its box from the first frame, and in it the drawing (`brand-drawing.tsx`) once its chunk is here,
 * with the art the kit made for the app (`src/ui/brand-art.ts`). Both wait outside the entry, which every visit
 * downloads. Decoration: hidden from assistive technology on this wrapper, since an SVG drops the props that would.
 */

import { View } from "react-native";

import type { MarkArt } from "./brand-drawing";
import { lazyArt, MARK_HIDDEN } from "./mark-parts";
import { markGlass } from "../../ui/theme";

export interface BrandMarkProps {
  height: number;
  /** The whole intro. Omitted, the mark is drawn at rest: it draws itself on a cold start and nowhere else. */
  duration?: number;
  /** Writes the name under the mark. */
  named?: boolean;
  /** Called a frame after the intro's last, by the clock that draws it. */
  onDrawn?: () => void;
}

/** `aspect` is each drawing's width over its height, known before the chunk that holds them arrives. */
export function brandOf({ launch, aspect, load }: { launch: number; aspect: { large: number; small: number }; load: () => Promise<{ default: MarkArt }> }) {
  const { preload, useArt } = lazyArt(async () => {
    const [{ BrandDrawing }, { default: art }] = await Promise.all([import("./brand-drawing"), load()]);
    return { BrandDrawing, art };
  });
  function BrandMark(props: BrandMarkProps) {
    const { height } = props;
    const drawn = useArt();
    const width = Math.round(height * aspect[height >= markGlass.from ? "large" : "small"]);
    return (
      <View {...MARK_HIDDEN} pointerEvents={props.duration === undefined ? "box-none" : "none"} style={{ width, height }}>
        {drawn ? <drawn.BrandDrawing {...props} art={drawn.art} width={width} /> : null}
      </View>
    );
  }
  return { BrandMark, LAUNCH_HEIGHT: launch, preloadBrandMark: preload };
}
