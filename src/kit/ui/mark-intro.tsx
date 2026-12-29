/**
 * The mark's moving parts on the web: CSS animations the browser runs on its
 * own clock, so a cold start renders the mark once and React never redraws it
 * per frame. Reanimated stays out of the web bundle; its twin is
 * `mark-intro.native.tsx`, with the same props.
 */

import { type CSSProperties, type ReactNode, useEffect, useState } from "react";
import Svg, { Defs, LinearGradient, Mask, Path, Rect, Stop } from "react-native-svg";

import { useReducedMotion } from "./motion";
import { CONCEAL, EASE, REVEAL, type Span, type Stroke, type Wordmark } from "./mark-parts";

/** A running intro; `null` draws the mark at rest. */
export type Intro = { pace: number };

const KEYFRAMES = `
@keyframes kit-mark-draw { from { stroke-dashoffset: var(--kit-mark-length); } to { stroke-dashoffset: 0; } }
@keyframes kit-mark-unfold { from { transform: rotate(var(--kit-mark-turn)) scale(0); } }
@keyframes kit-mark-pen { from { transform: translateX(var(--kit-mark-from)); } }
`;

// Written into the page with this module, before any part names them: a part
// whose keyframes arrived a frame late would show whole for that frame.
if (typeof document !== "undefined" && !document.getElementById("kit-mark-keyframes")) {
  const style = document.createElement("style");
  style.id = "kit-mark-keyframes";
  style.textContent = KEYFRAMES;
  document.head.append(style);
}

function animation(name: string, intro: Intro, span: Span): string {
  return `${name} ${span.for * intro.pace}ms cubic-bezier(${EASE.join(", ")}) ${span.at * intro.pace}ms both`;
}

/**
 * The intro's clock: `duration` is the whole intro, the kit's timeline
 * (`natural` milliseconds long) stretched evenly to fit. Omitted, under
 * reduced motion, or once it ends, the mark is at rest. It starts when `ready`
 * says the drawing is on screen; `onDrawn` is called a frame after the last
 * one, so the mark at rest is on screen before what waits on it.
 */
export function useIntro({ duration, natural, ready, onDrawn }: { duration?: number; natural: number; ready: boolean; onDrawn?: () => void }): Intro | null {
  const reducedMotion = useReducedMotion();
  const [done, setDone] = useState(false);
  const running = !reducedMotion && duration !== undefined && !done;
  useEffect(() => {
    if (!running || !ready) return;
    let frame = 0;
    const timer = setTimeout(() => {
      setDone(true);
      if (onDrawn) frame = requestAnimationFrame(onDrawn);
    }, duration);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [running, ready, duration, onDrawn]);
  return running ? { pace: duration / natural } : null;
}

/** A stroke that traces itself inside a mask, from nothing to whole over `span`. */
export function DrawStroke({ intro, stroke, span, cap = "round" }: { intro: Intro; stroke: Stroke; span: Span; cap?: "butt" | "round" }) {
  const style = { "--kit-mark-length": `${stroke.length}px`, animation: animation("kit-mark-draw", intro, span) } as CSSProperties;
  return (
    <path
      d={stroke.d}
      fill="none"
      stroke={REVEAL}
      strokeWidth={stroke.width}
      strokeLinecap={cap}
      strokeLinejoin="round"
      strokeDasharray={`${stroke.length} ${stroke.length}`}
      strokeDashoffset={stroke.length}
      style={style}
    />
  );
}

/** What opens from `pivot` over `span`: turned `turn` degrees and at no size, then upright and whole. */
export function Unfold({ intro, pivot: [x, y], turn, span, children }: { intro: Intro; pivot: readonly [number, number]; turn: number; span: Span; children: ReactNode }) {
  // The pivot is the middle group's origin, so the browser's transform origin never enters.
  const style = { "--kit-mark-turn": `${turn}deg`, animation: animation("kit-mark-unfold", intro, span) } as CSSProperties;
  return (
    <g transform={`translate(${x} ${y})`}>
      <g style={style}>
        <g transform={`translate(${-x} ${-y})`}>{children}</g>
      </g>
    </g>
  );
}

/** Moves what it holds `shift` units right over `span`, ending where it was drawn. */
function Pen({ intro, span, shift, children }: { intro: Intro; span: Span; shift: number; children: ReactNode }) {
  const style = { "--kit-mark-from": `${-shift}px`, animation: animation("kit-mark-pen", intro, span) } as CSSProperties;
  return <g style={style}>{children}</g>;
}

/**
 * The name, `cap` high on screen, writing itself left to right under a mask
 * whose soft edge, `edge` of a cap wide, travels with the pen; at rest there
 * is no mask. `id` is unique on the page.
 */
export function WrittenName({ id, intro, span, art, cap, edge, ink }: { id: string; intro: Intro | null; span: Span; art: Wordmark; cap: number; edge: number; ink: string }) {
  const [x, y, width, height] = art.box;
  const scale = cap / art.cap;
  const soft = art.cap * edge;
  const travel = width + soft;
  const shown = { width: width * scale, height: height * scale };
  return (
    // A browser cuts an svg at whole pixels, and the name's rounds end between two.
    <Svg width={shown.width} height={shown.height} viewBox={`${x} ${y} ${width} ${height}`} style={{ overflow: "visible" }}>
      {intro && (
        <Defs>
          <LinearGradient id={`${id}p`} gradientUnits="userSpaceOnUse" x1={x + width} y1={0} x2={x + travel} y2={0}>
            <Stop offset={0} stopColor={REVEAL} />
            <Stop offset={1} stopColor={CONCEAL} />
          </LinearGradient>
          <Mask id={`${id}w`}>
            <Pen intro={intro} span={span} shift={travel}>
              <Rect x={x - travel} y={y} width={travel + travel} height={height} fill={`url(#${id}p)`} />
            </Pen>
          </Mask>
        </Defs>
      )}
      <Path d={art.d} fill={ink} mask={intro ? `url(#${id}w)` : undefined} />
    </Svg>
  );
}
