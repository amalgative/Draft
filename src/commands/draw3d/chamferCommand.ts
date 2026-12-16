import type { CommandContext, CommandDef } from "../types";
import type { Entity, SolidEntity } from "../../engine/scene/entity";
import { solidEdgesOf } from "../../engine/scene/entity";
import type { Point3 } from "../../engine/scene/solid";
import {
  chamferFaceSet,
  chamferPlan,
  chamferSolidMesh,
  chamferTopology,
  edgeAtPoint,
  edgeInWorld,
  edgesOfChamferFace,
  faceOutlineInWorld,
  facesOfChamferEdge,
  kernelChamfersRoundEdges,
  type ChamferRefusal,
  type ChamferTopology,
} from "../../engine/scene/chamfer";
import { bevelSolidMesh, detectSharpEdges } from "../../engine/scene/meshBevel";
import { solidTopology } from "../../engine/render3d/subobject";
import { constructionElevation, worldPoint } from "../../engine/scene/ucs";
import { setSubobjectSelection, subobjectSelection } from "../../engine/render3d/subobjectSelection";
import type { GhostBuffer } from "../ghost";
import { chamferDistances, setChamferDistances } from "../modify/filletCommands";
import { fmtLen } from "../format";
import { t, tPlural } from "../../i18n/t";
import { solidKindName } from "./solidKindName";

/**
 * CHAMFER on a solid — spec.md §16.13, through the geometry kernel's
 * `chamferMesh` (approved for building 2026-10-03).
 *
 * ⚠⚠ **A command of its own, `draw3d.chamfer`, beside 2D CHAMFER — because that
 * is what FILLET does.** `modify.fillet` rounds a 2D corner and `draw3d.fillet`
 * rounds a solid; neither routes into the other. CHAMFER mirrors it: `CHAMFER`
 * (`modify.chamfer`) bevels two lines, and `CHAMFERSOLID` / `CHAMFER3D` bevel a
 * solid's edges. The two DO share their distances, as the classic CHAMFER's two
 * distance settings serve both.
 *
 * ## The prompts, in the classic order
 *
 * 1. **An edge.** Ctrl+clicked in the 3D pane beforehand (§16.13's subobject
 *    selection), or picked now — in the 3D pane ANYWHERE along the edge, the
 *    pickbox tested against the projected edges (`PointRequest.edgePick`, added
 *    2026-10-03), an object snap still meaning its own point; or typed as
 *    `x,y,z`.
 * 2. **The base surface** — one of the edge's two faces (`facesOfEdge`),
 *    outlined; Next swaps to the other, OK (or Enter) keeps it.
 * 3. **Base surface distance**, then **other surface distance**, each defaulting
 *    to the last one used.
 * 4. **More edges, or Loop** — every edge must border the base surface; Loop
 *    takes all of them (`edgesOfFace`). Enter finishes.
 * 5. The bevelled body REPLACES the solid in one undo step.
 *
 * ⚠⚠ **Draft decides WHETHER, before any prompt that cannot succeed.** A mesh
 * body or a sphere is refused, with its own sentence, the moment the solid is
 * known — and a revolution's inside rim the moment it is picked — not after the
 * drafter has typed two distances.
 *
 * ⚠⚠ **What it refuses, by name.** Boxes, wedges, pyramids and frustums, and
 * straight extrusions with a CONVEX profile are chamfered exactly; the RIMS of
 * cylinders, cones and revolutions (decided 2026-10-27, with the public kernel
 * `ea9a1c7`) as a straight cut across the section's corner, revolved. A rim is
 * picked anywhere along it like any edge, and its base surface is one of the two
 * faces it bounds — a cap or the side, `s{i}` on a revolution. Refused: a sweep,
 * loft or tapered extrusion ("not yet"); a sphere or torus (no edge, "never"); a
 * boolean, fillet, chamfer or import (a mesh); a concave extrusion, and a
 * revolution's inside rim (a chamfer there ADDS material, not built); an edge off
 * the base surface; distances that would cut a whole face away. ⚠ On the kernel
 * pinned before the switch (`83a6704`), every round kind is refused as "not yet"
 * by the KERNEL, and said in Draft's sentence.
 */

/** Every refusal, turned into Draft's sentence. Never the kernel's key. */
export function chamferRefusalMessage(r: ChamferRefusal): string {
  switch (r.key) {
    case "chamferSolid.refuse.notPrimitive":
      /**
       * ⚠⚠ The gap sentence ends with the kinds that CAN be chamfered, and that
       * list is the INSTALLED kernel's (`kernelChamfersRoundEdges`): naming
       * cylinders while the kernel refuses this one would contradict itself.
       * ⚠ After the switch to the public kernel (`ea9a1c7`) the second branch is
       * never taken, and `notPrimitiveFlatOnly` can go with it.
       */
      return kernelChamfersRoundEdges()
        ? t("chamferSolid.refuse.notPrimitive", { kind: solidKindName(r.kind) })
        : t("chamferSolid.refuse.notPrimitiveFlatOnly", { kind: solidKindName(r.kind) });
    case "chamferSolid.refuse.unknownKind":
    case "chamferSolid.refuse.hasNoEdge":
      // ⚠ The drafter's word for the kind, never its id (`solidKindName`).
      return t(r.key, { kind: solidKindName(r.kind) });
    case "chamferSolid.refuse.tooLarge":
      return t(r.key, { dBase: fmtLen(r.dBase), dOther: fmtLen(r.dOther) });
    default:
      return t(r.key);
  }
}

const say = (ctx: CommandContext, r: ChamferRefusal): void => ctx.echo(chamferRefusalMessage(r), "error");

/** A solid's edge, named as the kernel names it. */
interface PickedEdge {
  readonly solid: SolidEntity;
  readonly topo: ChamferTopology;
  readonly edge: string;
}

/** How near an edge a pick must land, from the drawing's size — `pickTolerance`'s rule. */
function pickTolerance(ctx: CommandContext): number {
  const b = ctx.drawing.extents();
  if (!b) return 0.1;
  return Math.max(Math.max(b.maxX - b.minX, b.maxY - b.minY) * 0.005, 1e-6);
}

/** The solids a pick can land on: live, selectable, not consumed into another. */
const pickableSolids = (ctx: CommandContext): SolidEntity[] =>
  [...ctx.drawing.all()].filter(
    (e): e is SolidEntity => e.type === "solid" && !e.consumedBy && ctx.drawing.selectable(e),
  );

type Found =
  | { kind: "edge"; edge: PickedEdge }
  | { kind: "poly"; solid: SolidEntity; edgeIndices?: readonly number[]; tolerance?: number }
  | { kind: "refused"; refusal: ChamferRefusal }
  | { kind: "corner" }
  | { kind: "none" };

const supportsPolyBevel = (s: SolidEntity, r: ChamferRefusal): boolean =>
  (r.key === "chamferSolid.refuse.notPrimitive" || r.key === "chamferSolid.refuse.isMesh") &&
  detectSharpEdges(s).sharpEdgeIndices.length > 0;

/**
 * The kernel edge a WORLD point lies on, across every pickable solid.
 *
 * ⚠ A point on the drawn edge of a solid that cannot be chamfered is REFUSED
 * with that solid's sentence rather than reported as "no edge there": the
 * drafter pointed at a cylinder's rim, and being told there is nothing there
 * would be false.
 */
function findEdge(ctx: CommandContext, world: Point3, only?: SolidEntity): Found {
  const tol = pickTolerance(ctx);
  let best: { edge: PickedEdge; d: number } | null = null;
  let corner = false;
  let refused: ChamferRefusal | null = null;
  for (const s of only ? [only] : pickableSolids(ctx)) {
    const topo = chamferTopology(s.primitive);
    if (!topo.ok) {
      const onIt = solidEdgesOf(s).some((path) =>
        path.some((a, i) => i > 0 && near(world, path[i - 1], a, tol)),
      );
      if (onIt) {
        if (supportsPolyBevel(s, topo.refusal)) return { kind: "poly", solid: s };
        refused ??= topo.refusal;
      }
      continue;
    }
    const hit = edgeAtPoint(s, topo.value, world, tol);
    if (hit.kind === "corner") corner = true;
    if (hit.kind === "edge" && (!best || hit.distance < best.d)) {
      best = { edge: { solid: s, topo: topo.value, edge: hit.id }, d: hit.distance };
    }
  }
  if (best) return { kind: "edge", edge: best.edge };
  if (corner) return { kind: "corner" };
  if (refused) return { kind: "refused", refusal: refused };
  return { kind: "none" };
}

const near = (p: Point3, a: Point3, b: Point3, tol: number): boolean => {
  const ab = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  const len2 = ab.x * ab.x + ab.y * ab.y + ab.z * ab.z;
  const s = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * ab.x + (p.y - a.y) * ab.y + (p.z - a.z) * ab.z) / len2)) : 0;
  return Math.hypot(p.x - (a.x + ab.x * s), p.y - (a.y + ab.y * s), p.z - (a.z + ab.z * s)) <= tol;
};

/**
 * A pick's world position — §16.2: an omitted Z is the CURRENT ELEVATION.
 *
 * ⛔ **Through the CURRENT UCS, which was missing.** A point result is in the
 * construction plane's frame (§16.1), and this read it as world X, Y and Z. In
 * the world UCS that is the same thing, which is why typed points and the
 * tests worked — but the 3D pane's DYNAMIC UCS (§16.3, on by default) borrows
 * the plane of the face under the cursor, so a pick on an edge while the cursor
 * was over a side face arrived in that face's frame and was looked up somewhere
 * else entirely: found while building the pickbox pick (2026-10-03), where the
 * +x face's bottom edge hovered over the -y face drew nothing.
 */
const worldOf = (ctx: CommandContext, p: { x: number; y: number }, z?: number): Point3 => {
  const u = ctx.drawing.ucs.current;
  return worldPoint(u, p, constructionElevation(u, z ?? ctx.drawing.currentElevation));
};

/**
 * Why a picked edge cannot be bevelled at ANY distance, or null.
 *
 * ⚠ Asked the moment it is picked, for "before any prompt that cannot succeed":
 * a revolution's INSIDE rim is refused by the kernel whatever the distances
 * (the corner turns inward, and a chamfer there would add material), and found
 * only at the base distance it would have held the drafter at a prompt no
 * number answers. An extrusion's inward corner never gets here — the kernel
 * refuses that whole solid before it is picked on. A trial too small to cut a
 * face away is enough: the kernel decides concavity before it measures anything.
 */
function edgeRefusal(picked: PickedEdge): ChamferRefusal | null {
  const faces = facesOfChamferEdge(picked.solid.primitive, picked.edge);
  if (!faces.ok) return faces.refusal;
  const size = picked.topo.positions.reduce((m, q) => Math.max(m, Math.abs(q.x), Math.abs(q.y), Math.abs(q.z)), 0);
  const d = Math.max(size, 1e-9) * 1e-3;
  const trial = chamferSolidMesh(picked.solid.primitive, faces.value[0], [picked.edge], d, d);
  if (trial.ok) return null;
  const key = trial.refusal.key;
  return key === "chamferSolid.refuse.concaveRim" || key === "chamferSolid.refuse.concave" ? trial.refusal : null;
}

/**
 * Step 1: the edge — the Ctrl+clicked one, or a pick.
 *
 * ⚠ A Ctrl+clicked edge is an index into Draft's own welded topology, which
 * means nothing to the kernel. It is turned into a kernel id the same way a
 * pick is — its midpoint, looked up among the kernel's TAGGED segments — so
 * there is one mapping and not two.
 */
async function runPolyChamfer(
  ctx: CommandContext,
  solid: SolidEntity,
  edgeIndices?: readonly number[],
  tolerance?: number,
): Promise<void> {
  const remembered = chamferDistances();
  const buildPoly = (d: number, id: string) => {
    const bevel = bevelSolidMesh(solid, {
      mode: "chamfer",
      distance: d,
      ...(edgeIndices !== undefined ? { edgeIndices } : {}),
      ...(tolerance !== undefined ? { tolerance } : {}),
    });
    if (!bevel.ok) {
      const refusal: ChamferRefusal =
        bevel.reason === "distanceNotPositive"
          ? { key: "chamferSolid.refuse.distanceNotPositive" }
          : bevel.reason === "tooLarge"
            ? { key: "chamferSolid.refuse.tooLarge", dBase: d, dOther: d }
            : { key: "chamferSolid.refuse.isMesh" };
      return { ok: false as const, refusal };
    }
    const { consumedBy: _consumed, hidden: _hidden, ...rest } = solid;
    const result: SolidEntity = {
      ...rest,
      id,
      rotation: 0,
      tilt: undefined,
      primitive: {
        kind: "chamfer",
        sourceId: solid.id,
        base: "poly",
        edges: edgeIndices ? edgeIndices.map((i) => `#${i}`) : ["all"],
        dBase: d,
        dOther: d,
        mesh: bevel.mesh,
        plan: bevel.plan,
      },
    };
    return { ok: true as const, result, count: bevel.beveledEdges };
  };

  const dist = await askDistance(
    ctx,
    { plain: "chamferSolid.prompt.baseDistance", withDefault: "chamferSolid.prompt.baseDistanceDefault" },
    remembered.d1,
    solid.at,
    (v) => {
      const made = buildPoly(v, "preview");
      return made.ok ? null : chamferRefusalMessage(made.refusal);
    },
    (v, ghost) => {
      const made = buildPoly(v, "preview");
      if (made.ok) ghost.body(made.result);
    },
  );
  ctx.ghost.clear();
  if (dist === null) return;

  setChamferDistances(dist, dist);
  const solidId = ctx.nextId();
  const made = buildPoly(dist, solidId);
  if (!made.ok) {
    say(ctx, made.refusal);
    return;
  }
  ctx.modify([solid], [made.result, { ...solid, consumedBy: solidId }], "Chamfer");
  if (subobjectSelection()?.entity === solid.id) setSubobjectSelection(null);
  ctx.echo(
    tPlural("chamferSolid.echo.done", made.count, {
      dBase: fmtLen(dist),
      dOther: fmtLen(dist),
    }),
  );
}

type FirstPickResult =
  | { kind: "picked"; edge: PickedEdge }
  | { kind: "poly"; solid: SolidEntity; edgeIndices?: readonly number[]; tolerance?: number };

async function firstEdge(ctx: CommandContext): Promise<FirstPickResult | null> {
  const ref = subobjectSelection();
  if (ref?.kind === "edge") {
    const e = ctx.drawing.get(ref.entity);
    if (e?.type === "solid") {
      const topo = chamferTopology(e.primitive);
      if (!topo.ok) {
        if (supportsPolyBevel(e, topo.refusal)) {
          return { kind: "poly", solid: e, edgeIndices: [ref.index], tolerance: ref.tolerance };
        }
        say(ctx, topo.refusal);
        return null;
      }
      const drawn = solidTopology(e, ref.tolerance);
      const edge = drawn.edges[ref.index];
      if (edge) {
        const a = drawn.points[edge.a];
        const b = drawn.points[edge.b];
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
        const found = findEdge(ctx, mid, e);
        if (found.kind === "edge") {
          // A Ctrl+clicked inside rim is said, and the edge asked for afresh.
          const why = edgeRefusal(found.edge);
          if (!why) return { kind: "picked", edge: found.edge };
          say(ctx, why);
        }
      }
    }
  }

  // §4.1's noun-verb for a whole SOLID: one selected solid is the one to pick
  // on — and one that cannot be chamfered is refused before anything is asked.
  const selected = [...ctx.drawing.selected]
    .map((id) => ctx.drawing.get(id))
    .filter((e): e is Entity => e !== undefined);
  const only = selected.length === 1 && selected[0].type === "solid" ? (selected[0] as SolidEntity) : undefined;
  if (only) {
    const topo = chamferTopology(only.primitive);
    if (!topo.ok) {
      if (supportsPolyBevel(only, topo.refusal)) {
        return { kind: "poly", solid: only };
      }
      say(ctx, topo.refusal);
      return null;
    }
  }

  // The solids the 3D pane may pick an edge of ANYWHERE along it — the same set
  // `findEdge` searches, so the pane never takes an edge this command ignores.
  const edgePick = { solids: (only ? [only] : pickableSolids(ctx)).map((s) => s.id) };
  for (;;) {
    const res = await ctx.getPoint({
      prompt: t("chamferSolid.prompt.edge"),
      edgePick,
      onPreview: (p, ghost, z) => {
        if (z === undefined) return;
        const found = findEdge(ctx, worldOf(ctx, p, z), only);
        if (found.kind !== "edge") return;
        for (const [a, b] of edgeInWorld(found.edge.solid, found.edge.topo, found.edge.edge)) ghost.line3(a, b);
      },
    });
    if (res.kind !== "point") return null;
    const found = findEdge(ctx, worldOf(ctx, res.point, res.z), only);
    if (found.kind === "edge") {
      // ⚠ Another edge of the same solid may bevel, so the prompt is asked again.
      const why = edgeRefusal(found.edge);
      if (!why) return { kind: "picked", edge: found.edge };
      say(ctx, why);
      continue;
    }
    if (found.kind === "poly") {
      return found;
    }
    if (found.kind === "refused") {
      say(ctx, found.refusal);
      return null;
    }
    ctx.echo(t(found.kind === "corner" ? "chamferSolid.refuse.corner" : "chamferSolid.refuse.noEdgeThere"), "error");
  }
}

/** The base surface outlined and the chosen edges drawn, in the world. */
function highlight(ghost: GhostBuffer, picked: PickedEdge, base: string, edges: readonly string[]): void {
  for (const [a, b] of faceOutlineInWorld(picked.solid, picked.topo, base)) ghost.line3(a, b);
  for (const id of edges) {
    for (const [a, b] of edgeInWorld(picked.solid, picked.topo, id)) ghost.line3(a, b);
  }
}

/** The body a set of choices would make — ONE builder for preview and commit. */
function bevelled(source: SolidEntity, base: string, edges: readonly string[], dBase: number, dOther: number, id: string) {
  const made = chamferSolidMesh(source.primitive, base, edges, dBase, dOther);
  if (!made.ok) return made;
  const { consumedBy: _consumed, hidden: _hidden, ...rest } = source;
  const result: SolidEntity = {
    ...rest,
    id,
    // Inherited from the source, as a fillet's is: this IS that body, bevelled —
    // its layer, appearance, elevation, rotation and tilt with it.
    primitive: {
      kind: "chamfer",
      sourceId: source.id,
      base,
      edges: [...edges],
      dBase,
      dOther,
      mesh: made.value.mesh,
      plan: chamferPlan(made.value.mesh),
    },
  };
  return { ok: true as const, result, volume: made.value.volume };
}

/** A distance prompt with the remembered default, refusing what cannot bevel. */
async function askDistance(
  ctx: CommandContext,
  prompts: { plain: "chamferSolid.prompt.baseDistance" | "chamferSolid.prompt.otherDistance"; withDefault: "chamferSolid.prompt.baseDistanceDefault" | "chamferSolid.prompt.otherDistanceDefault" },
  remembered: number,
  basePoint: { x: number; y: number },
  /** Why this distance cannot bevel, as the sentence to show, or null. */
  check: (v: number) => string | null,
  preview: (v: number, ghost: GhostBuffer) => void,
): Promise<number | null> {
  const offer = remembered > 0 && check(remembered) === null ? remembered : undefined;
  const r = await ctx.getDistance({
    prompt: offer === undefined ? t(prompts.plain) : t(prompts.withDefault, { distance: fmtLen(offer) }),
    basePoint,
    ...(offer === undefined ? {} : { defaultValue: offer }),
    validate: check,
    onPreview: (v, _p, ghost) => preview(v, ghost),
  });
  return r.kind === "distance" ? r.value : null;
}

/** The token an empty Enter answers at the edge prompt: finish. */
const DONE = "Done";

export const chamferSolidCommand: CommandDef = {
  id: "draw3d.chamfer",
  title: "Chamfer solid",
  aliases: ["chamfersolid", "chamfer3d"],

  async run(ctx) {
    const first = await firstEdge(ctx);
    if (!first) return;
    if (first.kind === "poly") {
      await runPolyChamfer(ctx, first.solid, first.edgeIndices, first.tolerance);
      return;
    }
    const picked = first.edge;
    const { solid } = picked;

    // ── 2. the base surface ─────────────────────────────────────────────
    const faces = facesOfChamferEdge(solid.primitive, picked.edge);
    if (!faces.ok) {
      say(ctx, faces.refusal);
      return;
    }
    let which = 0;
    for (;;) {
      ctx.ghost.clear();
      highlight(ctx.ghost, picked, faces.value[which], [picked.edge]);
      const r = await ctx.getString({
        prompt: t("chamferSolid.prompt.surface"),
        keywords: ["Next", "OK"],
        defaultValue: "OK",
        validate: () => t("chamferSolid.validate.surface"),
      });
      if (r.kind === "cancelled") {
        ctx.ghost.clear();
        return;
      }
      if (r.kind === "keyword" && r.keyword === "Next") {
        which = 1 - which;
        continue;
      }
      break;
    }
    const base = faces.value[which];

    // ── 3. the two distances ────────────────────────────────────────────
    const remembered = chamferDistances();
    // Base alone first, with the other distance negligible: the only face it
    // can erase then is one the BASE distance reaches across.
    // ⚠ 1e-3 of it, not less: a distance at the kernel's modelling tolerance is
    // refused as "would cut a face away" (measured: 1e-9 on a 2-unit box).
    const tiny = (v: number) => v * 1e-3;
    const show = (ghost: GhostBuffer, made: ReturnType<typeof bevelled>) => {
      highlight(ghost, picked, base, [picked.edge]);
      if (made.ok) ghost.body(made.result);
    };
    const dBase = await askDistance(
      ctx,
      { plain: "chamferSolid.prompt.baseDistance", withDefault: "chamferSolid.prompt.baseDistanceDefault" },
      remembered.d1,
      solid.at,
      (v) => {
        const made = chamferSolidMesh(solid.primitive, base, [picked.edge], v, tiny(v));
        if (made.ok) return null;
        // ⚠ Its own sentence: the shared one quotes BOTH distances, and the
        // other one here is the probe's, which the drafter never typed.
        return made.refusal.key === "chamferSolid.refuse.tooLarge"
          ? t("chamferSolid.refuse.baseTooLarge", { dBase: fmtLen(v) })
          : chamferRefusalMessage(made.refusal);
      },
      (_v, ghost) => highlight(ghost, picked, base, [picked.edge]),
    );
    if (dBase === null) {
      ctx.ghost.clear();
      return;
    }
    const dOther = await askDistance(
      ctx,
      { plain: "chamferSolid.prompt.otherDistance", withDefault: "chamferSolid.prompt.otherDistanceDefault" },
      remembered.d2,
      solid.at,
      (v) => {
        const made = chamferSolidMesh(solid.primitive, base, [picked.edge], dBase, v);
        return made.ok ? null : chamferRefusalMessage(made.refusal);
      },
      (v, ghost) => show(ghost, bevelled(solid, base, [picked.edge], dBase, v, "preview")),
    );
    if (dOther === null) {
      ctx.ghost.clear();
      return;
    }
    setChamferDistances(dBase, dOther);

    // ── 4. more edges, or Loop ──────────────────────────────────────────
    let chosen: string[] = [picked.edge];
    const draw = (ghost: GhostBuffer) => {
      const made = bevelled(solid, base, chosen, dBase, dOther, "preview");
      highlight(ghost, picked, base, chosen);
      if (made.ok) ghost.body(made.result);
    };
    for (;;) {
      ctx.ghost.clear();
      draw(ctx.ghost);
      const r = await ctx.getPoint({
        prompt: t("chamferSolid.prompt.edges"),
        keywords: ["Loop"],
        emptyKeyword: DONE,
        edgePick: { solids: [solid.id] },
        onPreview: (p, ghost, z) => {
          draw(ghost);
          if (z === undefined) return;
          const found = findEdge(ctx, worldOf(ctx, p, z), solid);
          if (found.kind !== "edge") return;
          for (const [a, b] of edgeInWorld(solid, picked.topo, found.edge.edge)) ghost.line3(a, b);
        },
      });
      if (r.kind === "cancelled") {
        ctx.ghost.clear();
        return;
      }
      if (r.kind === "keyword") {
        if (r.keyword === DONE) break;
        // Loop: every edge of the base surface, from the kernel — not the ones
        // Draft can see, which on a merged face would be a different set.
        const all = edgesOfChamferFace(solid.primitive, base);
        if (!all.ok) {
          say(ctx, all.refusal);
          continue;
        }
        const trial = chamferSolidMesh(solid.primitive, base, all.value, dBase, dOther);
        if (!trial.ok) {
          say(ctx, trial.refusal);
          continue;
        }
        chosen = [...all.value];
        break;
      }
      const found = findEdge(ctx, worldOf(ctx, r.point, r.z), solid);
      if (found.kind === "corner") {
        ctx.echo(t("chamferSolid.refuse.corner"), "error");
        continue;
      }
      if (found.kind !== "edge") {
        ctx.echo(t("chamferSolid.refuse.noEdgeThere"), "error");
        continue;
      }
      const id = found.edge.edge;
      if (chosen.includes(id)) {
        ctx.echo(t("chamferSolid.echo.alreadyChosen"));
        continue;
      }
      // ⚠ Tried BEFORE it is added: an edge off the base surface, or one whose
      // bevel would swallow a face together with the others, is refused here
      // with its reason and the set stays as it was.
      const trial = chamferSolidMesh(solid.primitive, base, [...chosen, id], dBase, dOther);
      if (!trial.ok) {
        say(ctx, trial.refusal);
        continue;
      }
      chosen.push(id);
    }
    ctx.ghost.clear();

    // ── 5. the body replaces the solid, in one step ─────────────────────
    const solidId = ctx.nextId();
    const made = bevelled(solid, base, chosen, dBase, dOther, solidId);
    if (!made.ok) {
      say(ctx, made.refusal);
      return;
    }
    /**
     * ⚠⚠ The source's faces, recorded with the names that are true of them
     * (`ChamferParams.sourceFaces`): what lets the chamfer follow an edit of its
     * source and refuse to when the edit renumbered them. Only on the commit —
     * a preview is never regenerated.
     */
    const sourceFaces = chamferFaceSet(solid.primitive);
    const result: SolidEntity =
      sourceFaces && made.result.primitive.kind === "chamfer"
        ? { ...made.result, primitive: { ...made.result.primitive, sourceFaces } }
        : made.result;
    // Consumed, not erased — as FILLET keeps its source and a boolean its operands.
    ctx.modify([solid], [result, { ...solid, consumedBy: solidId }], "Chamfer");
    // The sub-selection named an edge of the body that has just been consumed.
    if (subobjectSelection()?.entity === solid.id) setSubobjectSelection(null);
    ctx.echo(
      tPlural("chamferSolid.echo.done", chosen.length, {
        dBase: fmtLen(dBase),
        dOther: fmtLen(dOther),
      }),
    );
  },
};
