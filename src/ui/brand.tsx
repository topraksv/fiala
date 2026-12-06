/**
 * The brand mark, the living staff: a thread wound round a staff that ends in
 * leaves, drawn as vectors so it is sharp at any size and can draw itself. The
 * staff is traced foot to top, the thread turn by turn under one mask over its
 * back and front parts, then the leaves open from their stems; once the intro
 * ends the masks are dropped, so the resting mark is the kit's exact drawing.
 * The staff and the name take the palette's strongest ink; the thread and the
 * middle leaf take the palette's accent, as Helix's and Gital's marks do, and
 * the side leaves keep the kit's sage. On Adaçayı, the default, that is the
 * kit's own drawing. `named` writes the name under it, left to
 * right, as a cold start shows it. Decoration: hidden from assistive
 * technology on a wrapper, since an SVG drops the props that would hide it.
 * Reduced motion draws it at rest. The art is a lazy chunk, Helix's, so the
 * first screen does not wait for it; the moving parts are the kit's
 * (`mark-intro`), off the JavaScript thread on a phone.
 */

import { useId } from "react";
import { View } from "react-native";
import Svg, { Defs, Mask, Path } from "react-native-svg";

import { DrawStroke, Unfold, useIntro, WrittenName } from "../kit/ui/mark-intro";
import { lazyArt, MARK_HIDDEN } from "../kit/ui/mark-parts";
import { brandMark, PALETTES, useTheme } from "./theme";

/** The drawing's width over its height (`ASPECT` in `brand-art.ts`), known before its chunk arrives. */
const MARK_ASPECT = 0.4223;

/** A cold start's mark: the staff is tall and narrow, so it is sized by height, as Helix's helix is. */
export const LAUNCH_HEIGHT = 150;

const { preload, useArt } = lazyArt(() => import("./brand-art"));
export const preloadBrandMark = preload;

/** The kit's timeline, from the first frame to the last leaf at rest; the name ends with it. */
const { staff, turns, leaves, wordAt } = brandMark;
const MARK_DRAW_MS = leaves.at + leaves.every * (3 - 1) + leaves.for; // the kit's three leaves

/**
 * The name as the kit's wordmark file sets it, turned from beside the mark to
 * under it with the lockup's gap: half the mark's width at the name's size.
 * Its pen's soft edge is the kit's 60 % of a cap.
 */
const WORD_GAP = (1.6 * brandMark.wordCap * MARK_ASPECT) / 2;

/** `duration` is the whole intro, the kit's timeline scaled evenly to fit.
 *  Omitted, the mark is drawn at rest: it draws itself on a cold start and nowhere else. */
export function BrandMark({ height, duration, named = false, onDrawn }: { height: number; duration?: number; named?: boolean; onDrawn?: () => void }) {
  const { palette, paletteId } = useTheme();
  const drawing = useArt();
  const intro = useIntro({ duration, natural: MARK_DRAW_MS, ready: drawing !== undefined, onDrawn });
  // `useId` answers with colons, which a `url(#…)` reference cannot hold.
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const ink = palette.textStrong;
  // The light primary on both schemes, as Gital's G: the dark one is a tint made for text on black.
  const accent = PALETTES[paletteId].light.primary;
  const width = Math.round(height * MARK_ASPECT);
  if (!drawing) return <View {...MARK_HIDDEN} style={{ width, height }} />;
  const { LEAVES, STAFF, STAFF_DRAW, STRAND_BACK, STRAND_FRONT, TURN_DRAW, VIEW_BOX, WORDMARK, WORDMARK_BOX, WORDMARK_CAP } = drawing;
  const staffMask = intro ? `url(#${id}s)` : undefined;
  const strandMask = intro ? `url(#${id}t)` : undefined;
  return (
    <View {...MARK_HIDDEN} style={{ width, height }}>
      <Svg width={width} height={height} viewBox={VIEW_BOX}>
        {intro && (
          <Defs>
            <Mask id={`${id}s`}>
              <DrawStroke intro={intro} stroke={STAFF_DRAW} span={staff} cap="butt" />
            </Mask>
            <Mask id={`${id}t`}>
              {TURN_DRAW.map((stroke, i) => (
                <DrawStroke key={i} intro={intro} stroke={stroke} span={{ at: turns.at + turns.every * i, for: turns.for }} />
              ))}
            </Mask>
          </Defs>
        )}
        <Path d={STRAND_BACK} fill={accent} mask={strandMask} />
        <Path d={STAFF} fill={ink} mask={staffMask} />
        <Path d={STRAND_FRONT} fill={accent} mask={strandMask} />
        {LEAVES.map((leaf, i) => {
          const drawn = <Path key={i} d={leaf.d} fill={leaf.fill === "accent" ? accent : brandMark.sage} fillRule="evenodd" />;
          return intro ? (
            <Unfold key={i} intro={intro} pivot={leaf.pivot} turn={leaf.turn * leaves.turn} span={{ at: leaves.at + leaves.every * i, for: leaves.for }}>
              {drawn}
            </Unfold>
          ) : (
            drawn
          );
        })}
      </Svg>
      {/* Hung below the mark's box, so the mark keeps the place the native splash gave it. */}
      {named && (
        <View style={{ position: "absolute", top: height + WORD_GAP, left: (width - WORDMARK_BOX[2] * (brandMark.wordCap / WORDMARK_CAP)) / 2 }}>
          <WrittenName
            id={id}
            intro={intro}
            span={{ at: wordAt, for: MARK_DRAW_MS - wordAt }}
            art={{ d: WORDMARK, box: WORDMARK_BOX, cap: WORDMARK_CAP }}
            cap={brandMark.wordCap}
            edge={0.6}
            ink={ink}
          />
        </View>
      )}
    </View>
  );
}
