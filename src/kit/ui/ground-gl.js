/**
 * The living ground on any browser surface: the app's web build (`ground.tsx`), the extension's side panel
 * and an Electron window each mount it on a canvas of their own. It is the prototype's host
 * (`design/shell2/runtime.js`), which is notal's `backdrop.mjs`: drawn small by the graphics chip and
 * stretched, thirty frames a second, and not at all while nobody sees it.
 *
 * Plain JavaScript, as `ground-shader.js` is and for the same reason. Nothing runs at import: the web build
 * is rendered once in Node, where there is no document.
 */
import { GLSL, PACE, UNIFORMS } from "./ground-shader.js";

const VERTEX = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";

/**
 * @typedef {readonly [number, number, number]} Fold A fold's colour, `[r, g, b]` in channels of 0 to 255.
 * @typedef {readonly [Fold, Fold, Fold, Fold]} Folds A palette's four folds, in the order the shader takes them.
 *
 * @typedef {object} GroundLook
 * @property {boolean} dark The scheme. It changes at once: the page itself animates that change.
 * @property {Folds} day The palette's folds in light.
 * @property {Folds} night The palette's folds in dark.
 * @property {number} calm 0 to 1: how far the folds dim, so text reads over them.
 * @property {number} warm 0 to 1: how far the folds turn warm.
 * @property {boolean} on False holds one still picture.
 * @property {number} [fps] Frames a second while the page has better use for the processor; 0 holds the picture too.
 *
 * @typedef {() => readonly number[] | null} RingSource A control's middle and radius `[x, y, r]` in the viewport's pixels, or null while it is not there.
 */

/**
 * Draws the ground on `canvas` until `destroy`. The canvas is sized by its own CSS; its backing store is the host's.
 *
 * `?gt=<seconds>` in the page's address pins the picture's time and `?gc=<0..1>` its calm: a contrast reading
 * or a screenshot comparison needs the same frame twice. The prototype only starts its clock at `gt`; here a
 * pinned ground also stands still, which is what its measurements switched off by hand.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {GroundLook} look
 */
export function mountGround(canvas, look) {
  const query = new URLSearchParams(location.search);
  const pinnedTime = query.has("gt") ? Number(query.get("gt")) || PACE.start : null;
  const pinnedCalm = query.has("gc") ? Number(query.get("gc")) : null;
  // The host asks this itself, so a surface with no React (the extension, Electron) cannot forget to.
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  /** What was asked for. */
  const asked = { ...look };
  /** What is drawn: calm and warm close on what was asked while the folds move. */
  const now = { calm: look.calm, warm: look.warm };
  let time = pinnedTime ?? PACE.start;
  /** @type {WebGLRenderingContext | null} */
  let gl = null;
  /** @type {Record<string, WebGLUniformLocation | null>} */
  let slots = {};
  /** @type {{ wave: readonly number[], at: number } | null} A pressed button's wave, and when it left. */
  let ring = null;
  /** @type {RingSource | null} */
  let held = null;
  let seen = true;
  let sized = true;
  let looping = false;
  let frame = 0;
  let last = 0;

  function open() {
    gl = null;
    const context = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, powerPreference: "low-power" });
    const program = context?.createProgram();
    if (context && program) {
      for (const [type, source] of /** @type {const} */ ([[context.VERTEX_SHADER, VERTEX], [context.FRAGMENT_SHADER, GLSL]])) {
        const shader = context.createShader(type);
        if (!shader) continue;
        context.shaderSource(shader, source);
        context.compileShader(shader);
        context.attachShader(program, shader);
      }
      context.linkProgram(program);
      if (context.getProgramParameter(program, context.LINK_STATUS)) {
        context.useProgram(program);
        context.bindBuffer(context.ARRAY_BUFFER, context.createBuffer());
        context.bufferData(context.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), context.STATIC_DRAW);
        const corner = context.getAttribLocation(program, "p");
        context.enableVertexAttribArray(corner);
        context.vertexAttribPointer(corner, 2, context.FLOAT, false, 0, 0);
        slots = Object.fromEntries(UNIFORMS.map((name) => [name, context.getUniformLocation(program, name)]));
        gl = context;
      }
    }
    // An opaque canvas that cannot draw (no `highp` in an old phone's fragment shaders) is a black sheet
    // over the page's own colour; hidden, that colour shows, as it does on a phone whose Skia refuses the shader.
    canvas.style.visibility = gl ? "visible" : "hidden";
  }

  // The folds are soft, so a large window gets a stretched picture and costs no more than a small one.
  function fit() {
    const { clientWidth: width, clientHeight: height } = canvas;
    const k = Math.min(0.75, Math.sqrt(480000 / Math.max(1, width * height)));
    canvas.width = Math.max(2, Math.round(width * k));
    canvas.height = Math.max(2, Math.round(height * k));
    sized = width > 0 && height > 0;
  }

  /** Whether the folds move now: never for nobody, and never against the person's own setting. */
  const moving = () => asked.on && asked.fps !== 0 && pinnedTime === null && !reduced.matches && seen && sized && !document.hidden && gl !== null;

  function draw() {
    const context = gl;
    if (!context) return;
    context.viewport(0, 0, canvas.width, canvas.height);
    context.uniform2f(slots.size, canvas.width, canvas.height);
    context.uniform1f(slots.time, time);
    context.uniform1f(slots.dark, asked.dark ? 1 : 0);
    context.uniform1f(slots.calm, pinnedCalm ?? now.calm);
    context.uniform1f(slots.warm, now.warm);
    const source = held?.() ?? null;
    const wave = source ?? ring?.wave;
    if (wave) {
      // The shader counts the backing store's pixels from the bottom left; a caller knows the viewport's.
      const box = canvas.getBoundingClientRect();
      const kx = canvas.width / (box.width || 1);
      const ky = canvas.height / (box.height || 1);
      context.uniform3f(slots.ring, (wave[0] - box.left) * kx, canvas.height - (wave[1] - box.top) * ky, wave[2] * kx);
    } else context.uniform3f(slots.ring, 0, 0, 0);
    context.uniform1f(slots.loop, source ? 1 : 0);
    context.uniform1f(slots.age, ring ? (performance.now() - ring.at) / 1000 : 0);
    asked.day.forEach((fold, i) => context.uniform3f(slots[`d${i}`], ...fold));
    asked.night.forEach((fold, i) => context.uniform3f(slots[`n${i}`], ...fold));
    context.drawArrays(context.TRIANGLES, 0, 3);
  }

  /** @param {number} at */
  function step(at) {
    if (!moving()) {
      looping = false;
      return;
    }
    if (ring && performance.now() - ring.at > PACE.ripple * 1000) ring = null;
    // A ripple is drawn every frame, the folds at the ground's own pace.
    if (ring || at - last >= 1000 / (asked.fps ?? PACE.fps) - 4) {
      const s = Math.min(PACE.step, (at - last) / 1000);
      time += s;
      last = at;
      const closer = 1 - Math.exp(-s * PACE.ease);
      now.calm += (asked.calm - now.calm) * closer;
      now.warm += (asked.warm - now.warm) * closer;
      draw();
    }
    frame = requestAnimationFrame(step);
  }

  /** After anything changed. One loop per ground: a stop and a start within a frame find the old loop still pending. */
  function show() {
    if (!moving()) {
      // A still ground has no later frame to arrive in, and a wave caught mid-flight would stay drawn.
      now.calm = asked.calm;
      now.warm = asked.warm;
      ring = null;
    }
    draw();
    if (looping || !moving()) return;
    looping = true;
    last = performance.now();
    frame = requestAnimationFrame(step);
  }

  /** @param {Event} event */
  const lost = (event) => {
    // Without this the browser never offers the context back.
    event.preventDefault();
    gl = null;
  };
  const restored = () => {
    open();
    show();
  };
  const sizes = new ResizeObserver(() => {
    fit();
    show();
  });
  const sight = new IntersectionObserver((entries) => {
    seen = entries.at(-1)?.isIntersecting ?? true;
    show();
  });

  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", restored);
  document.addEventListener("visibilitychange", show);
  reduced.addEventListener("change", show);
  open();
  fit();
  show();
  sizes.observe(canvas);
  sight.observe(canvas);

  return {
    /** @param {Partial<GroundLook>} next */
    set(next) {
      const flipped = next.dark !== undefined && next.dark !== asked.dark;
      Object.assign(asked, next);
      if (flipped) {
        now.calm = asked.calm;
        now.warm = asked.warm;
      }
      show();
    },
    /**
     * A wave sent once from a pressed main button: where it was pressed and half the button's short side, in
     * the viewport's pixels. Only a ground that is moving answers.
     * @param {number} x
     * @param {number} y
     * @param {number} r
     */
    press(x, y, r) {
      if (moving() && !held?.()) ring = { wave: [x, y, r], at: performance.now() };
    },
    /**
     * Steady ripples round a control for as long as `source` names one, as round notal's record button.
     * @param {RingSource | null} source
     */
    hold(source) {
      held = source;
      show();
    },
    destroy() {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      sight.disconnect();
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", restored);
      document.removeEventListener("visibilitychange", show);
      reduced.removeEventListener("change", show);
    },
  };
}
