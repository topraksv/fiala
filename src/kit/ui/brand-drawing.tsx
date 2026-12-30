/**
 * An app's mark, played from its drawing (`src/ui/brand-art.ts`, made by the kit): pens trace its strokes under
 * masks, its leaves open from their stems, and the name writes itself underneath. Once the intro ends the masks are
 * dropped, so the mark at rest is the drawing itself. It follows the scheme, and wears one palette's colours on every
 * palette (`markGlass.palette`, the owner's choice): the art holds the others' for the day a person may choose.
 *
 * A cold start's mark is glass: light falls through each part from above, and its rim catches it. Beside words, and
 * where transparency is reduced, it is flat. Reduced motion draws it at rest. The moving parts are `mark-intro`'s,
 * off the JavaScript thread on a phone.
 */

import { useId, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { ClipPath, Defs, G, LinearGradient, Mask, Path, Stop } from "react-native-svg";

import { useReduceTransparency } from "./glass-state";
import type { BrandMarkProps } from "./brand-mark";
import { DrawStroke, type Intro, Unfold, useIntro, WrittenName } from "./mark-intro";
import type { Span, Stroke, Wordmark } from "./mark-parts";
import { markGlass, markName, useTheme, type PaletteId } from "../../ui/theme";

/** A tone's name and a path drawn in it; `1` keeps it inside the drawing's `body`. */
type Part = readonly [string, string, 1?];
/** Traced by its `pen`, or opened. */
type Group = { pen?: string; open?: Span & { pivot: readonly [number, number]; turn: number }; parts: readonly Part[] };
type Box = readonly [number, number, number, number];
/** The glass's three stops, top to bottom; the middle one is the flat colour. */
type Tones = Readonly<Record<string, readonly [string, string, string]>>;

export interface MarkArt {
  tones: Readonly<Record<PaletteId, Readonly<Record<"light" | "dark", Tones>>>>;
  large: {
    box: Box;
    /** Back to front. */
    groups: readonly Group[];
    pens: Readonly<Record<string, readonly (Stroke & Span)[]>>;
    body?: string;
    /** The light along a pen's strokes, on glass alone. */
    shine?: Readonly<Record<string, readonly string[]>>;
    /** The timeline's own length, which an intro stretches evenly to its `duration`. */
    natural: number;
  };
  small: { box: Box; parts: readonly Part[]; body?: string };
  word: Wordmark;
}

const held = (id: string, inside?: 1) => (inside ? `url(#${id}body)` : undefined);
const flat = (id: string, tones: Tones, parts: readonly Part[]) => parts.map(([tone, d, inside], i) => <Path key={i} d={d} fill={tones[tone]![1]} clipPath={held(id, inside)} />);
const body = (id: string, d?: string) => (d ? <ClipPath id={`${id}body`}><Path d={d} /></ClipPath> : null);

/** Drawn into the box `brand-mark.tsx` keeps for it. */
export function BrandDrawing({ art, width, height, duration, named = false, onDrawn }: BrandMarkProps & { art: MarkArt; width: number }) {
  const { palette, scheme } = useTheme();
  const solid = useReduceTransparency();
  const intro = useIntro({ duration, natural: art.large.natural, ready: true, onDrawn });
  // `useId` answers with colons, which a `url(#…)` reference cannot hold.
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const tones = art.tones[markGlass.palette][scheme];
  if (height < markGlass.from) {
    return (
      <Svg width={width} height={height} viewBox={art.small.box.join(" ")}>
        <Defs>{body(id, art.small.body)}</Defs>
        {flat(id, tones, art.small.parts)}
      </Svg>
    );
  }
  const { groups, natural } = art.large;
  // A phone draws an `Svg` anew, masks and all, whenever one path in it moves. So a mark that draws itself is laid in
  // sheets, one for each pen and one for the leaves that open together, and only the sheet being drawn is drawn again.
  const sheets = duration === undefined ? [groups] : groups.reduce<Group[][]>((all, group) => {
    const last = all.at(-1);
    if (last?.[0]!.open && group.open) last.push(group);
    else all.push([group]);
    return all;
  }, []);
  return (
    <>
      {sheets.map((sheet, i) => (
        <View key={i} style={StyleSheet.absoluteFill}>
          <Sheet id={`${id}${i}`} art={art.large} groups={sheet} tones={tones} solid={solid} intro={intro} width={width} height={height} />
        </View>
      ))}
      {/* Hung below the mark's box, so the mark keeps the place the native splash gave it. */}
      {named ? (
        <View style={{ position: "absolute", top: height + markName.gap, left: (width - (art.word.box[2] * markName.cap) / art.word.cap) / 2 }}>
          <WrittenName id={id} intro={intro} span={{ at: natural * markName.from, for: natural * (1 - markName.from) }} art={art.word} cap={markName.cap} edge={markName.edge} ink={palette.textStrong} />
        </View>
      ) : null}
    </>
  );
}

function Sheet({ id, art, groups, tones, solid, intro, width, height }: { id: string; art: MarkArt["large"]; groups: readonly Group[]; tones: Tones; solid: boolean; intro: Intro | null; width: number; height: number }) {
  const [x, y, w, h] = art.box;
  const { rim, room } = markGlass;
  const used = new Set(groups.flatMap(({ parts }) => parts.map(([tone]) => tone)));
  const pens = new Set(groups.flatMap(({ pen }) => (pen && art.pens[pen] ? [pen] : [])));
  /** The light lies on the last of a pen's groups. */
  const lit = (group: Group) => (!solid && group.pen && art.shine?.[group.pen] && art.groups.findLast(({ pen }) => pen === group.pen) === group ? art.shine[group.pen]! : null);
  const paint = (parts: readonly Part[]) =>
    solid ? flat(id, tones, parts) : parts.map(([tone, d, inside], i) => <Path key={i} d={d} clipPath={held(id, inside)} fill={`url(#${id}${tone})`} stroke={`url(#${id}rim)`} strokeWidth={rim.thin[tone[0]!] ?? rim.width} />);
  const wrap = (key: number, { pen, open }: Group, parts: ReactNode) => {
    if (intro && open) return <Unfold key={key} intro={intro} pivot={open.pivot} turn={open.turn} span={open}>{parts}</Unfold>;
    return <G key={key} mask={intro && pen && pens.has(pen) ? `url(#${id}${pen})` : undefined}>{parts}</G>;
  };
  return (
    <Svg width={width} height={height} viewBox={art.box.join(" ")}>
      <Defs>
        {groups.some(({ parts }) => parts.some(([, , inside]) => inside)) ? body(id, art.body) : null}
        {solid ? null : [...used].map((tone) => (
          <LinearGradient key={tone} id={`${id}${tone}`} x1={0.2} y1={0} x2={0.45} y2={1}>
            {tones[tone]!.map((stop, i) => <Stop key={i} offset={markGlass.stops[i]![0]} stopColor={stop} stopOpacity={markGlass.stops[i]![1]} />)}
          </LinearGradient>
        ))}
        {solid ? null : (
          <LinearGradient id={`${id}rim`} x1={0} y1={0} x2={0.3} y2={1}>
            {rim.stops.map(([offset, opacity]) => <Stop key={offset} offset={offset} stopColor={markGlass.light} stopOpacity={opacity} />)}
          </LinearGradient>
        )}
        {groups.map((group) => lit(group) && (
          <ClipPath key={group.pen} id={`${id}c${group.pen}`}><Path d={art.groups.flatMap(({ pen, parts }) => (pen === group.pen ? parts.map(([, d]) => d) : [])).join("")} /></ClipPath>
        ))}
        {intro ? [...pens].map((pen) => (
          <Mask key={pen} id={`${id}${pen}`} maskUnits="userSpaceOnUse" x={x - room} y={y - room} width={w + 2 * room} height={h + 2 * room}>
            {art.pens[pen]!.map((stroke, i) => <DrawStroke key={i} intro={intro} stroke={stroke} span={stroke} cap="butt" />)}
          </Mask>
        )) : null}
      </Defs>
      {groups.map((group, i) => wrap(i, group, (
        <>
          {paint(group.parts)}
          {lit(group) ? <G clipPath={`url(#${id}c${group.pen})`}>{lit(group)!.map((d, k) => <Path key={k} d={d} fill={markGlass.light} fillOpacity={markGlass.shine} />)}</G> : null}
        </>
      )))}
    </Svg>
  );
}
