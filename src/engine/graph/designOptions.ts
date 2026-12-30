import { curveLength } from "../geometry/along";
import { profileLoop } from "../scene/profile";
import type { Drawing } from "../scene/drawing";
import { evaluateGraph } from "./evaluate";
import { evaluationOrder, type NodeGraph } from "./nodeGraph";
import { nodeTypeOf } from "./nodeTypes";
import { value, type Value } from "./values";

/**
 * Per-drawing parametric Design Options strip (`Option A / B / C`).
 * Snapshots all `number` node values alongside live geometry metrics.
 */

export interface DesignOptionMetrics {
  readonly entities: number;
  readonly curves: number;
  readonly solids: number;
  readonly totalArea: number;
  readonly totalLength: number;
  readonly floorAreaM2: number;
  readonly envelopeAreaM2: number;
  readonly facadeToFloorRatio: number;
  readonly volumeM3: number;
  readonly solarKwhM2: number;
  readonly daylightFactorPct: number;
  readonly embodiedCarbonKg: number;
  readonly maxDeflectionMm: number;
  readonly maxUtilizationPct: number;
  readonly maxTwistMm: number;
  readonly netCutFillM3: number;
  readonly pvYieldMwhYr: number;
  readonly clarityC80Db: number;
}

export type OptimizeMetric =
  | "floorAreaM2"
  | "envelopeAreaM2"
  | "facadeToFloorRatio"
  | "volumeM3"
  | "solarKwhM2"
  | "daylightFactorPct"
  | "embodiedCarbonKg"
  | "maxDeflectionMm"
  | "maxUtilizationPct"
  | "maxTwistMm"
  | "netCutFillM3"
  | "pvYieldMwhYr"
  | "clarityC80Db"
  | "entities"
  | "totalLength";

export type OptimizeMode = "minimize" | "maximize" | "target";

export interface OptimizeGoal {
  readonly metric: OptimizeMetric;
  readonly mode: OptimizeMode;
  readonly target?: number;
  readonly evaluations?: number;
}

export interface DesignOption {
  readonly id: string;
  readonly name: string;
  readonly createdAt: number;
  readonly numberParams: Readonly<Record<string, number>>;
  readonly metrics: DesignOptionMetrics;
}

const MAX_OPTIONS = 6;
const STORAGE_PREFIX = "amdr.graph.designOptions.";

const cache = new WeakMap<object, DesignOption[]>();
const listeners = new Set<() => void>();

function notify(): void {
  for (const fn of [...listeners]) fn();
}

function readStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function loadOptions(drawing: Drawing): DesignOption[] {
  const cached = cache.get(drawing);
  if (cached) return cached;
  const store = readStorage();
  if (!store) {
    cache.set(drawing, []);
    return [];
  }
  try {
    const raw = store.getItem(`${STORAGE_PREFIX}${drawing.id}`);
    if (!raw) {
      cache.set(drawing, []);
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    const list = Array.isArray(parsed)
      ? (parsed as DesignOption[]).filter(
          (o) =>
            o &&
            typeof o.id === "string" &&
            typeof o.name === "string" &&
            o.numberParams &&
            typeof o.numberParams === "object" &&
            o.metrics &&
            typeof o.metrics === "object",
        )
      : [];
    cache.set(drawing, list.slice(0, MAX_OPTIONS));
    return cache.get(drawing)!;
  } catch {
    cache.set(drawing, []);
    return [];
  }
}

function saveOptions(drawing: Drawing, list: DesignOption[]): void {
  const next = list.slice(0, MAX_OPTIONS);
  cache.set(drawing, next);
  const store = readStorage();
  if (store) {
    try {
      store.setItem(`${STORAGE_PREFIX}${drawing.id}`, JSON.stringify(next));
    } catch {
      // Ignore storage quota issues.
    }
  }
  notify();
}

function polygonArea(pts: readonly { x: number; y: number }[]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) * 0.5;
}

function polygonPerimeter(pts: readonly { x: number; y: number }[]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    sum += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return sum;
}

/** Measure live entity, curve, solid, area, envelope, volume, and length metrics for a graph. */
export function computeGraphMetrics(
  graph: NodeGraph,
  opts: {
    readonly layerId: string;
    readonly lookup?: (id: string) => ReturnType<Drawing["get"]>;
    readonly definition?: (id: string) => ReturnType<Drawing["block"]>;
  },
): DesignOptionMetrics {
  let seq = 1;
  const res = evaluateGraph(graph, {
    nextId: () => `opt_${seq++}`,
    layerId: opts.layerId,
    lookup: opts.lookup,
    definition: opts.definition,
  });
  let curves = 0;
  let solids = 0;
  let totalArea = 0;
  let totalLength = 0;
  let floorAreaMm2 = 0;
  let envelopeAreaMm2 = 0;
  let volumeMm3 = 0;

  for (const e of res.entities) {
    if (e.type === "solid") {
      solids++;
      if (e.primitive.kind === "extrusion") {
        const a = polygonArea(e.primitive.loop);
        const perim = polygonPerimeter(e.primitive.loop);
        const h = Math.abs(e.primitive.height);
        totalArea += a;
        floorAreaMm2 += a;
        envelopeAreaMm2 += perim * h + 2 * a;
        volumeMm3 += a * h;
      } else if (e.primitive.kind === "loft" && e.primitive.sections.length >= 2) {
        const secs = e.primitive.sections;
        const baseA = polygonArea(secs[0]!.loop);
        totalArea += baseA;
        floorAreaMm2 += baseA;
        for (let i = 0; i < secs.length - 1; i++) {
          const s0 = secs[i]!;
          const s1 = secs[i + 1]!;
          const dz = Math.abs(s1.z - s0.z);
          const a0 = polygonArea(s0.loop);
          const a1 = polygonArea(s1.loop);
          const pAvg = (polygonPerimeter(s0.loop) + polygonPerimeter(s1.loop)) * 0.5;
          envelopeAreaMm2 += pAvg * dz;
          volumeMm3 += (a0 + a1) * 0.5 * dz;
        }
        envelopeAreaMm2 += baseA + polygonArea(secs[secs.length - 1]!.loop);
      }
      continue;
    }
    const len = curveLength(e);
    if (len !== null && Number.isFinite(len)) {
      curves++;
      totalLength += len;
    }
    const loop = profileLoop(e);
    if (loop && loop.length >= 3) {
      const a = polygonArea(loop);
      totalArea += a;
      floorAreaMm2 += a;
      envelopeAreaMm2 += polygonPerimeter(loop) * 3000;
    }
  }

  const floorAreaM2 = floorAreaMm2 / 1e6;
  const envelopeAreaM2 = envelopeAreaMm2 / 1e6;
  const volumeM3 = volumeMm3 / 1e9;

  let solarSum = 0;
  let solarCount = 0;
  let dfSum = 0;
  let dfCount = 0;
  let carbonExplicit = 0;
  let hasCarbonNode = false;
  let gfaExplicit = 0;
  let maxDeflectionMm = 0;
  let maxUtilizationPct = 0;
  let maxTwistMm = 0;
  let netCutFillM3 = 0;
  let pvYieldMwhYr = 0;
  let clarityC80Db = 0;

  const hasAuxMetricNode = graph.nodes.some(
    (n) =>
      n.type === "solarIrradiance" ||
      n.type === "daylightFactor" ||
      n.type === "embodiedCarbonKg" ||
      n.type === "floorPlateStack" ||
      n.type === "frameAnalyze" ||
      n.type === "planarCheck" ||
      n.type === "gradePad" ||
      n.type === "pvYieldAnnual" ||
      n.type === "acousticRayTrace",
  );
  if (hasAuxMetricNode) {
    const order = evaluationOrder(graph);
    if (order) {
      let envSeq = 1;
      const outMap = new Map<string, Value>();
      for (const node of order) {
        const def = nodeTypeOf(node.type);
        if (!def) continue;
        const inputs: Record<string, Value> = {};
        for (const s of def.inputs) {
          const w = graph.wires.find((x) => x.to.node === node.id && x.to.socket === s.name);
          inputs[s.name] = w
            ? (outMap.get(`${w.from.node}/${w.from.socket}`) ?? value(s.kind, []))
            : value(s.kind, []);
        }
        const r = def.run({
          inputs,
          params: { ...(def.params ?? {}), ...node.params },
          nextId: () => `env_${envSeq++}`,
          layerId: opts.layerId,
          lookup: opts.lookup,
          definition: opts.definition,
        });
        if (r.refusal) break;
        for (const [k, v] of Object.entries(r.outputs ?? {})) {
          outMap.set(`${node.id}/${k}`, v);
        }
        if (node.type === "solarIrradiance") {
          for (const v of (r.outputs?.kwhM2?.items ?? []) as number[]) {
            if (Number.isFinite(v)) {
              solarSum += v;
              solarCount++;
            }
          }
        } else if (node.type === "daylightFactor") {
          for (const v of (r.outputs?.dfPct?.items ?? []) as number[]) {
            if (Number.isFinite(v)) {
              dfSum += v;
              dfCount++;
            }
          }
        } else if (node.type === "embodiedCarbonKg") {
          hasCarbonNode = true;
          for (const v of (r.outputs?.kgCO2e?.items ?? []) as number[]) {
            if (Number.isFinite(v)) carbonExplicit += v;
          }
        } else if (node.type === "floorPlateStack") {
          for (const v of (r.outputs?.gfaM2?.items ?? []) as number[]) {
            if (Number.isFinite(v)) gfaExplicit += v;
          }
        } else if (node.type === "frameAnalyze") {
          for (const v of (r.outputs?.maxDeflectionMm?.items ?? []) as number[]) {
            if (Number.isFinite(v) && v > maxDeflectionMm) maxDeflectionMm = v;
          }
          for (const v of (r.outputs?.maxUtilizationPct?.items ?? []) as number[]) {
            if (Number.isFinite(v) && v > maxUtilizationPct) maxUtilizationPct = v;
          }
        } else if (node.type === "planarCheck") {
          for (const v of (r.outputs?.maxTwistMm?.items ?? []) as number[]) {
            if (Number.isFinite(v) && v > maxTwistMm) maxTwistMm = v;
          }
        } else if (node.type === "gradePad") {
          for (const v of (r.outputs?.netCutFillM3?.items ?? []) as number[]) {
            if (Number.isFinite(v) && v > netCutFillM3) netCutFillM3 = v;
          }
        } else if (node.type === "pvYieldAnnual") {
          for (const v of (r.outputs?.pvYieldMwhYr?.items ?? []) as number[]) {
            if (Number.isFinite(v) && v > pvYieldMwhYr) pvYieldMwhYr = v;
          }
        } else if (node.type === "acousticRayTrace") {
          for (const v of (r.outputs?.clarityC80Db?.items ?? []) as number[]) {
            if (Number.isFinite(v)) clarityC80Db = v;
          }
        }
      }
    }
  }

  const effectiveFloorAreaM2 = Math.max(floorAreaM2, gfaExplicit);
  const effectiveFacadeToFloorRatio =
    effectiveFloorAreaM2 > 1e-6 ? envelopeAreaM2 / effectiveFloorAreaM2 : 0;
  const solarKwhM2 = solarCount > 0 ? Math.round((solarSum / solarCount) * 100) / 100 : 0;
  const daylightFactorPct = dfCount > 0 ? Math.round((dfSum / dfCount) * 100) / 100 : 0;
  const embodiedCarbonKg = hasCarbonNode
    ? Math.round(carbonExplicit * 10) / 10
    : Math.round(volumeM3 * 340 * 10) / 10;

  return {
    entities: res.entities.length,
    curves,
    solids,
    totalArea,
    totalLength,
    floorAreaM2: effectiveFloorAreaM2,
    envelopeAreaM2,
    facadeToFloorRatio: effectiveFacadeToFloorRatio,
    volumeM3,
    solarKwhM2,
    daylightFactorPct,
    embodiedCarbonKg,
    maxDeflectionMm: Math.round(maxDeflectionMm * 100) / 100,
    maxUtilizationPct: Math.round(maxUtilizationPct * 10) / 10,
    maxTwistMm: Math.round(maxTwistMm * 100) / 100,
    netCutFillM3: Math.round(netCutFillM3 * 10) / 10,
    pvYieldMwhYr: Math.round(pvYieldMwhYr * 100) / 100,
    clarityC80Db: Math.round(clarityC80Db * 10) / 10,
  };
}

function csvCell(v: string | number): string {
  const s = typeof v === "number" ? (Number.isInteger(v) ? String(v) : v.toFixed(2)) : v;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Export saved design options as an RFC-4180 CSV table. */
export function formatDesignOptionsCsv(options: readonly DesignOption[]): string {
  const header = [
    "Option",
    "Entities",
    "Curves",
    "Solids",
    "FloorAreaM2",
    "EnvelopeAreaM2",
    "FacadeToFloorRatio",
    "VolumeM3",
    "SolarKwhM2",
    "DaylightFactorPct",
    "EmbodiedCarbonKg",
    "MaxDeflectionMm",
    "MaxUtilizationPct",
  ].join(",");
  const rows = options.map((o) =>
    [
      csvCell(o.name),
      csvCell(o.metrics.entities),
      csvCell(o.metrics.curves),
      csvCell(o.metrics.solids),
      csvCell(o.metrics.floorAreaM2 ?? 0),
      csvCell(o.metrics.envelopeAreaM2 ?? 0),
      csvCell(o.metrics.facadeToFloorRatio ?? 0),
      csvCell(o.metrics.volumeM3 ?? 0),
      csvCell(o.metrics.solarKwhM2 ?? 0),
      csvCell(o.metrics.daylightFactorPct ?? 0),
      csvCell(o.metrics.embodiedCarbonKg ?? 0),
      csvCell(o.metrics.maxDeflectionMm ?? 0),
      csvCell(o.metrics.maxUtilizationPct ?? 0),
    ].join(","),
  );
  return [header, ...rows].join("\n");
}

function halton(index: number, base: number): number {
  let f = 1;
  let r = 0;
  let i = index;
  while (i > 0) {
    f /= base;
    r += f * (i % base);
    i = Math.floor(i / base);
  }
  return r;
}

const HALTON_PRIMES = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37];

function scoreMetric(val: number, goal: OptimizeGoal): number {
  if (!Number.isFinite(val)) return Infinity;
  if (goal.mode === "minimize") return val;
  if (goal.mode === "maximize") return -val;
  return Math.abs(val - (goal.target ?? 0));
}

export interface GoalSeekResult {
  readonly saved: readonly DesignOption[];
  readonly evaluated: number;
  readonly bestScore: number;
}

/**
 * Deterministic quasi-random (Halton) + coordinate-sweep optimizer over unlocked
 * `number` nodes. Never modifies `[locked]` nodes. Saves up to 3 top distinct
 * candidates into the Design Options strip (respecting `MAX_OPTIONS`).
 */
export function runGoalSeekOptimizer(
  drawing: Drawing,
  goal: OptimizeGoal,
): GoalSeekResult {
  const graph = drawing.nodeGraph();
  const freeNodes = graph.nodes.filter(
    (n) => !n.locked && n.type === "number" && typeof n.params.value === "number",
  );
  if (freeNodes.length === 0) {
    return { saved: [], evaluated: 0, bestScore: Infinity };
  }

  const bounds = freeNodes.map((n) => {
    const v = Number(n.params.value ?? 0);
    if (v === 0) return { id: n.id, lo: -100, hi: 100, base: 0 };
    if (v > 0) return { id: n.id, lo: Math.max(1e-3, v * 0.5), hi: v * 1.5, base: v };
    return { id: n.id, lo: v * 1.5, hi: v * 0.5, base: v };
  });

  const evalOpts = {
    layerId: drawing.activeLayer,
    lookup: (id: string) => drawing.get(id),
    definition: (id: string) => drawing.block(id),
  };

  interface Candidate {
    readonly params: Record<string, number>;
    readonly metrics: DesignOptionMetrics;
    readonly score: number;
  }

  const evalCandidate = (params: Record<string, number>): Candidate | null => {
    const candidateGraph: NodeGraph = {
      nodes: graph.nodes.map((n) => {
        if (n.locked || n.type !== "number") return n;
        const v = params[n.id];
        return typeof v === "number" ? { ...n, params: { ...n.params, value: v } } : n;
      }),
      wires: graph.wires,
    };
    const metrics = computeGraphMetrics(candidateGraph, evalOpts);
    if (metrics.entities === 0) return null;
    const rawVal = Number(metrics[goal.metric] ?? 0);
    const score = scoreMetric(rawVal, goal);
    if (!Number.isFinite(score)) return null;
    return { params, metrics, score };
  };

  const candidates: Candidate[] = [];
  let evaluated = 0;

  const baseParams: Record<string, number> = {};
  for (const b of bounds) baseParams[b.id] = b.base;
  const baseCand = evalCandidate(baseParams);
  evaluated++;
  if (baseCand) candidates.push(baseCand);

  const count = Math.max(8, Math.min(120, Math.round(goal.evaluations ?? 48)));
  for (let i = 1; i <= count; i++) {
    const params: Record<string, number> = {};
    for (let d = 0; d < bounds.length; d++) {
      const b = bounds[d]!;
      const prime = HALTON_PRIMES[d % HALTON_PRIMES.length]!;
      const u = halton(i + d * 7, prime);
      const raw = b.lo + u * (b.hi - b.lo);
      params[b.id] = Math.round(raw * 100) / 100;
    }
    const c = evalCandidate(params);
    evaluated++;
    if (c) candidates.push(c);
  }

  // Coordinate sweep around the best Halton sample.
  candidates.sort((a, b) => a.score - b.score);
  const bestSeed = candidates[0];
  if (bestSeed) {
    for (const b of bounds) {
      const span = (b.hi - b.lo) * 0.15;
      for (const dir of [-1, 1]) {
        const nextVal = Math.max(b.lo, Math.min(b.hi, bestSeed.params[b.id]! + dir * span));
        const params = { ...bestSeed.params, [b.id]: Math.round(nextVal * 100) / 100 };
        const c = evalCandidate(params);
        evaluated++;
        if (c) candidates.push(c);
      }
    }
  }

  candidates.sort((a, b) => a.score - b.score);
  const distinct: Candidate[] = [];
  for (const c of candidates) {
    const tooClose = distinct.some((kept) => {
      let dist = 0;
      for (const b of bounds) {
        const range = Math.max(1e-6, b.hi - b.lo);
        dist += Math.abs((c.params[b.id] ?? 0) - (kept.params[b.id] ?? 0)) / range;
      }
      return dist / bounds.length < 0.05;
    });
    if (!tooClose) distinct.push(c);
    if (distinct.length >= 3) break;
  }

  const existing = loadOptions(drawing);
  const slots = Math.max(0, MAX_OPTIONS - existing.length);
  const toSave = distinct.slice(0, slots);
  const saved: DesignOption[] = [];
  const nextList = [...existing];
  for (let i = 0; i < toSave.length; i++) {
    const cand = toSave[i]!;
    const fullParams: Record<string, number> = {};
    for (const n of graph.nodes) {
      if (n.type === "number" && typeof n.params.value === "number") {
        fullParams[n.id] = n.locked ? n.params.value : (cand.params[n.id] ?? n.params.value);
      }
    }
    const opt: DesignOption = {
      id: `opt-gs-${Date.now().toString(36)}-${i}`,
      name: ["Opt", String(i + 1)].join(" "),
      createdAt: Date.now() + i,
      numberParams: fullParams,
      metrics: cand.metrics,
    };
    saved.push(opt);
    nextList.push(opt);
  }
  if (saved.length > 0) saveOptions(drawing, nextList);

  return {
    saved,
    evaluated,
    bestScore: distinct[0]?.score ?? Infinity,
  };
}

export function listDesignOptions(drawing: Drawing): readonly DesignOption[] {
  return loadOptions(drawing);
}

/** Capture current `number` node params and evaluated metrics as a named option. */
export function snapshotDesignOption(drawing: Drawing, name?: string): DesignOption | null {
  const existing = loadOptions(drawing);
  if (existing.length >= MAX_OPTIONS) return null;
  const graph = drawing.nodeGraph();
  const numberParams: Record<string, number> = {};
  for (const n of graph.nodes) {
    if (n.type === "number" && typeof n.params.value === "number") {
      numberParams[n.id] = n.params.value;
    }
  }
  const metrics = computeGraphMetrics(graph, {
    layerId: drawing.activeLayer,
    lookup: (id) => drawing.get(id),
    definition: (id) => drawing.block(id),
  });
  const letter = String.fromCharCode(65 + existing.length);
  const option: DesignOption = {
    id: `opt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    name: name?.trim() || `Option ${letter}`,
    createdAt: Date.now(),
    numberParams,
    metrics,
  };
  saveOptions(drawing, [...existing, option]);
  return option;
}

/** Apply an option's stored `number` values onto a graph, leaving `[locked]` nodes intact. */
export function applyDesignOptionGraph(graph: NodeGraph, option: DesignOption): NodeGraph {
  return {
    nodes: graph.nodes.map((n) => {
      if (n.locked || n.type !== "number") return n;
      const val = option.numberParams[n.id];
      if (typeof val !== "number" || !Number.isFinite(val)) return n;
      return { ...n, params: { ...n.params, value: val } };
    }),
    wires: graph.wires,
  };
}

export function deleteDesignOption(drawing: Drawing, id: string): void {
  const existing = loadOptions(drawing);
  const next = existing.filter((o) => o.id !== id);
  if (next.length === existing.length) return;
  saveOptions(drawing, next);
}

export function onDesignOptionsChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export interface ParetoAxisGoal {
  readonly metric: OptimizeMetric;
  readonly mode: "minimize" | "maximize";
}

export interface ParetoCandidate {
  readonly id: string;
  readonly params: Readonly<Record<string, number>>;
  readonly metrics: DesignOptionMetrics;
  readonly x: number;
  readonly y: number;
  readonly paretoOptimal: boolean;
}

export interface ParetoExploreResult {
  readonly points: readonly ParetoCandidate[];
  readonly frontier: readonly ParetoCandidate[];
  readonly evaluated: number;
}

function isBetterOrEqual(a: number, b: number, mode: "minimize" | "maximize"): boolean {
  return mode === "minimize" ? a <= b + 1e-9 : a >= b - 1e-9;
}

function isStrictlyBetter(a: number, b: number, mode: "minimize" | "maximize"): boolean {
  return mode === "minimize" ? a < b - 1e-9 : a > b + 1e-9;
}

/**
 * Multi-objective deterministic Halton Pareto explorer over unlocked `number` nodes.
 * Computes non-dominated frontier points across `(xGoal, yGoal)` with optional
 * structural utilization ceiling (`maxUtilizationLimitPct`).
 */
export function runParetoExplorer(
  drawing: Drawing,
  opts: {
    readonly xGoal: ParetoAxisGoal;
    readonly yGoal: ParetoAxisGoal;
    readonly evaluations?: number;
    readonly maxUtilizationLimitPct?: number;
  },
): ParetoExploreResult {
  const graph = drawing.nodeGraph();
  const freeNodes = graph.nodes.filter(
    (n) => !n.locked && n.type === "number" && typeof n.params.value === "number",
  );
  if (freeNodes.length === 0) {
    return { points: [], frontier: [], evaluated: 0 };
  }

  const bounds = freeNodes.map((n) => {
    const v = Number(n.params.value ?? 0);
    if (v === 0) return { id: n.id, lo: -100, hi: 100, base: 0 };
    if (v > 0) return { id: n.id, lo: Math.max(1e-3, v * 0.5), hi: v * 1.5, base: v };
    return { id: n.id, lo: v * 1.5, hi: v * 0.5, base: v };
  });

  const evalOpts = {
    layerId: drawing.activeLayer,
    lookup: (id: string) => drawing.get(id),
    definition: (id: string) => drawing.block(id),
  };

  const raw: { params: Record<string, number>; metrics: DesignOptionMetrics; x: number; y: number }[] = [];
  let evaluated = 0;

  const evalOne = (params: Record<string, number>) => {
    const candidateGraph: NodeGraph = {
      nodes: graph.nodes.map((n) => {
        if (n.locked || n.type !== "number") return n;
        const v = params[n.id];
        return typeof v === "number" ? { ...n, params: { ...n.params, value: v } } : n;
      }),
      wires: graph.wires,
    };
    const metrics = computeGraphMetrics(candidateGraph, evalOpts);
    evaluated++;
    if (metrics.entities === 0) return;
    if (
      typeof opts.maxUtilizationLimitPct === "number" &&
      opts.maxUtilizationLimitPct > 0 &&
      metrics.maxUtilizationPct > opts.maxUtilizationLimitPct
    ) {
      return;
    }
    const x = Number(metrics[opts.xGoal.metric] ?? 0);
    const y = Number(metrics[opts.yGoal.metric] ?? 0);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const fullParams: Record<string, number> = {};
    for (const n of graph.nodes) {
      if (n.type === "number" && typeof n.params.value === "number") {
        fullParams[n.id] = n.locked ? n.params.value : (params[n.id] ?? n.params.value);
      }
    }
    raw.push({ params: fullParams, metrics, x, y });
  };

  const baseParams: Record<string, number> = {};
  for (const b of bounds) baseParams[b.id] = b.base;
  evalOne(baseParams);

  const count = Math.max(8, Math.min(100, Math.round(opts.evaluations ?? 42)));
  for (let i = 1; i <= count; i++) {
    const params: Record<string, number> = {};
    for (let d = 0; d < bounds.length; d++) {
      const b = bounds[d]!;
      const prime = HALTON_PRIMES[d % HALTON_PRIMES.length]!;
      const u = halton(i + d * 7, prime);
      params[b.id] = Math.round((b.lo + u * (b.hi - b.lo)) * 100) / 100;
    }
    evalOne(params);
  }

  const points: ParetoCandidate[] = raw.map((a, i) => {
    let dominated = false;
    for (let j = 0; j < raw.length; j++) {
      if (i === j) continue;
      const b = raw[j]!;
      const bxBetterEq = isBetterOrEqual(b.x, a.x, opts.xGoal.mode);
      const byBetterEq = isBetterOrEqual(b.y, a.y, opts.yGoal.mode);
      const strictly =
        isStrictlyBetter(b.x, a.x, opts.xGoal.mode) ||
        isStrictlyBetter(b.y, a.y, opts.yGoal.mode);
      if (bxBetterEq && byBetterEq && strictly) {
        dominated = true;
        break;
      }
    }
    return {
      id: `pareto-${i}`,
      params: a.params,
      metrics: a.metrics,
      x: a.x,
      y: a.y,
      paretoOptimal: !dominated,
    };
  });

  const frontier = points
    .filter((p) => p.paretoOptimal)
    .sort((a, b) => a.x - b.x || a.y - b.y);

  return { points, frontier, evaluated };
}

/** Save a Pareto candidate into the Design Options strip (respecting `MAX_OPTIONS`). */
export function saveParetoCandidateAsOption(
  drawing: Drawing,
  candidate: ParetoCandidate,
  name?: string,
): DesignOption | null {
  const existing = loadOptions(drawing);
  if (existing.length >= MAX_OPTIONS) return null;
  const opt: DesignOption = {
    id: `opt-pf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    name: name?.trim() || ["Pareto", String(existing.length + 1)].join(" "),
    createdAt: Date.now(),
    numberParams: { ...candidate.params },
    metrics: candidate.metrics,
  };
  saveOptions(drawing, [...existing, opt]);
  return opt;
}
