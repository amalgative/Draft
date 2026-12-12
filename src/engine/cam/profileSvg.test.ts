import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see plotDrift.test.ts
import { mkdirSync, writeFileSync } from "node:fs";
import { makeArc, makeCircle, makeEllipse, makeLine, makePolyline, entityBounds, type Entity, type PolyVertex } from "../scene/entity";
import { defaultLayers, makeLayer, type Layer } from "../scene/layer";
import { importSvg } from "../../io/svgImport";
import type { BaseUnit } from "../units/units";
import type { ProfileLookups } from "./profileCheck";
import { planProfileExport } from "./profileExport";
import { HAIRLINE_MM, writeProfileSvg } from "./profileSvg";

/**
 * The laser SVG, MEASURED by reading it back — never by looking for strings the
 * writer was told to write.
 *
 * ⚠⚠ **Two readers, neither of them the writer.** `parseSvg` below is THIS
 * file's own: a tag scan and a path parser for `M L A Z`, turning every `A` back
 * into a centre and a sweep by the SVG specification's own endpoint-to-centre
 * conversion (SVG 1.1 §F.6.5), then sampling it to measure areas and extents.
 * It refuses any command it does not know rather than skipping it. And Draft's
 * own SVG IMPORTER (`importSvg`) reads the same file as a second, separately
 * written reader. A browser rendered it too — see CAM_SCOPE §9 for what Chromium
 * measured.
 */

const NONE: ProfileLookups = { block: () => undefined, arrayItems: () => [] };
const v = (x: number, y: number, bulge = 0): PolyVertex => ({ x, y, bulge });
const cwRect = (id: string, x: number, y: number, w: number, h: number, layer = "0"): Entity =>
  makePolyline(id, [v(x, y), v(x, y + h), v(x + w, y + h), v(x + w, y)], true, layer);

/* ───────────────────────────────────────────── this file's own reader */

interface Arc {
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
  readonly t0: number;
  readonly dt: number;
}
interface Span {
  readonly from: { x: number; y: number };
  readonly to: { x: number; y: number };
  readonly arc: Arc | null;
}
interface ReadPath {
  readonly layer: string;
  readonly stroke: string;
  readonly closed: boolean;
  /** In DRAWING coordinates: y already turned back up. */
  readonly spans: readonly Span[];
}

const attrs = (tag: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w:-]+)="([^"]*)"/g)) out[m[1]] = m[2];
  return out;
};
const unescape = (s: string): string =>
  s.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** SVG 1.1 §F.6.5, for φ = 0: the centre and angles of an endpoint-form arc. */
function centreOf(x1: number, y1: number, x2: number, y2: number, rx: number, ry: number, fa: number, fs: number): Arc {
  const x1p = (x1 - x2) / 2;
  const y1p = (y1 - y2) / 2;
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  // ⚠ The spec scales a too-small radius UP; a writer that relied on that would
  // be writing the wrong radius, so it is measured rather than quietly obeyed.
  expect(lambda, "the radius written reaches the arc's ends").toBeLessThanOrEqual(1 + 1e-9);
  const sign = fa !== fs ? 1 : -1;
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const coef = sign * Math.sqrt(Math.max(0, num / den));
  const cxp = (coef * rx * y1p) / ry;
  const cyp = (-coef * ry * x1p) / rx;
  const cx = cxp + (x1 + x2) / 2;
  const cy = cyp + (y1 + y2) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t0 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!fs && dt > 0) dt -= 2 * Math.PI;
  if (fs && dt < 0) dt += 2 * Math.PI;
  return { cx, cy, r: rx, t0, dt };
}

function parseSvg(text: string) {
  const root = attrs(/<svg\b[^>]*>/.exec(text)![0]);
  const paths: ReadPath[] = [];
  const groups: { id: string; layer: string; stroke: string }[] = [];
  let group: { id: string; layer: string; stroke: string } | null = null;
  for (const m of text.matchAll(/<(\/?)(g|path)\b([^>]*)>/g)) {
    if (m[2] === "g") {
      if (m[1]) group = null;
      else {
        const a = attrs(m[3]);
        group = { id: a.id, layer: unescape(a["data-layer"]), stroke: a.stroke };
        groups.push(group);
      }
      continue;
    }
    const a = attrs(m[3]);
    const tokens = a.d.match(/[A-Za-z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g)!;
    let i = 0;
    const n = (): number => Number(tokens[i++]);
    const spans: Span[] = [];
    let at = { x: 0, y: 0 };
    let start = at;
    let closed = false;
    while (i < tokens.length) {
      const c = tokens[i++];
      if (c === "M") {
        at = { x: n(), y: n() };
        start = at;
      } else if (c === "L") {
        const to = { x: n(), y: n() };
        spans.push({ from: at, to, arc: null });
        at = to;
      } else if (c === "A") {
        const rx = n();
        const ry = n();
        const rot = n();
        const fa = n();
        const fs = n();
        const to = { x: n(), y: n() };
        expect(rx).toBe(ry);
        expect(rot).toBe(0);
        spans.push({ from: at, to, arc: centreOf(at.x, at.y, to.x, to.y, rx, ry, fa, fs) });
        at = to;
      } else if (c === "Z") {
        closed = true;
        if (at.x !== start.x || at.y !== start.y) spans.push({ from: at, to: start, arc: null });
        at = start;
      } else {
        throw new Error(`a path command this reader does not know: ${c}`);
      }
    }
    // Back to drawing coordinates: y up.
    const up = (p: { x: number; y: number }) => ({ x: p.x, y: 0 - p.y });
    paths.push({
      layer: group?.layer ?? "",
      stroke: a.stroke ?? group?.stroke ?? "",
      closed,
      spans: spans.map((s) => ({
        from: up(s.from),
        to: up(s.to),
        arc: s.arc ? { cx: s.arc.cx, cy: -s.arc.cy, r: s.arc.r, t0: -s.arc.t0, dt: -s.arc.dt } : null,
      })),
    });
  }
  return { root, groups, paths };
}

/** Dense points along a read path, drawing coordinates. */
function pointsOf(p: ReadPath, perArc = 720): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (const s of p.spans) {
    if (!s.arc) {
      out.push(s.from);
      continue;
    }
    for (let k = 0; k < perArc; k++) {
      const t = s.arc.t0 + (s.arc.dt * k) / perArc;
      out.push({ x: s.arc.cx + s.arc.r * Math.cos(t), y: s.arc.cy + s.arc.r * Math.sin(t) });
    }
  }
  if (!p.closed && p.spans.length) out.push(p.spans[p.spans.length - 1].to);
  return out;
}

function measured(p: ReadPath) {
  const pts = pointsOf(p);
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a.x * b.y - b.x * a.y;
  }
  const xs = pts.map((q) => q.x);
  const ys = pts.map((q) => q.y);
  return {
    area: area / 2,
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
    radii: p.spans.filter((s) => s.arc).map((s) => s.arc!.r),
  };
}

const svgOf = (es: Entity[], opts: { kerf?: number; unit?: BaseUnit; layers?: Layer[] } = {}) => {
  const plan = planProfileExport(es, NONE, undefined, opts.kerf ?? 0);
  expect(plan.refusals).toEqual([]);
  return { plan, ...writeProfileSvg(plan.paths, opts.layers ?? defaultLayers(), "sheet", opts.unit ?? "millimeters") };
};

/* ─────────────────────────────────────────────────────────────── tests */

describe("the laser SVG — sizes, arcs and direction, read back by this file's own parser", () => {
  const plate = [cwRect("plate", 0, 0, 100, 50), makeCircle("bore", { x: 30, y: 25 }, 10, "0")];

  it("⚠⚠ real-world size: width 100mm, height 50mm, the viewBox in drawing units with y turned down", () => {
    const { text } = svgOf(plate);
    const { root } = parseSvg(text);
    expect(root.width).toBe("100mm");
    expect(root.height).toBe("50mm");
    expect(root.viewBox).toBe("0 -50 100 50");
    expect(Number(root["stroke-width"])).toBeCloseTo(HAIRLINE_MM, 12);
  });

  it("⚠⚠ the plate measures 100 × 50 and runs anticlockwise; the bore is two ARCS of radius 10, clockwise, Ø20 at (30, 25)", () => {
    const { paths } = parseSvg(svgOf(plate).text);
    expect(paths).toHaveLength(2);
    const [part, hole] = paths.map(measured).sort((a, b) => b.area - a.area);
    expect(part.area).toBeCloseTo(5000, 9);
    expect([part.minX, part.minY, part.maxX, part.maxY]).toEqual([0, 0, 100, 50]);
    expect(hole.radii).toEqual([10, 10]);
    expect(hole.area, "clockwise, and a circle's area to the sampling").toBeCloseTo(-Math.PI * 100, 1);
    expect(hole.minX).toBeCloseTo(20, 6);
    expect(hole.maxX).toBeCloseTo(40, 6);
    expect(hole.minY).toBeCloseTo(15, 6);
    expect(hole.maxY).toBeCloseTo(35, 6);
  });

  it("⚠⚠ with a kerf of 0.2 the file measures 100.2 × 50.2 and the bore's arcs are radius 9.9", () => {
    const { text } = svgOf(plate, { kerf: 0.2 });
    const { root, paths } = parseSvg(text);
    expect(root.width).toBe("100.2mm");
    expect(root.height).toBe("50.2mm");
    const [part, hole] = paths.map(measured).sort((a, b) => b.area - a.area);
    expect(part.maxX - part.minX).toBeCloseTo(100.2, 6);
    expect(part.maxY - part.minY).toBeCloseTo(50.2, 6);
    for (const r of hole.radii) expect(r).toBeCloseTo(9.9, 12);
    // The part's corners are the kerf's round corners: four arcs of 0.1.
    expect(part.radii.map((r) => Number(r.toFixed(9)))).toEqual([0.1, 0.1, 0.1, 0.1]);
  });

  it("⚠ a closing ARC is written as an arc before Z — Z alone would cut a chord across it", () => {
    const disc = makeCircle("disc", { x: 0, y: 0 }, 5, "0");
    const { text } = svgOf([disc]);
    const d = / d="([^"]*)"/.exec(text)![1];
    expect(d.match(/A/g)).toHaveLength(2);
    expect(d.trim().endsWith("Z")).toBe(true);
    expect(measured(parseSvg(text).paths[0]).area).toBeCloseTo(Math.PI * 25, 2);
  });

  /**
   * ⚠ Both added because their mutants SURVIVED: every arc in the file was at
   * most a half turn — where SVG's large-arc flag decides nothing — and every
   * sheet's extreme was a VERTEX, so leaving arcs out of the extent changed no
   * viewBox. A three-quarter-turn score line, alone, asks both questions.
   */
  it("⚠⚠ an arc of three quarters is written as ONE A of radius 5 with large-arc 1, and the file's box is the arc's own", () => {
    const hook = makeArc("hook", { center: { x: 0, y: 0 }, radius: 5, startAngle: 0, endAngle: (3 * Math.PI) / 2 }, "0");
    const { text } = svgOf([hook]);
    const { root, paths } = parseSvg(text);
    const [p] = paths;
    expect(p.spans).toHaveLength(1);
    const m = measured(p);
    // From (5, 0) anticlockwise round through (0, 5) and (−5, 0) to (0, −5).
    expect([m.minX, m.maxX, m.minY, m.maxY].map((x) => Number(x.toFixed(9)))).toEqual([-5, 5, -5, 5]);
    expect(Math.abs(p.spans[0].arc!.dt)).toBeCloseTo((3 * Math.PI) / 2, 12);
    expect([root.width, root.height]).toEqual(["10mm", "10mm"]);
    expect(root.viewBox).toBe("-5 -5 10 10");
  });

  it("an open score line has no Z", () => {
    const { paths } = parseSvg(svgOf([cwRect("p", 0, 0, 40, 40), makeLine("s", { x: 5, y: 5 }, { x: 35, y: 5 }, "0")]).text);
    expect(paths.filter((p) => !p.closed)).toHaveLength(1);
  });
});

describe("the laser SVG — units", () => {
  const part = (s: number) => [cwRect("p", 0, 0, 4 * s, 2 * s)];
  it.each([
    ["millimeters", 1, "4mm", "2mm"],
    ["centimeters", 1, "40mm", "20mm"],
    ["meters", 0.25, "1000mm", "500mm"],
    ["inches", 1, "4in", "2in"],
    ["feet", 1, "48in", "24in"],
  ] as const)("⚠ a %s drawing is written at its real size", (unit, s, w, h) => {
    const { text, report } = svgOf(part(s), { unit });
    const { root } = parseSvg(text);
    expect([root.width, root.height]).toEqual([w, h]);
    expect(report.unitAssumed).toBe(false);
    // The viewBox stays in DRAWING units — the geometry is not rescaled.
    expect(root.viewBox).toBe(`0 ${-2 * s} ${4 * s} ${2 * s}`);
  });

  it("⛔ a unitless drawing has no size: written as millimetres, and the report SAYS so", () => {
    const { text, report } = svgOf(part(1), { unit: "unitless" });
    expect(parseSvg(text).root.width).toBe("4mm");
    expect(report.unitAssumed).toBe(true);
  });
});

describe("the laser SVG — layers are the operations", () => {
  const cut = makeLayer("CUT", "#ff0000");
  const etch = makeLayer("ETCH & mark", "#0000ff");
  const unused = makeLayer("UNUSED", "#00ff00");
  const layers = [...defaultLayers(), cut, etch, unused];
  const sheet = [
    cwRect("p", 0, 0, 60, 40, "CUT"),
    makeCircle("h", { x: 20, y: 20 }, 5, "CUT"),
    makeLine("e", { x: 35, y: 10 }, { x: 55, y: 10 }, "ETCH & mark"),
    makeLine("z", { x: 35, y: 30 }, { x: 55, y: 30 }, "0"),
  ];

  it("⚠⚠ one group per layer USED, stroked in the layer's colour, each path in its own layer's group", () => {
    const { groups, paths } = parseSvg(svgOf(sheet, { layers }).text);
    expect(groups.map((g) => g.layer)).toEqual(["0", "CUT", "ETCH & mark"]);
    expect(groups.map((g) => g.stroke)).toEqual(["#000000", "#ff0000", "#0000ff"]);
    expect(paths.filter((p) => p.layer === "CUT")).toHaveLength(2);
    expect(paths.filter((p) => p.layer === "ETCH & mark")).toHaveLength(1);
    expect(paths.filter((p) => p.layer === "0")).toHaveLength(1);
  });

  it("⚠ ids are legal XML ids, unique, and the exact name is kept beside them", () => {
    const { groups } = parseSvg(svgOf(sheet, { layers }).text);
    for (const g of groups) expect(g.id).toMatch(/^[A-Za-z_][A-Za-z0-9_.-]*$/);
    expect(new Set(groups.map((g) => g.id)).size).toBe(groups.length);
  });

  it("a path coloured on its own, not ByLayer, carries its colour", () => {
    const red = { ...makeLine("r", { x: 0, y: 0 }, { x: 10, y: 0 }, "0"), color: "#ff8800" } as Entity;
    const { paths } = parseSvg(svgOf([cwRect("p", -5, -5, 30, 30), red], { layers }).text);
    expect(paths.find((p) => !p.closed)!.stroke).toBe("#ff8800");
  });
});

describe("the laser SVG — S5's arcs survive the file", () => {
  it("⚠⚠ an ellipse is written as A commands only, each tangent to the next, within the fit tolerance of the TRUE ellipse", () => {
    const e = makeEllipse("o", { center: { x: 0, y: 0 }, major: { x: 30, y: 0 }, ratio: 0.4 }, "0");
    const { text, plan } = svgOf([e]);
    const [path] = parseSvg(text).paths;
    expect(path.spans.every((s) => s.arc)).toBe(true);
    expect(path.spans.length).toBe(plan.fit.arcs);
    // Tangent: at every join the two centres and the join point are collinear.
    for (let i = 0; i < path.spans.length; i++) {
      const a = path.spans[i].arc!;
      const b = path.spans[(i + 1) % path.spans.length].arc!;
      const j = path.spans[i].to;
      const cross = (a.cx - j.x) * (b.cy - j.y) - (a.cy - j.y) * (b.cx - j.x);
      expect(Math.abs(cross) / (a.r * b.r)).toBeLessThan(1e-8);
    }
    // Every sampled point of the FILE within the tolerance of the TRUE ellipse:
    // its distance found on the ellipse's own parameter — a start from the
    // eccentric angle, then a golden-section search either side.
    // ⚠ Not the nearest of a dense TABLE of points: that measures the gap to a
    // vertex, up to half the spacing (measured: 0.0023 against a 6.5e-4
    // tolerance, from 40 000 points 0.0047 apart — the instrument, not the fit).
    const onEllipse = (t: number) => ({ x: 30 * Math.cos(t), y: 12 * Math.sin(t) });
    const distance = (q: { x: number; y: number }): number => {
      const guess = Math.atan2(q.y / 12, q.x / 30);
      let lo = guess - 0.2;
      let hi = guess + 0.2;
      const f = (t: number) => Math.hypot(onEllipse(t).x - q.x, onEllipse(t).y - q.y);
      const g = (Math.sqrt(5) - 1) / 2;
      for (let k = 0; k < 100; k++) {
        const m1 = hi - g * (hi - lo);
        const m2 = lo + g * (hi - lo);
        if (f(m1) < f(m2)) hi = m2;
        else lo = m1;
      }
      return f((lo + hi) / 2);
    };
    let worst = 0;
    for (const q of pointsOf(path, 64)) worst = Math.max(worst, distance(q));
    expect(worst).toBeLessThanOrEqual(plan.fit.tolerance);
  });
});

describe("the laser SVG — a second reader: Draft's own SVG importer", () => {
  it("⚠ reads back the plate and the bore at their drawn sizes, the bore as arcs of radius 10", () => {
    const { text } = svgOf([cwRect("plate", 0, 0, 100, 50), makeCircle("bore", { x: 30, y: 25 }, 10, "0")]);
    let n = 0;
    const r = importSvg(text, () => `s${++n}`)!;
    expect(r.unsupported.size + r.skipped.size).toBe(0);
    const arcs = r.entities.filter((e): e is Extract<Entity, { type: "arc" }> => e.type === "arc");
    expect(arcs).toHaveLength(2);
    for (const a of arcs) expect(a.radius).toBeCloseTo(10, 9);
    const box = r.entities.map(entityBounds).reduce((a, b) => ({
      minX: Math.min(a.minX, b.minX),
      minY: Math.min(a.minY, b.minY),
      maxX: Math.max(a.maxX, b.maxX),
      maxY: Math.max(a.maxY, b.maxY),
    }));
    expect(box.maxX - box.minX).toBeCloseTo(100, 9);
    expect(box.maxY - box.minY).toBeCloseTo(50, 9);
    // The bore's centre, 30 across and 25 up from the plate's corner.
    expect(arcs[0].center.x - box.minX).toBeCloseTo(30, 9);
    expect(arcs[0].center.y - box.minY).toBeCloseTo(25, 9);
  });
});

describe("the laser SVG, left for a browser", () => {
  it("writes a sheet to the sample directory for Chromium to render (CAM_SCOPE §9)", () => {
    const e = makeEllipse("o", { center: { x: 70, y: 25 }, major: { x: 15, y: 0 }, ratio: 0.5 }, "0");
    const { text } = svgOf([cwRect("plate", 0, 0, 100, 50), makeCircle("bore", { x: 30, y: 25 }, 10, "0"), e], { kerf: 0.2 });
    // @ts-expect-error no @types/node in this app tsconfig
    const dir = (process.env.AMDR_DXF_SAMPLES as string | undefined) || "/tmp/amdr-dxf-samples";
    mkdirSync(dir, { recursive: true });
    writeFileSync(`${dir}/profile-sheet.svg`, text);
    expect(text.startsWith("<?xml")).toBe(true);
  });
});
