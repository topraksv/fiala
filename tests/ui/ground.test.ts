/**
 * The living ground, held to what a device would only show by going wrong: Skia compiling the same body WebGL
 * runs, every uniform being set, and the browser host standing still for everyone who must not see it move.
 */

import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";

import { mountGround } from "../../src/kit/ui/ground-gl.js";
import { BODY, GLSL, PACE, SKSL, UNIFORMS } from "../../src/kit/ui/ground-shader.js";
import { ground } from "../../src/kit/ui/theme";

const declared = [...UNIFORMS].sort();

describe("the ground's shader", () => {
  it("is one body in both wrappers, declaring the uniforms the hosts are told to set", () => {
    expect(GLSL).toContain(BODY);
    expect(SKSL).toContain(BODY);
    expect([...BODY.matchAll(/uniform \w+ ([\w,]+);/g)].flatMap((match) => match[1]!.split(",")).sort()).toEqual(declared);
  });

  // A body WebGL accepts and Skia refuses draws nothing on a phone and says nothing. The CanvasKit that
  // Skia itself depends on is the same compiler, so it is asked here.
  it("draws on the base, the fold weight and the calmed strength the contrast guard measures panes over", () => {
    const glsl = (n: number) => String(n).replace(/^0\./, ".");
    const colour = (hex: string) => `vec3(${[1, 3, 5].map((at) => `${Number.parseInt(hex.slice(at, at + 2), 16)}.`).join(",")})/255.`;
    const rise = ([low, high]: readonly [string, string]) => `mix(${colour(low)},${colour(high)},y)`;
    expect(BODY).toContain(`vec3 c=mix(${rise(ground.base.light)},${rise(ground.base.dark)},dark);`);
    expect(BODY).toContain(`strength=mix(1.,${glsl(ground.calmed)},calm)`);
    expect(BODY).toContain(`glow*strength*mix(${glsl(ground.fold.light)},${glsl(ground.fold.dark)},dark)`);
  });

  it("compiles as a Skia runtime effect", async () => {
    const skia = createRequire(createRequire(import.meta.url).resolve("@shopify/react-native-skia/package.json"));
    const canvasKit = await skia("canvaskit-wasm")({ locateFile: (file: string) => skia.resolve(`canvaskit-wasm/bin/${file}`) });
    let refusal = "";
    const effect = canvasKit.RuntimeEffect.Make(SKSL, (message: string) => (refusal = message));
    expect(refusal).toBe("");
    expect(Array.from({ length: effect.getUniformCount() }, (_, i) => effect.getUniformName(i)).sort()).toEqual(declared);
  });
});

const LOOK = { dark: false, day: [[1, 2, 3], [4, 5, 6], [7, 8, 9], [10, 11, 12]], night: [[13, 14, 15], [16, 17, 18], [19, 20, 21], [22, 23, 24]], calm: 0, warm: 0, on: true } as const;

/** A browser page with the ground mounted, as far as the host can tell: its clock, its frames and its events are the test's. */
function page({ search = "", width = 390, height = 844 } = {}) {
  let clock = 0;
  let uniforms: Record<string, number[]> = {};
  const drawn: Record<string, number[]>[] = [];
  const frames: FrameRequestCallback[] = [];
  const listeners = new Map<string, (event?: unknown) => void>();
  const target = {
    addEventListener: (type: string, listener: () => void) => listeners.set(type, listener),
    removeEventListener: (type: string) => listeners.delete(type),
  };
  const put = (name: string, ...values: number[]) => (uniforms[name] = values);
  const gl = {
    createProgram: vi.fn(() => ({})),
    createShader: () => ({}),
    createBuffer: () => ({}),
    getProgramParameter: () => true,
    getAttribLocation: () => 0,
    getUniformLocation: (_program: unknown, name: string) => name,
    uniform1f: put,
    uniform2f: put,
    uniform3f: put,
    // A frame is the uniforms set since the one before: one left out is missing from it.
    drawArrays() {
      drawn.push(uniforms);
      uniforms = {};
    },
    ...Object.fromEntries(["shaderSource", "compileShader", "attachShader", "linkProgram", "useProgram", "bindBuffer", "bufferData", "enableVertexAttribArray", "vertexAttribPointer", "viewport"].map((name) => [name, () => {}])),
  };
  const canvas = { ...target, width: 0, height: 0, clientWidth: width, clientHeight: height, style: {} as Record<string, string>, getContext: () => gl, getBoundingClientRect: () => ({ left: 10, top: 20, width, height }) };
  const doc = { ...target, hidden: false };
  const media = { ...target, matches: false };
  const watchers: Record<string, (entries: unknown[]) => void> = {};
  const watcher = (kind: string) =>
    class {
      constructor(callback: (entries: unknown[]) => void) {
        watchers[kind] = callback;
      }
      observe() {}
      disconnect() {
        delete watchers[kind];
      }
    };
  vi.stubGlobal("location", { search });
  vi.stubGlobal("document", doc);
  vi.stubGlobal("matchMedia", () => media);
  vi.stubGlobal("performance", { now: () => clock });
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
  vi.stubGlobal("cancelAnimationFrame", () => (frames.length = 0));
  vi.stubGlobal("ResizeObserver", watcher("size"));
  vi.stubGlobal("IntersectionObserver", watcher("sight"));
  const ground = mountGround(canvas as unknown as HTMLCanvasElement, LOOK);
  return {
    ground,
    gl,
    canvas,
    doc,
    media,
    drawn,
    listeners,
    watchers,
    last: () => drawn.at(-1)!,
    fire: (type: string, event?: unknown) => listeners.get(type)?.(event),
    /** `ms` later, with every frame the browser owes. */
    run(ms: number) {
      clock += ms;
      for (const frame of frames.splice(0)) frame(clock);
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("the ground in a browser", () => {
  it("sets every uniform the shader declares, each time it draws", () => {
    const { drawn } = page();
    expect(Object.keys(drawn[0]!).sort()).toEqual(declared);
  });

  it("draws a small picture for the page to stretch, no larger for a large window", () => {
    expect(page().canvas).toMatchObject({ width: 293, height: 633 });
    expect(page({ width: 1920, height: 1080 }).canvas).toMatchObject({ width: 924, height: 520 });
  });

  it("moves at its own pace, and a stalled page does not leap", () => {
    const { drawn, last, run } = page();
    const first = drawn.length;
    run(10);
    expect(drawn).toHaveLength(first);
    run(30);
    expect(last().time![0]).toBeCloseTo(PACE.start + 0.04);
    run(5000);
    expect(last().time![0]).toBeCloseTo(PACE.start + 0.04 + PACE.step);
  });

  it.each<[string, (at: ReturnType<typeof page>, still: boolean) => void]>([
    [
      "the page is hidden",
      (at, still) => {
        at.doc.hidden = still;
        at.fire("visibilitychange");
      },
    ],
    ["the canvas is out of sight", (at, still) => at.watchers.sight!([{ isIntersecting: !still }])],
    [
      "the canvas has no size",
      (at, still) => {
        at.canvas.clientWidth = still ? 0 : 390;
        at.watchers.size!([]);
      },
    ],
    ["it is switched off", (at, still) => at.ground.set({ on: !still })],
    [
      "the device reduces motion",
      (at, still) => {
        at.media.matches = still;
        at.fire("change");
      },
    ],
  ])("stands still while %s, and moves again after", (_, turn) => {
    const at = page();
    turn(at, true);
    const stopped = at.drawn.length;
    at.run(1000);
    at.run(1000);
    expect(at.drawn).toHaveLength(stopped);
    turn(at, false);
    at.run(40);
    expect(at.last().time![0]).toBeCloseTo(PACE.start + 0.04);
  });

  it("holds the frame a measurement asks for: ?gt= pins its time and stills it, ?gc= pins its calm", () => {
    const at = page({ search: "?gt=12&gc=0.5" });
    at.ground.set({ calm: 1 });
    at.run(1000);
    expect(at.drawn.map((frame) => [frame.time, frame.calm])).toEqual([[[12], [0.5]], [[12], [0.5]]]);
  });

  it("closes on what a screen asks while it moves, and is there at once when still or when the scheme changes", () => {
    const { ground, last, run } = page();
    ground.set({ calm: 1, warm: 1 });
    run(40);
    expect(last().calm![0]).toBeCloseTo(1 - Math.exp(-0.04 * PACE.ease));
    expect(last().warm).toEqual(last().calm);
    ground.set({ dark: true, calm: 0.35 });
    expect(last()).toMatchObject({ dark: [1], calm: [0.35], warm: [1] });
    ground.set({ on: false, calm: 0.7, warm: 0 });
    expect(last()).toMatchObject({ calm: [0.7], warm: [0] });
  });

  it("sends a pressed button's wave from where it was pressed, every frame until it has left", () => {
    const { ground, canvas, last, drawn, run } = page();
    const k = canvas.width / 390;
    ground.press(205, 220, 24);
    const before = drawn.length;
    run(5);
    run(5);
    expect(drawn).toHaveLength(before + 2);
    // The canvas's own pixels from the bottom left, whatever the page's.
    expect(last()).toMatchObject({ ring: [195 * k, canvas.height - 200 * 0.75, 24 * k], loop: [0], age: [0.01] });
    run(PACE.ripple * 1000);
    run(40);
    expect(last()).toMatchObject({ ring: [0, 0, 0], age: [0] });
  });

  it("sends no wave from a ground that stands still", () => {
    const { ground, last, run } = page();
    ground.set({ on: false });
    ground.press(205, 220, 24);
    ground.set({ on: true });
    run(40);
    expect(last().ring).toEqual([0, 0, 0]);
  });

  it("ripples steadily round a control for as long as one is named", () => {
    const { ground, canvas, last } = page();
    ground.hold(() => [205, 220, 24]);
    expect(last()).toMatchObject({ ring: [195 * (canvas.width / 390), canvas.height - 200 * 0.75, 24 * (canvas.width / 390)], loop: [1] });
    ground.hold(null);
    expect(last()).toMatchObject({ ring: [0, 0, 0], loop: [0] });
  });

  it("asks for a lost context back, and builds its program again when it comes", () => {
    const at = page();
    const preventDefault = vi.fn();
    at.fire("webglcontextlost", { preventDefault });
    expect(preventDefault).toHaveBeenCalled();
    const lost = at.drawn.length;
    at.run(1000);
    expect(at.drawn).toHaveLength(lost);
    at.fire("webglcontextrestored");
    expect(at.gl.createProgram).toHaveBeenCalledTimes(2);
    at.run(40);
    expect(at.drawn.length).toBeGreaterThan(lost + 1);
  });

  it("shows the page's own colour where the shader cannot be built", () => {
    const at = page();
    expect(at.canvas.style.visibility).toBe("visible");
    at.gl.getProgramParameter = () => false;
    at.fire("webglcontextrestored");
    expect(at.canvas.style.visibility).toBe("hidden");
  });

  it("leaves nothing behind when it is taken down", () => {
    const at = page();
    at.ground.destroy();
    const taken = at.drawn.length;
    at.run(1000);
    expect([at.drawn.length, at.listeners.size, Object.keys(at.watchers)]).toEqual([taken, 0, []]);
  });
});
