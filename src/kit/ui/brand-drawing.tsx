/**
 * An app's mark, from its drawing (`src/ui/brand-art.ts`, made by the kit) as pieces that are each drawn once. On a
 * cold start they are uncovered one after another the way a pen would draw them, its leaves open from their stems,
 * and the name writes itself underneath. Beside words its leaves sway while the page is seen, and it answers a touch.
 * It follows the scheme, and wears one palette's colours on every palette (`markGlass.palette`, the owner's choice):
 * the art holds the others' for the day a person may choose.
 *
 * A cold start's mark is glass: light falls through each part from above, and its rim catches it. Beside words, and
 * where transparency is reduced, it is flat. Reduced motion draws it at rest. Every motion is a transform of a layer
 * (`mark-intro`, `mark-sway`): a phone draws an `Svg` anew when a path in it moves, and the basket's weave took 40 ms
 * a frame that way.
 */

import { memo, useId, useState, useSyncExternalStore } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useIsFocused } from "expo-router";
import Svg, { ClipPath, Defs, G, LinearGradient, Path, Stop } from "react-native-svg";

import type { BrandMarkProps } from "./brand-mark";
import { useReduceTransparency } from "./glass-state";
import { groundSwitch } from "./ground-state";
import { selectionTap } from "./haptics";
import { markAnswers } from "./mark-answer";
import { Open, Uncover, useIntro, WrittenName } from "./mark-intro";
import type { Span, Stem, Veil, Wordmark } from "./mark-parts";
import { Leaf, Rock, useSway } from "./mark-sway";
import { useReducedMotion } from "./motion";
import { markGlass, markName, useTheme, type PaletteId } from "../../ui/theme";

/** A tone's name and a path drawn in it; `1` keeps it inside the drawing's `body`. */
type Part = readonly [string, string, 1?];
type Box = readonly [number, number, number, number];
/** The glass's three stops, top to bottom; the middle one is the flat colour. */
type Tones = Readonly<Record<string, readonly [string, string, string]>>;
/** Drawn once in its own `box` of the drawing: uncovered by its `veil`, or opened from its stem. */
type Piece = { box: Box; parts: readonly Part[]; shine?: readonly number[]; veil?: Veil; open?: Span & Stem };

export interface MarkArt {
  tones: Readonly<Record<PaletteId, Readonly<Record<"light" | "dark", Tones>>>>;
  large: {
    box: Box;
    /** Back to front. */
    groups: readonly Piece[];
    body?: string;
    /** The light along a ribbon, end to end, on glass alone: a piece names in `shine` the ones that cross it. */
    lights?: readonly string[];
    /** The timeline's own length, which an intro stretches evenly to its `duration`. */
    natural: number;
  };
  /** `leaves` stand between `parts` and `over`; `rock` is the point the whole hangs from. */
  small: { box: Box; parts: readonly Part[]; leaves: readonly (Stem & { box: Box; parts: readonly Part[] })[]; over?: readonly Part[]; rock?: readonly [number, number]; body?: string };
  word: Wordmark;
}

type Drawn = { id: string; box: Box; parts: readonly Part[]; shine?: readonly number[]; lights?: readonly string[]; tones: Tones; glass: boolean; body?: string; scale: number };

/** One piece as a picture. Its props are the art's own, so nothing that moves or ends draws it again. */
const Picture = memo(function Picture({ id, box, parts, shine, lights, tones, glass, body, scale }: Drawn) {
  const { rim } = markGlass;
  const held = body && parts.some(([, , inside]) => inside);
  const paint = ([tone, d, inside]: Part, i: number) => (
    <Path
      key={i}
      d={d}
      clipPath={inside ? `url(#${id}body)` : undefined}
      fill={glass ? `url(#${id}${tone})` : tones[tone]![1]}
      stroke={glass ? `url(#${id}rim)` : undefined}
      strokeWidth={glass ? (rim.thin[tone[0]!] ?? rim.width) : undefined}
    />
  );
  return (
    <Svg width={box[2] * scale} height={box[3] * scale} viewBox={box.join(" ")}>
      <Defs>
        {held ? <ClipPath id={`${id}body`}><Path d={body} /></ClipPath> : null}
        {glass ? [...new Set(parts.map(([tone]) => tone))].map((tone) => (
          <LinearGradient key={tone} id={`${id}${tone}`} x1={0.2} y1={0} x2={0.45} y2={1}>
            {tones[tone]!.map((stop, i) => <Stop key={i} offset={markGlass.stops[i]![0]} stopColor={stop} stopOpacity={markGlass.stops[i]![1]} />)}
          </LinearGradient>
        )) : null}
        {glass ? (
          <LinearGradient id={`${id}rim`} x1={0} y1={0} x2={0.3} y2={1}>
            {rim.stops.map(([offset, opacity]) => <Stop key={offset} offset={offset} stopColor={markGlass.light} stopOpacity={opacity} />)}
          </LinearGradient>
        ) : null}
        {glass && shine ? <ClipPath id={`${id}lit`}><Path d={parts.map(([, d]) => d).join("")} /></ClipPath> : null}
      </Defs>
      {parts.map(paint)}
      {glass && shine ? <G clipPath={`url(#${id}lit)`}>{shine.map((n) => <Path key={n} d={lights![n]!} fill={markGlass.light} fillOpacity={markGlass.shine} />)}</G> : null}
    </Svg>
  );
});

const placed = ([x, y, w, h]: Box, [left, top]: Box, scale: number) => ({ position: "absolute", left: (x - left) * scale, top: (y - top) * scale, width: w * scale, height: h * scale }) as const;
/** A stem in its piece's own box, in points. */
const stemIn = ({ pivot: [px, py], turn }: Stem, [x, y]: Box, scale: number): Stem => ({ pivot: [(px - x) * scale, (py - y) * scale], turn });

/** Drawn into the box `brand-mark.tsx` keeps for it. */
export function BrandDrawing(props: BrandMarkProps & { art: MarkArt; width: number }) {
  // `useId` answers with colons, which a `url(#…)` reference cannot hold.
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const { scheme } = useTheme();
  const tones = props.art.tones[markGlass.palette][scheme];
  return props.height < markGlass.from ? <Beside {...props} id={id} tones={tones} /> : <Whole {...props} id={id} tones={tones} />;
}

type Shown = BrandMarkProps & { art: MarkArt; width: number; id: string; tones: Tones };

function Whole({ art: { large, word }, width, height, duration, named = false, onDrawn, id, tones }: Shown) {
  const { palette } = useTheme();
  const glass = !useReduceTransparency();
  const { box, groups, body, lights, natural } = large;
  const intro = useIntro({ duration, natural, ready: true, onDrawn });
  const scale = height / box[3];
  return (
    <>
      {groups.map(({ box: own, parts, shine, veil, open }, i) => {
        const picture = <Picture id={`${id}${i}`} box={own} parts={parts} shine={shine} lights={lights} tones={tones} glass={glass} body={body} scale={scale} />;
        return (
          <View key={i} style={placed(own, box, scale)}>
            {veil ? <Uncover intro={intro} veil={veil} width={own[2] * scale} height={own[3] * scale}>{picture}</Uncover> : <Open intro={intro} stem={stemIn(open!, own, scale)} span={open!}>{picture}</Open>}
          </View>
        );
      })}
      {/* Hung below the mark's box, so the mark keeps the place the native splash gave it. */}
      {named ? (
        <View style={{ position: "absolute", top: height + markName.gap, left: (width - (word.box[2] * markName.cap) / word.cap) / 2 }}>
          <WrittenName id={id} intro={intro} span={{ at: natural * markName.from, for: natural * (1 - markName.from) }} art={word} cap={markName.cap} edge={markName.edge} ink={palette.textStrong} />
        </View>
      ) : null}
    </>
  );
}

/** Beside a greeting or a page's words. A touch is an answer and no control: it leads nowhere and is said to nobody. */
function Beside({ art: { small }, height, id, tones }: Shown) {
  const reducedMotion = useReducedMotion();
  const living = useSyncExternalStore(groundSwitch.subscribe, groundSwitch.get, groundSwitch.get);
  const focused = useIsFocused();
  const asked = useSyncExternalStore(markAnswers.subscribe, markAnswers.get, markAnswers.get);
  const [first] = useState(asked);
  const moves = living && !reducedMotion;
  const sway = useSway(moves && focused, moves ? asked - first : 0);
  const { box, parts, leaves, over, rock, body } = small;
  const scale = height / box[3];
  const same = { tones, glass: false, scale };
  return (
    <Pressable
      accessible={false}
      tabIndex={-1}
      onPress={() => {
        selectionTap();
        markAnswers.ask();
      }}
      style={StyleSheet.absoluteFill}
    >
      <Rock sway={sway} pivot={rock && [(rock[0] - box[0]) * scale, (rock[1] - box[1]) * scale]}>
        <Picture id={`${id}m`} box={box} parts={parts} body={body} {...same} />
        {leaves.map((leaf, i) => (
          <View key={i} style={placed(leaf.box, box, scale)}>
            <Leaf sway={sway} index={i} stem={stemIn(leaf, leaf.box, scale)}><Picture id={`${id}l${i}`} box={leaf.box} parts={leaf.parts} {...same} /></Leaf>
          </View>
        ))}
        {over ? <View style={StyleSheet.absoluteFill}><Picture id={`${id}o`} box={box} parts={over} {...same} /></View> : null}
      </Rock>
    </Pressable>
  );
}
