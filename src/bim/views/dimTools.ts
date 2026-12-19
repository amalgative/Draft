import type { Category } from "../element/category";
import type { ElementModel } from "../element/model";
import { hostedOpenings } from "../element/opening";
import { resolveView } from "./query";
import { viewRefusal, type View } from "./view";
import type { Dimension, ElementReference, Tag } from "./annotation";

function lineVector(a: { x: number; y: number }, b: { x: number; y: number }) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  return len > 1e-6 ? { ux: dx / len, uy: dy / len, len } : null;
}

function refWallOrGridId(ref: ElementReference): string | null {
  return "elementId" in ref ? ref.elementId : ref.gridId;
}

/**
 * Create a contiguous chain of dimensions along a wall, measuring start -> each hosted
 * opening centre (sorted by distance) -> end.
 */
export function createWallOpeningChain(
  model: ElementModel,
  viewId: string,
  wallId: string,
  offsetMm = 12,
): Dimension[] {
  const wall = model.element(wallId);
  if (!wall || wall.category !== "wall" || wall.location?.kind !== "line") return [];
  const { start, end } = wall.location;
  const wallLen = Math.hypot(end.x - start.x, end.y - start.y);
  if (wallLen <= 1e-6) return [];

  const openings = hostedOpenings(model, wallId)
    .map((op) => {
      const raw = op.parameters["distance"];
      const along = typeof raw === "number" && Number.isFinite(raw) ? raw : wallLen / 2;
      return { id: op.id, along };
    })
    .sort((a, b) => a.along - b.along || a.id.localeCompare(b.id));

  const refs: ElementReference[] = [
    { elementId: wallId, at: "start" },
    ...openings.map((o): ElementReference => ({ elementId: o.id, at: "centre" })),
    { elementId: wallId, at: "end" },
  ];

  const chainId = model.mint();
  const created: Dimension[] = [];
  for (let i = 0; i < refs.length - 1; i++) {
    const dim: Dimension = {
      kind: "dimension",
      id: model.mint(),
      viewId,
      from: refs[i]!,
      to: refs[i + 1]!,
      offsetMm,
      chainId,
    };
    model.addAnnotation(dim);
    created.push(dim);
  }
  return created;
}

/**
 * Create a clear face-to-face dimension between two parallel line walls.
 */
export function createWallFaceDimension(
  model: ElementModel,
  viewId: string,
  wallAId: string,
  wallBId: string,
  offsetMm = 10,
): Dimension | null {
  const wallA = model.element(wallAId);
  const wallB = model.element(wallBId);
  if (!wallA || !wallB || wallA.id === wallB.id) return null;
  if (wallA.category !== "wall" || wallB.category !== "wall") return null;
  if (wallA.location?.kind !== "line" || wallB.location?.kind !== "line") return null;

  const vA = lineVector(wallA.location.start, wallA.location.end);
  const vB = lineVector(wallB.location.start, wallB.location.end);
  if (!vA || !vB) return null;
  const dot = vA.ux * vB.ux + vA.uy * vB.uy;
  if (Math.abs(dot) < 0.95) return null;

  const midA = {
    x: (wallA.location.start.x + wallA.location.end.x) / 2,
    y: (wallA.location.start.y + wallA.location.end.y) / 2,
  };
  const midB = {
    x: (wallB.location.start.x + wallB.location.end.x) / 2,
    y: (wallB.location.start.y + wallB.location.end.y) / 2,
  };
  const nAx = -vA.uy;
  const nAy = vA.ux;
  const sideA = (midB.x - midA.x) * nAx + (midB.y - midA.y) * nAy;
  const fromAt: "faceLeft" | "faceRight" = sideA >= 0 ? "faceLeft" : "faceRight";

  const nBx = -vB.uy;
  const nBy = vB.ux;
  const sideB = (midA.x - midB.x) * nBx + (midA.y - midB.y) * nBy;
  const toAt: "faceLeft" | "faceRight" = sideB >= 0 ? "faceLeft" : "faceRight";

  const dim: Dimension = {
    kind: "dimension",
    id: model.mint(),
    viewId,
    from: { elementId: wallAId, at: fromAt },
    to: { elementId: wallBId, at: toAt },
    offsetMm,
  };
  model.addAnnotation(dim);
  return dim;
}

/**
 * Group parallel structural grids and create grid-to-grid dimension chains for each group.
 */
export function createGridChain(
  model: ElementModel,
  viewId: string,
  offsetMm = 14,
): Dimension[] {
  const grids = model.grids();
  if (grids.length < 2) return [];

  const groups: { ux: number; uy: number; items: typeof grids }[] = [];
  for (const g of grids) {
    const v = lineVector(g.start, g.end);
    if (!v) continue;
    const match = groups.find((grp) => Math.abs(grp.ux * v.ux + grp.uy * v.uy) > 0.95);
    if (match) match.items.push(g);
    else groups.push({ ux: v.ux, uy: v.uy, items: [g] });
  }

  const created: Dimension[] = [];
  for (const grp of groups) {
    if (grp.items.length < 2) continue;
    const nx = -grp.uy;
    const ny = grp.ux;
    grp.items.sort((a, b) => {
      const pa = ((a.start.x + a.end.x) / 2) * nx + ((a.start.y + a.end.y) / 2) * ny;
      const pb = ((b.start.x + b.end.x) / 2) * nx + ((b.start.y + b.end.y) / 2) * ny;
      return pa - pb || a.name.localeCompare(b.name);
    });
    const chainId = model.mint();
    for (let i = 0; i < grp.items.length - 1; i++) {
      const dim: Dimension = {
        kind: "dimension",
        id: model.mint(),
        viewId,
        from: { gridId: grp.items[i]!.id, at: "mid" },
        to: { gridId: grp.items[i + 1]!.id, at: "mid" },
        offsetMm,
        chainId,
      };
      model.addAnnotation(dim);
      created.push(dim);
    }
  }
  return created;
}

/**
 * Equalize a dimension chain (`EQ`): evenly spaces hosted openings along their host wall
 * or intermediate parallel walls between the chain's outer anchors, and marks every dimension
 * in the chain `equalize = true`.
 */
export function equalizeChain(
  model: ElementModel,
  viewId: string,
  chainId: string,
): { updated: number; equalized: boolean; refusal?: string } {
  const dims = model
    .annotations(viewId)
    .filter((a): a is Dimension => a.kind === "dimension" && a.chainId === chainId);
  if (dims.length < 2) {
    return { updated: 0, equalized: false, refusal: "need_chain" };
  }

  // Reconstruct ordered unique reference sequence
  const refs: ElementReference[] = [];
  for (const d of dims) {
    if (!refs.length) refs.push(d.from);
    refs.push(d.to);
  }
  const interior = refs.slice(1, -1);
  const firstRef = refs[0]!;
  const lastRef = refs[refs.length - 1]!;

  let updated = 0;

  // Case A: hosted openings on the same wall
  if (
    "elementId" in firstRef &&
    "elementId" in lastRef &&
    firstRef.elementId === lastRef.elementId
  ) {
    const wall = model.element(firstRef.elementId);
    if (wall && wall.category === "wall" && wall.location?.kind === "line") {
      const wallLen = Math.hypot(
        wall.location.end.x - wall.location.start.x,
        wall.location.end.y - wall.location.start.y,
      );
      const openings = interior
        .map((r) => ("elementId" in r ? model.element(r.elementId) : undefined))
        .filter((e) => e && e.host.kind === "element" && e.host.id === wall.id);
      if (openings.length === interior.length && openings.length > 0 && wallLen > 1e-6) {
        const step = wallLen / (openings.length + 1);
        openings.forEach((op, idx) => {
          op!.parameters["distance"] = step * (idx + 1);
          updated++;
        });
        for (const d of dims) d.equalize = true;
        return { updated, equalized: true };
      }
    }
  }

  // Case B: parallel walls along a common normal
  const wallRefs = refs
    .map((r) => ("elementId" in r ? model.element(r.elementId) : undefined))
    .filter((e) => e && e.category === "wall" && e.location?.kind === "line");
  if (wallRefs.length === refs.length && wallRefs.length >= 3) {
    const first = wallRefs[0]!;
    const last = wallRefs[wallRefs.length - 1]!;
    const fLoc = first.location as { kind: "line"; start: { x: number; y: number }; end: { x: number; y: number } };
    const lLoc = last.location as { kind: "line"; start: { x: number; y: number }; end: { x: number; y: number } };
    const v = lineVector(fLoc.start, fLoc.end);
    if (v) {
      const nx = -v.uy;
      const ny = v.ux;
      const proj = (p: { x: number; y: number }) => p.x * nx + p.y * ny;
      const p0 = (proj(fLoc.start) + proj(fLoc.end)) / 2;
      const pN = (proj(lLoc.start) + proj(lLoc.end)) / 2;
      const step = (pN - p0) / (wallRefs.length - 1);
      for (let i = 1; i < wallRefs.length - 1; i++) {
        const w = wallRefs[i]!;
        const loc = w.location as { kind: "line"; start: { x: number; y: number }; end: { x: number; y: number } };
        const cur = (proj(loc.start) + proj(loc.end)) / 2;
        const delta = p0 + step * i - cur;
        w.location = {
          kind: "line",
          start: { x: loc.start.x + nx * delta, y: loc.start.y + ny * delta },
          end: { x: loc.end.x + nx * delta, y: loc.end.y + ny * delta },
        };
        updated++;
      }
      for (const d of dims) d.equalize = true;
      return { updated, equalized: true };
    }
  }

  // Fallback: mark equalize flag only when chain references cannot be redistributed
  void refWallOrGridId;
  return { updated: 0, equalized: false, refusal: "invalid_chain" };
}

const DEFAULT_TAG_CATEGORIES: readonly Category[] = [
  "door",
  "window",
  "room",
  "wall",
  "column",
  "beam",
];

const MARK_PREFIX: Partial<Record<Category, string>> = {
  door: "D",
  window: "W",
  wall: "WL",
  column: "C",
  beam: "B",
  room: "RM",
};

/**
 * Automatically tag untagged visible elements in a view with shaped category tags, assigning
 * deterministic sequential marks (`D1`, `W1`, `C1`, ...) when an element lacks a mark.
 */
export function tagAllInView(
  model: ElementModel,
  view: View,
  categories: readonly Category[] = DEFAULT_TAG_CATEGORIES,
): { created: Tag[]; skipped: number } {
  const contents = resolveView(model, view, model.filters(), viewRefusal(view));
  if (contents.refusal) return { created: [], skipped: 0 };

  const allowed = new Set<Category>(categories);
  const existing = new Set<string>(
    model
      .annotations(view.id)
      .filter((a): a is Tag => a.kind === "tag" && (a.parameter === "mark" || a.parameter === "name"))
      .map((t) => t.elementId),
  );

  const counters = new Map<Category, number>();
  const created: Tag[] = [];
  let skipped = 0;

  for (const el of contents.elements) {
    if (!allowed.has(el.category)) continue;
    if (existing.has(el.id)) {
      skipped++;
      continue;
    }

    const parameter = el.category === "room" ? "name" : "mark";
    const instVal = el.parameters[parameter];
    const typeVal = model.type(el.typeId)?.values[parameter];
    const hasValue =
      (instVal !== undefined && instVal !== null && String(instVal).trim().length > 0) ||
      (typeVal !== undefined && typeVal !== null && String(typeVal).trim().length > 0);
    if (!hasValue && parameter === "mark") {
      const next = (counters.get(el.category) ?? 0) + 1;
      counters.set(el.category, next);
      el.parameters["mark"] = `${MARK_PREFIX[el.category] ?? "E"}${next}`;
    } else if (!hasValue && parameter === "name") {
      const next = (counters.get(el.category) ?? 0) + 1;
      counters.set(el.category, next);
      el.parameters["name"] = `${MARK_PREFIX[el.category] ?? "RM"}${next}`;
    }

    const offsetMm =
      el.category === "room" || el.category === "column"
        ? { x: 0, y: 0 }
        : { x: 0, y: 6 };

    const tag: Tag = {
      kind: "tag",
      id: model.mint(),
      viewId: view.id,
      elementId: el.id,
      parameter,
      offsetMm,
      shape: "auto",
    };
    model.addAnnotation(tag);
    existing.add(el.id);
    created.push(tag);
  }

  return { created, skipped };
}
