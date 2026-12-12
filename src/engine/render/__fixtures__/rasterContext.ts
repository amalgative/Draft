/**
 * A canvas that PAINTS PIXELS, for tests that have to measure what was drawn.
 *
 * ⚠⚠ **A recording context answers "which calls were made"; this answers "which
 * pixels went which colour"**, and the two are different questions. A block
 * reference scaled `{x:2, y:1}` that draws its circle as a 2×2 circle makes
 * exactly the same CALLS as a correct renderer — one `arc` — with a different
 * radius. Only the painted extent tells the two apart, so the painted extent is
 * what a test has to read.
 *
 * vitest has no real canvas (no `canvas` package, no DOM), so this is a small
 * software rasteriser over the subset `entityRenderer` uses: paths (`moveTo`,
 * `lineTo`, `arc`, `ellipse`, `closePath`), `stroke`, `fill`, `fillText` and
 * the transform stack. Strokes are one pixel wide whatever `lineWidth` says —
 * the measurement is WHERE ink landed, not how heavy it was.
 *
 * ⚠ **`fillText` paints the glyph BOX**, `measureText(s).width` wide and the
 * font's pixel size tall, through the current transform. That is exactly the
 * part of text a width factor and an oblique change, and it needs no font.
 */

type M = [number, number, number, number, number, number];

const mul = (m: M, n: M): M => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

export interface Raster {
  ctx: CanvasRenderingContext2D;
  /** Pixel keys `"x,y"` painted in each colour, in paint order of first use. */
  pixels: Map<string, Set<string>>;
  /** The painted box of one colour, or null when it painted nothing. */
  box(color: string): { minX: number; minY: number; maxX: number; maxY: number } | null;
  /** How many pixels a colour painted. */
  count(color: string): number;
  /** Every colour that painted anything. */
  colors(): string[];
}

export function rasterContext(width = 800, height = 600): Raster {
  const pixels = new Map<string, Set<string>>();
  let t: M = [1, 0, 0, 1, 0, 0];
  const stack: { t: M; alpha: number; fill: string; stroke: string; font: string; align: string }[] = [];
  let path: { x: number; y: number }[][] = [];

  const at = (x: number, y: number) => ({ x: t[0] * x + t[2] * y + t[4], y: t[1] * x + t[3] * y + t[5] });
  const plot = (color: string, x: number, y: number) => {
    const px = Math.round(x);
    const py = Math.round(y);
    if (px < 0 || py < 0 || px >= width || py >= height) return;
    let set = pixels.get(color);
    if (!set) pixels.set(color, (set = new Set()));
    set.add(`${px},${py}`);
  };
  const segment = (color: string, a: { x: number; y: number }, b: { x: number; y: number }) => {
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 2));
    for (let i = 0; i <= n; i++) plot(color, a.x + ((b.x - a.x) * i) / n, a.y + ((b.y - a.y) * i) / n);
  };
  const current = () => {
    if (!path.length) path.push([]);
    return path[path.length - 1];
  };
  /** Canvas's own sweep rule for `arc`/`ellipse`, sampled in the LOCAL frame. */
  const sweep = (a0: number, a1: number, ccw: boolean): number[] => {
    const TAU = Math.PI * 2;
    let d = a1 - a0;
    if (!ccw) {
      if (d >= TAU) d = TAU;
      else d = ((d % TAU) + TAU) % TAU;
    } else {
      if (-d >= TAU) d = -TAU;
      else d = -((((-d) % TAU) + TAU) % TAU);
    }
    const n = 256;
    return Array.from({ length: n + 1 }, (_, i) => a0 + (d * i) / n);
  };

  const fake = {
    canvas: { width, height },
    globalAlpha: 1,
    strokeStyle: "#000000",
    fillStyle: "#000000",
    lineWidth: 1,
    font: "10px sans-serif",
    textAlign: "left",
    textBaseline: "alphabetic",
    lineCap: "butt",
    lineJoin: "miter",
    save: () => {
      stack.push({
        t: [...t] as M,
        alpha: fake.globalAlpha,
        fill: fake.fillStyle,
        stroke: fake.strokeStyle,
        font: fake.font,
        align: fake.textAlign,
      });
    },
    restore: () => {
      const s = stack.pop();
      if (!s) return;
      t = s.t;
      fake.globalAlpha = s.alpha;
      fake.fillStyle = s.fill;
      fake.strokeStyle = s.stroke;
      fake.font = s.font;
      fake.textAlign = s.align;
    },
    translate: (x: number, y: number) => void (t = mul(t, [1, 0, 0, 1, x, y])),
    rotate: (r: number) => void (t = mul(t, [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0])),
    scale: (x: number, y: number) => void (t = mul(t, [x, 0, 0, y, 0, 0])),
    transform: (a: number, b: number, c: number, d: number, e: number, f: number) =>
      void (t = mul(t, [a, b, c, d, e, f])),
    setTransform: (a = 1, b = 0, c = 0, d = 1, e = 0, f = 0) => void (t = [a, b, c, d, e, f]),
    resetTransform: () => void (t = [1, 0, 0, 1, 0, 0]),
    getTransform: () => ({ a: t[0], b: t[1], c: t[2], d: t[3], e: t[4], f: t[5] }),
    beginPath: () => void (path = []),
    moveTo: (x: number, y: number) => {
      path.push([at(x, y)]);
    },
    lineTo: (x: number, y: number) => {
      current().push(at(x, y));
    },
    closePath: () => {
      const sub = current();
      if (sub.length) sub.push({ ...sub[0] });
    },
    rect: (x: number, y: number, w: number, h: number) => {
      path.push([at(x, y), at(x + w, y), at(x + w, y + h), at(x, y + h), at(x, y)]);
    },
    arc: (cx: number, cy: number, r: number, a0: number, a1: number, ccw = false) => {
      const sub = current();
      for (const a of sweep(a0, a1, ccw)) sub.push(at(cx + r * Math.cos(a), cy + r * Math.sin(a)));
    },
    ellipse: (
      cx: number,
      cy: number,
      rx: number,
      ry: number,
      rot: number,
      a0: number,
      a1: number,
      ccw = false,
    ) => {
      const sub = current();
      const c = Math.cos(rot);
      const s = Math.sin(rot);
      for (const a of sweep(a0, a1, ccw)) {
        const x = rx * Math.cos(a);
        const y = ry * Math.sin(a);
        sub.push(at(cx + x * c - y * s, cy + x * s + y * c));
      }
    },
    stroke: () => {
      for (const sub of path) for (let i = 1; i < sub.length; i++) segment(fake.strokeStyle, sub[i - 1], sub[i]);
    },
    fill: () => {
      // Even-odd over the path's box, sampled at pixel centres.
      const pts = path.flat();
      if (!pts.length) return;
      const minX = Math.floor(Math.min(...pts.map((p) => p.x)));
      const maxX = Math.ceil(Math.max(...pts.map((p) => p.x)));
      const minY = Math.floor(Math.min(...pts.map((p) => p.y)));
      const maxY = Math.ceil(Math.max(...pts.map((p) => p.y)));
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          let inside = false;
          for (const sub of path) {
            for (let i = 0, j = sub.length - 1; i < sub.length; j = i++) {
              const a = sub[i];
              const b = sub[j];
              if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
            }
          }
          if (inside) plot(fake.fillStyle, x, y);
        }
      }
    },
    measureText: (s: string) => ({ width: s.length * fontPx() * 0.6 }),
    fillText: (s: string, x: number, y: number) => {
      const w = s.length * fontPx() * 0.6;
      const h = fontPx();
      const x0 = fake.textAlign === "center" ? x - w / 2 : fake.textAlign === "right" ? x - w : x;
      // The glyph box, baseline at `y`, filled through the transform.
      const n = 64;
      for (let i = 0; i <= n; i++) {
        for (let j = 0; j <= n; j++) {
          const p = at(x0 + (w * i) / n, y - (h * j) / n);
          plot(fake.fillStyle, p.x, p.y);
        }
      }
    },
    setLineDash: () => {},
    getLineDash: () => [],
    clip: () => {},
    drawImage: () => {},
    strokeText: () => {},
    strokeRect: () => {},
    fillRect: () => {},
    clearRect: () => {},
    createPattern: () => null,
    createLinearGradient: () => ({ addColorStop: () => {} }),
    bezierCurveTo: (_a: number, _b: number, _c: number, _d: number, x: number, y: number) => {
      current().push(at(x, y));
    },
    quadraticCurveTo: (_a: number, _b: number, x: number, y: number) => {
      current().push(at(x, y));
    },
    arcTo: () => {},
    roundRect: () => {},
  };
  const fontPx = (): number => {
    const m = /(\d+(?:\.\d+)?)px/.exec(fake.font);
    return m ? Number(m[1]) : 10;
  };

  return {
    ctx: fake as unknown as CanvasRenderingContext2D,
    pixels,
    box(color) {
      const set = pixels.get(color);
      if (!set?.size) return null;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const k of set) {
        const [x, y] = k.split(",").map(Number);
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      return { minX, minY, maxX, maxY };
    },
    count: (color) => pixels.get(color)?.size ?? 0,
    colors: () => [...pixels.keys()],
  };
}
