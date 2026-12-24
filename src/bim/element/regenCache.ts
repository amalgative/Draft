/**
 * Incremental dirty-level BIM regeneration cache.
 * Preserves byte-identical output to `regenerate(model, view)` while skipping
 * geometry recomputation for unchanged levels on single-level edits.
 */

import type { Entity } from "../../engine/scene/entity";
import type { Element } from "./element";
import type { Issue } from "./issue";
import type { Junction } from "./join/junctions";
import type { ElementModel } from "./model";
import { elementOfEmitted, regenerate, type RegenResult, type RegenView } from "./solve";

export interface IncrementalRegenStats {
  readonly totalLevels: number;
  readonly reusedLevels: number;
  readonly recomputedLevels: number;
  readonly fullFallback: boolean;
}

export interface RegenCacheTelemetry {
  readonly hits: number;
  readonly misses: number;
  readonly lastDurationMs: number;
  readonly elementCount: number;
}

export interface CachedRegenResult extends RegenResult {
  readonly stats: IncrementalRegenStats;
}

const CROSS_LEVEL_CATEGORIES = new Set([
  "stair",
  "ramp",
  "railing",
  "brace",
  "roof",
  "roofTrim",
]);

function stableJson(value: unknown): string {
  if (value === null || value === undefined || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return "[" + value.map(stableJson).join(",") + "]";
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + stableJson(obj[k])).join(",") + "}";
}

function hashString(input: string): string {
  let h1 = 2166136261;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 16777619);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 2246822507);
  }
  return [(h1 >>> 0).toString(16), (h2 >>> 0).toString(16), String(input.length)].join("-");
}

function elementFingerprint(el: Element): string {
  return stableJson({
    id: el.id,
    category: el.category,
    typeId: el.typeId,
    level: el.level,
    host: el.host,
    location: el.location ?? null,
    parameters: el.parameters,
  });
}

function isCrossLevelElement(el: Element): boolean {
  if (CROSS_LEVEL_CATEGORIES.has(el.category)) return true;
  if (el.category === "column") {
    const topLevel = el.parameters.topLevel;
    return typeof topLevel === "string" && topLevel.length > 0 && topLevel !== el.level;
  }
  if (el.category === "opening" && el.parameters.shaft === true) return true;
  return false;
}

function viewFingerprint(view?: RegenView): string {
  if (!view) return "0";
  return stableJson({
    detailLevel: view.detailLevel,
    scale: view.scale,
    pocheStyle: view.pocheStyle ?? "none",
    roomColorScheme: view.roomColorScheme ?? "none",
    visible: [...view.visible].sort(),
    cutRoles: view.cutRoles
      ? [...view.cutRoles.entries()].sort(([a], [b]) => a.localeCompare(b))
      : null,
  });
}

function globalFingerprint(model: ElementModel, view?: RegenView): string {
  const levels = model.levels().map((l) => stableJson(l));
  const grids = model.grids().map((g) => stableJson(g));
  const types = model.types().map((t) => stableJson(t));
  const crossLevel = [...model.elements()]
    .filter(isCrossLevelElement)
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(elementFingerprint);
  return hashString(
    stableJson({
      levels,
      grids,
      types,
      crossLevel,
      joinOverrides: model.allJoinOverrides(),
      project: model.project,
      view: viewFingerprint(view),
    }),
  );
}

interface LevelBucket {
  readonly fingerprint: string;
  readonly elementIds: Set<string>;
  readonly entities: Entity[];
  readonly issues: Issue[];
  readonly reports: { elementId: string; reason: string }[];
}

export class BimRegenCache {
  private lastGlobalHash: string | null = null;
  private levelBuckets = new Map<string, LevelBucket>();
  private sharedEntities: Entity[] = [];
  private sharedIssues: Issue[] = [];
  private sharedReports: { elementId: string; reason: string }[] = [];
  private lastJunctions: Junction[] = [];
  private hits = 0;
  private misses = 0;
  private lastDurationMs = 0;
  private lastElementCount = 0;

  telemetry(): RegenCacheTelemetry {
    return {
      hits: this.hits,
      misses: this.misses,
      lastDurationMs: this.lastDurationMs,
      elementCount: this.lastElementCount,
    };
  }

  clear(): void {
    this.lastGlobalHash = null;
    this.levelBuckets.clear();
    this.sharedEntities = [];
    this.sharedIssues = [];
    this.sharedReports = [];
    this.lastJunctions = [];
    this.hits = 0;
    this.misses = 0;
    this.lastDurationMs = 0;
    this.lastElementCount = 0;
  }

  regenerateWithCache(model: ElementModel, view?: RegenView): CachedRegenResult {
    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    this.lastElementCount = model.elements().length;
    const gHash = globalFingerprint(model, view);
    const levels = model.levels();
    const levelIds = levels.map((l) => l.id);

    // Group all elements by level and compute per-level hashes
    const elsByLevel = new Map<string, Element[]>();
    const elLevel = new Map<string, string>();
    for (const lid of levelIds) elsByLevel.set(lid, []);
    for (const el of model.elements()) {
      elLevel.set(el.id, el.level);
      let list = elsByLevel.get(el.level);
      if (!list) {
        list = [];
        elsByLevel.set(el.level, list);
      }
      list.push(el);
    }

    const levelHashes = new Map<string, string>();
    for (const [lid, list] of elsByLevel) {
      const sorted = [...list].sort((a, b) => a.id.localeCompare(b.id));
      levelHashes.set(lid, hashString(sorted.map(elementFingerprint).join("\n")));
    }

    // Cold cache or global/view/cross-level change -> full solve & re-bucket
    if (this.lastGlobalHash !== gHash || this.levelBuckets.size === 0) {
      const full = regenerate(model, view);
      this.storeFull(elsByLevel, elLevel, levelHashes, gHash, full);
      this.misses += 1;
      this.lastDurationMs = (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0;
      return {
        ...full,
        stats: {
          totalLevels: levelIds.length,
          reusedLevels: 0,
          recomputedLevels: levelIds.length,
          fullFallback: true,
        },
      };
    }

    const dirtyLevels: string[] = [];
    const cleanLevels: string[] = [];
    for (const lid of levelIds) {
      const prev = this.levelBuckets.get(lid);
      if (!prev || prev.fingerprint !== levelHashes.get(lid)) {
        dirtyLevels.push(lid);
      } else {
        cleanLevels.push(lid);
      }
    }

    if (dirtyLevels.length === 0) {
      this.hits += 1;
      this.lastDurationMs = (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0;
      return this.assemble(levelIds, 0, levelIds.length, false);
    }

    // If a dirty level contains a cross-level element, fall back cleanly
    for (const lid of dirtyLevels) {
      const els = elsByLevel.get(lid) ?? [];
      if (els.some(isCrossLevelElement)) {
        const full = regenerate(model, view);
        this.storeFull(elsByLevel, elLevel, levelHashes, gHash, full);
        this.misses += 1;
        this.lastDurationMs = (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0;
        return {
          ...full,
          stats: {
            totalLevels: levelIds.length,
            reusedLevels: 0,
            recomputedLevels: levelIds.length,
            fullFallback: true,
          },
        };
      }
    }

    // Recompute only the dirty levels
    for (const lid of dirtyLevels) {
      const els = elsByLevel.get(lid) ?? [];
      const idSet = new Set(els.map((e) => e.id));
      const allowedVisible = view
        ? new Set([...view.visible].filter((id) => idSet.has(id)))
        : idSet;
      const partial = regenerate(model, {
        detailLevel: view?.detailLevel ?? "fine",
        scale: view?.scale ?? 100,
        visible: allowedVisible,
        cutRoles: view?.cutRoles,
        pocheStyle: view?.pocheStyle,
        roomColorScheme: view?.roomColorScheme,
      });
      const entities = partial.entities.filter((e) => {
        const owner = elementOfEmitted(e);
        return owner !== null && idSet.has(owner);
      });
      const issues = partial.issues.filter(
        (iss) => iss.subject !== null && idSet.has(iss.subject),
      );
      const reports = partial.reports.filter((r) => idSet.has(r.elementId));
      this.levelBuckets.set(lid, {
        fingerprint: levelHashes.get(lid)!,
        elementIds: idSet,
        entities,
        issues,
        reports,
      });
    }

    // Drop buckets for deleted levels
    const liveSet = new Set(levelIds);
    for (const lid of [...this.levelBuckets.keys()]) {
      if (!liveSet.has(lid)) this.levelBuckets.delete(lid);
    }

    if (cleanLevels.length > 0) this.hits += 1;
    else this.misses += 1;
    this.lastDurationMs = (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0;
    return this.assemble(levelIds, dirtyLevels.length, cleanLevels.length, false);
  }

  private storeFull(
    elsByLevel: Map<string, Element[]>,
    elLevel: Map<string, string>,
    levelHashes: Map<string, string>,
    gHash: string,
    full: RegenResult,
  ): void {
    this.lastGlobalHash = gHash;
    this.levelBuckets.clear();
    const bucketEnts = new Map<string, Entity[]>();
    const bucketIssues = new Map<string, Issue[]>();
    const bucketReports = new Map<string, { elementId: string; reason: string }[]>();
    for (const lid of elsByLevel.keys()) {
      bucketEnts.set(lid, []);
      bucketIssues.set(lid, []);
      bucketReports.set(lid, []);
    }
    this.sharedEntities = [];
    this.sharedIssues = [];
    this.sharedReports = [];
    this.lastJunctions = [...full.junctions];

    for (const ent of full.entities) {
      const owner = elementOfEmitted(ent);
      const lid = owner ? elLevel.get(owner) : undefined;
      if (lid && bucketEnts.has(lid)) bucketEnts.get(lid)!.push(ent);
      else this.sharedEntities.push(ent);
    }
    for (const iss of full.issues) {
      const lid = iss.subject !== null ? elLevel.get(iss.subject) : undefined;
      if (lid && bucketIssues.has(lid)) bucketIssues.get(lid)!.push(iss);
      else this.sharedIssues.push(iss);
    }
    for (const rep of full.reports) {
      const lid = elLevel.get(rep.elementId);
      if (lid && bucketReports.has(lid)) bucketReports.get(lid)!.push(rep);
      else this.sharedReports.push(rep);
    }

    for (const [lid, els] of elsByLevel) {
      this.levelBuckets.set(lid, {
        fingerprint: levelHashes.get(lid) ?? "",
        elementIds: new Set(els.map((e) => e.id)),
        entities: bucketEnts.get(lid) ?? [],
        issues: bucketIssues.get(lid) ?? [],
        reports: bucketReports.get(lid) ?? [],
      });
    }
  }

  private assemble(
    levelIds: readonly string[],
    recomputedLevels: number,
    reusedLevels: number,
    fullFallback: boolean,
  ): CachedRegenResult {
    const entities: Entity[] = [...this.sharedEntities];
    const issues: Issue[] = [...this.sharedIssues];
    const reports: { elementId: string; reason: string }[] = [...this.sharedReports];
    for (const lid of levelIds) {
      const b = this.levelBuckets.get(lid);
      if (!b) continue;
      entities.push(...b.entities);
      issues.push(...b.issues);
      reports.push(...b.reports);
    }
    return {
      entities,
      issues,
      reports,
      junctions: this.lastJunctions,
      stats: {
        totalLevels: levelIds.length,
        reusedLevels,
        recomputedLevels,
        fullFallback,
      },
    };
  }
}
