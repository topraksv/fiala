/**
 * The mark a finished action leaves (`successMark`): a ring closes, the tick is drawn through it, the mark swells
 * once and specks fly off it. It says nothing aloud and plays no haptic: whoever finished the action does.
 *
 * On the web these are CSS animations, on the browser's own clock. The strokes are the recorded exception to
 * "transform and opacity only" (FAMILY #70): a line being drawn is neither. Its twin on phones is
 * `success-mark.native.tsx`, with the same props.
 */

import { type CSSProperties, useEffect, useEffectEvent, useState } from "react";

import { isReducedMotion } from "./motion";
import { checkMark, circle, motion, successMark, useTheme } from "../../ui/theme";

export interface SuccessMarkProps {
  size: number;
  /** Once everything has come to rest. */
  onDone?: () => void;
  /** The strokes' colour, for a mark on a fill of its own accent. */
  ink?: string;
}

const { box, r, ring, ringMs, ringStroke, tick, tickMs, path, stroke, pulse, particles, dot, shrink, from, to, particleMs } = successMark;
const CENTRE = circle(box);
const DRAWN = ringMs + tickMs;
/** The swell up is as quick as an answer; it settles as a changed row does. */
const SWELL = motion.feedback + motion.settle;

// The stroke shows with its first length: a round cap draws a dot where a stroke of none begins.
const KEYFRAMES = `
@keyframes kit-success-draw { from { stroke-dashoffset: var(--kit-success-length); opacity: 0; } 1% { opacity: 1; } to { stroke-dashoffset: 0; opacity: 1; } }
@keyframes kit-success-swell { ${(motion.feedback / SWELL) * 100}% { transform: scale(${pulse}); } }
@keyframes kit-success-fly { from { transform: translate(var(--kit-success-from)); opacity: 1; } to { transform: translate(var(--kit-success-to)) scale(${shrink}); opacity: 0; } }
@keyframes kit-success-show { from { opacity: 0; } }
`;

// Written with this module, before any mark names them, as `mark-intro.tsx` does.
if (typeof document !== "undefined" && !document.getElementById("kit-success-keyframes")) {
  const style = document.createElement("style");
  style.id = "kit-success-keyframes";
  style.textContent = KEYFRAMES;
  document.head.append(style);
}

const draw = (length: number, lasts: number, after: number) =>
  ({ "--kit-success-length": `${length}px`, strokeDasharray: length, animation: `kit-success-draw ${lasts}ms ${motion.hoverLift.ease} ${after}ms both` }) as CSSProperties;

/** A speck's flight out from the centre, the first straight up. */
function flight(index: number): CSSProperties {
  const angle = (index / particles) * 2 * Math.PI - Math.PI / 2;
  const at = (distance: number) => `${Math.cos(angle) * distance}px, ${Math.sin(angle) * distance}px`;
  return { "--kit-success-from": at(from), "--kit-success-to": at(to), opacity: 0, animation: `kit-success-fly ${particleMs}ms ${motion.webEase} ${DRAWN}ms` } as CSSProperties;
}

export function SuccessMark({ size, onDone, ink: given }: SuccessMarkProps) {
  const { palette } = useTheme();
  const ink = given ?? palette[checkMark.fill];
  // Asked once: a setting changed midway would start the drawing over.
  const [still] = useState(isReducedMotion);
  const done = useEffectEvent(() => onDone?.());
  useEffect(() => {
    const timer = setTimeout(done, still ? tickMs : DRAWN + Math.max(SWELL, particleMs));
    return () => clearTimeout(timer);
  }, [still]);
  return (
    <svg
      aria-hidden
      width={size}
      height={size}
      viewBox={`0 0 ${box} ${box}`}
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ display: "block", overflow: "visible", pointerEvents: "none", animation: still ? `kit-success-show ${tickMs}ms linear` : undefined }}
    >
      {still ? null : Array.from({ length: particles }, (_, index) => (
        <circle key={index} cx={CENTRE} cy={CENTRE} r={circle(dot)} fill={index % 2 ? ink : palette.success} style={flight(index)} />
      ))}
      <g style={still ? undefined : { transformOrigin: `${CENTRE}px ${CENTRE}px`, animation: `kit-success-swell ${SWELL}ms ${motion.webEase} ${DRAWN}ms` }}>
        <circle cx={CENTRE} cy={CENTRE} r={r} stroke={ink} strokeWidth={ringStroke} transform={`rotate(-90 ${CENTRE} ${CENTRE})`} style={still ? undefined : draw(ring, ringMs, 0)} />
        <path d={path} stroke={ink} strokeWidth={stroke} style={still ? undefined : draw(tick, tickMs, ringMs)} />
      </g>
    </svg>
  );
}
