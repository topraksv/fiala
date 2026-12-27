/**
 * The living ground in a browser: the kit's WebGL host on a canvas that fills its parent. The phone's twin is
 * `ground.native.tsx`; Skia and its CanvasKit are imported there alone, so they never reach the web bundle.
 */

import { useEffect, useRef } from "react";

import { mountGround } from "./ground-gl.js";
import { onGroundPress, useGroundLook } from "./ground-state";

const FILL = { position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" } as const;

/** Mounted once, as the first thing the root draws. */
export function Ground() {
  const look = useGroundLook();
  const canvas = useRef<HTMLCanvasElement>(null);
  const host = useRef<ReturnType<typeof mountGround> | null>(null);

  // The host draws, not React: a frame renders nothing here.
  useEffect(() => {
    if (host.current) host.current.set(look);
    else if (canvas.current) host.current = mountGround(canvas.current, look);
  }, [look]);

  useEffect(() => {
    const release = onGroundPress((x, y, r) => host.current?.press(x, y, r));
    return () => {
      release();
      host.current?.destroy();
      host.current = null;
    };
  }, []);

  return <canvas ref={canvas} aria-hidden style={FILL} />;
}
