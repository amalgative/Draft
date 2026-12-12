import { entityBounds } from "../engine/scene/entity";
import {
  PLUGIN_CONNECTION_PREFIX,
  noteReadRefused,
  pluginIdOf,
  pluginMayRead,
} from "../plugins/pluginConsent";
import type { Bounds } from "../engine/viewport/camera";
import type { Drawing } from "../engine/scene/drawing";
import type { Entity, EntityId } from "../engine/scene/entity";

/**
 * Reading a drawing over the bridge — **tier 1 (summary) and tier 3 (entities by
 * id)**, per `PHASE6_GEOMETRY_PAYLOAD.md` (removed 2026-10-27; in git history).
 *
 * ⚠⚠ **THERE IS NO CALL HERE THAT RETURNS THE DRAWING**, and that is the design
 * rather than a limit. Measured on the real drawings: even STUBS — the
 * cheapest useful form, 109–132 bytes each — come to 0.4–1.9 MB for one real
 * file, half a million tokens for the largest. A call that could return
 * everything is a design error, not something to tune later.
 *
 * Tier 2 — entities in a REQUIRED region, capped — is not here. It waits on the
 * cap being chosen against those figures.
 */

/**
 * Consent, keyed on the PAIR of client and drawing (decided 2026-09-05).
 *
 * ⚠⚠ **A NESTED MAP RATHER THAN A JOINED STRING KEY, deliberately.** A
 * `${connection}\0${drawing}` key needs a delimiter, and a delimiter is a
 * collision waiting for an id that contains it — two different pairs answering
 * as one, in the direction that grants access. Nesting has no delimiter, so the
 * hazard does not exist rather than being unlikely.
 *
 * ⚠⚠ **ABSENCE IS NO, AND A MISSING DRAWING MUST NEVER FALL BACK TO "THE CLIENT
 * IS APPROVED GENERALLY".** Consent is PRESENCE of the pair: a missing client, a
 * client with an empty set, a store that failed to load, all answer the same.
 * The pair makes that slightly easier to get wrong, which is why it is stated
 * here and swept in the tests.
 */
const approved = new Map<string, Set<string>>();

export function approveDrawing(connectionId: string, drawingId: string): void {
  const forClient = approved.get(connectionId) ?? new Set<string>();
  forClient.add(drawingId);
  approved.set(connectionId, forClient);
}

/**
 * Withdraw one pair.
 *
 * ⚠ A drafter who can approve and not withdraw has made a decision they cannot
 * take back, which is not consent.
 */
export function revokeDrawing(connectionId: string, drawingId: string): void {
  approved.get(connectionId)?.delete(drawingId);
}

/** Withdraw everything this client was ever given. */
export function revokeClient(connectionId: string): void {
  approved.delete(connectionId);
}

/** ⚠ For tests, and for a drafter revoking everything at once. */
export function revokeAllReads(): void {
  approved.clear();
}

/** Whether this client may read THIS drawing. A missing pair is NO. */
export function drawingApproved(connectionId: string, drawingId: string): boolean {
  return approved.get(connectionId)?.has(drawingId) === true;
}

/**
 * **The question the three readers actually ask**, and the only one they ask.
 *
 * ⚠⚠ **TWO STORES BEHIND ONE GATE.** A socket client is approved per drawing and
 * for this session (`drawingApproved`); a plugin is approved per plugin, against
 * the hash of its source, and across launches (`pluginMayRead`). **Both were
 * ruled, and they are different rules for different subjects** — a connection IS
 * per-session, and a plugin file is not.
 *
 * ⚠⚠ **The routing is here rather than a second check beside each reader**,
 * because 6f's own warning was that a plugin having no `connectionId` makes the
 * path of least resistance a gate that simply never runs. **There is no second
 * gate to forget.**
 *
 * ⚠ **And forgetting still fails CLOSED.** A fourth reader written against
 * `drawingApproved` by mistake would refuse every plugin rather than admit one,
 * because a plugin id is never in that map — the mistake costs a working
 * feature, never a read nobody consented to.
 */
export function mayRead(connectionId: string, drawingId: string): boolean {
  if (connectionId.startsWith(PLUGIN_CONNECTION_PREFIX)) {
    // ⚠ A MALFORMED plugin id stops here rather than falling through. Asking
    // the socket store about `plugin.a.b` would be asking the wrong map, and it
    // answers by absence today only because nothing has ever put a name like
    // that in it.
    const pluginId = pluginIdOf(connectionId);
    if (pluginId === null) return false;
    if (pluginMayRead(pluginId)) return true;
    // ⚠⚠ The gate REPORTS its refusal, which is what lets the host ask the
    // drafter without keeping a list of which verbs read. A reader added later
    // prompts for free because it comes through here.
    noteReadRefused(pluginId);
    return false;
  }
  return drawingApproved(connectionId, drawingId);
}

/* ── the record of what was actually read ──────────────────────────────── */

/**
 * One access, for a drafter asking *"what did it look at?"*
 *
 * ⚠⚠ **THE ACCESS, NEVER THE GEOMETRY.** Which client, which drawing, which
 * call, how much came back — and no coordinates, no entity contents. It is the
 * drafter's own data about their own drawing, and keeping geometry out of it is
 * what makes it safe to show them and cheap to keep.
 *
 * ⚠ **In the first slice rather than a later phase**, because consent is a
 * decision made once with incomplete information and a record is what lets it be
 * revised — and because after a driver exists this can only be reconstructed
 * from logs, badly.
 */
export interface AccessRecord {
  /** Monotonic, so two accesses in the same millisecond still order. */
  readonly seq: number;
  readonly at: number;
  readonly connectionId: string;
  readonly drawingId: string;
  readonly call: "summary" | "entities" | "stubs";
  /** How many entities came back. Never which coordinates. */
  readonly returned: number;
  /** How many were asked for, when that differs — a `found: false` shows here. */
  readonly requested: number;
}

let seq = 0;
const accesses: AccessRecord[] = [];
/**
 * §10.4 caps its log at 1,000 and this caps too, for the same reason.
 *
 * ⚠ Capped by DROPPING THE OLDEST, and `seq` is monotonic so a drafter reading
 * the record can see that earlier entries existed — a gap in the numbering is
 * visible where a silently shortened list is not.
 */
const RECORD_CAP = 1000;

function note(rec: Omit<AccessRecord, "seq" | "at">): void {
  accesses.push({ seq: ++seq, at: Date.now(), ...rec });
  if (accesses.length > RECORD_CAP) accesses.shift();
}

/** Everything this drafter's connections have read. Newest last. */
export function accessRecord(): readonly AccessRecord[] {
  return accesses.map((a) => ({ ...a }));
}

/** ⚠ For tests. A drafter clearing the record is a separate decision, not this. */
export function resetAccessRecord(): void {
  accesses.length = 0;
  seq = 0;
}

/* ── tier 1: the summary ───────────────────────────────────────────────── */

export type ReadRefusal = { readonly allowed: false; readonly reason: "not-consented" };

export interface DrawingSummary {
  readonly allowed: true;
  readonly drawing: { readonly id: string; readonly name: string };
  /**
   * Which space this describes.
   *
   * ⚠⚠ A drawing has SPACES, and a union would report a title block as if it sat
   * beside the building. The current space is described, and it is named so a
   * driver never has to assume.
   */
  readonly space: string;
  readonly extents: Bounds | null;
  /**
   * ⚠ `Drawing.extents` EXCLUDES frozen layers and INCLUDES ones merely off
   * (§7.1). Right for ZOOM EXTENTS, unguessable for a driver — so the convention
   * is in the response rather than in documentation.
   */
  readonly extentsConvention: "excludes-frozen-includes-off";
  /**
   * ⚠⚠ **BOTH counts, separately.** Top-level entities are NOT the drawing:
   * measured on the real files, model space holds 367 / 602 / 30 while the block
   * definitions hold 5,872 / 13,726 / 3,717. A single number would tell a driver
   * the template contains 30 things when it contains 3,747.
   */
  readonly entities: {
    readonly topLevel: number;
    readonly inBlockDefinitions: number;
    readonly total: number;
  };
  readonly byType: Readonly<Record<string, number>>;
  readonly byLayer: Readonly<Record<string, number>>;
  readonly layers: readonly string[];
  readonly blocks: readonly string[];
  readonly layouts: readonly string[];
}

export function readSummary(
  connectionId: string,
  drawing: Drawing,
): DrawingSummary | ReadRefusal {
  if (!mayRead(connectionId, drawing.id)) {
    // ⚠ NOT recorded. A refusal is not an access, and recording one would put
    // rejected clients in a list of what was read.
    return { allowed: false, reason: "not-consented" };
  }
  const top = [...drawing.all()];
  const byType: Record<string, number> = {};
  const byLayer: Record<string, number> = {};
  for (const e of top) {
    byType[e.type] = (byType[e.type] ?? 0) + 1;
    byLayer[e.layerId] = (byLayer[e.layerId] ?? 0) + 1;
  }
  const blocks = drawing.blocks();
  const inBlocks = blocks.reduce((n, b) => n + b.entities.length, 0);
  note({
    connectionId,
    drawingId: drawing.id,
    call: "summary",
    returned: top.length,
    requested: top.length,
  });
  return {
    allowed: true,
    drawing: { id: drawing.id, name: drawing.name },
    space: String(drawing.activeSpace),
    extents: drawing.extents(),
    extentsConvention: "excludes-frozen-includes-off",
    entities: { topLevel: top.length, inBlockDefinitions: inBlocks, total: top.length + inBlocks },
    byType,
    byLayer,
    layers: drawing.layers().map((l) => l.name),
    blocks: blocks.map((b) => b.name),
    layouts: drawing.layouts().map((l) => l.name),
  };
}

/* ── tier 2: stubs in a region ─────────────────────────────────────────── */

/**
 * ⚠ **500, and the cap is NOT the safety mechanism.** The REQUIRED area is what
 * makes tier 2 bounded; this is the backstop for a driver that asks about the
 * extents. So it can afford to be generous — **a cap that truncates a legitimate
 * query is a worse failure than one that returns 65 KB** — and at the measured
 * 123–132 bytes a stub, 500 is about that, roughly 16k tokens. Two orders below
 * the 1.9 MB a whole real drawing would cost.
 *
 * ⚠⚠ **Chosen against what a driver can consume, NOT against the corpus.** A cap
 * fitted to three of the real files is a cap fitted to three files. If a real
 * driver wants a different number that is a measurement someone takes later,
 * with a driver in front of them.
 */
export const STUB_CAP = 500;

/** id, type, layer, bounding box — 123–132 bytes measured, against 410 for the entity. */
export interface EntityStub {
  readonly id: string;
  readonly type: string;
  readonly layer: string;
  /** `[minX, minY, maxX, maxY]`, unrounded — see `readStubs`. */
  readonly box: readonly [number, number, number, number];
}

export interface StubsRead {
  readonly allowed: true;
  readonly stubs: readonly EntityStub[];
  /** True when the region held more than `STUB_CAP`. */
  readonly truncated: boolean;
  /** How many the region actually held, so a driver can subdivide rather than guess. */
  readonly total: number;
  /**
   * ⚠ What the query DID, stated in the answer rather than in documentation.
   * `broad-phase` means bounds-intersecting, not exact: an entity whose box
   * overlaps the region is returned even if its geometry does not. `visible-only`
   * means entities on hidden or frozen layers are absent.
   */
  readonly convention: "broad-phase-visible-only";
}

/**
 * Entities whose bounds intersect `area`, as stubs.
 *
 * ⚠⚠ **The area is REQUIRED and that is the design, not a safeguard.** An
 * optional area becomes "the whole drawing" the first time a driver omits it,
 * and a whole real drawing is 0.4–1.9 MB of stubs — measured. There is no path
 * from "read the drawing" to all of it.
 *
 * ⚠ **Built on `drawing.queryVisible`, which is the broad-phase cull the
 * RENDERER uses.** A second answer to "what is in this region" would drift from
 * the one the drafter's own screen is drawn from, and the agent would come to
 * see a different drawing.
 *
 * ⚠ **Unrounded.** Rounding is lossy and a driver that echoed a rounded
 * coordinate back into a command would move geometry; the 5× stub saving does
 * not depend on it.
 */
export function readStubs(
  connectionId: string,
  drawing: Drawing,
  area: Bounds,
): StubsRead | ReadRefusal {
  if (!mayRead(connectionId, drawing.id)) {
    return { allowed: false, reason: "not-consented" };
  }
  const found = drawing.queryVisible(area);
  const stubs: EntityStub[] = found.slice(0, STUB_CAP).map((e) => {
    const b = entityBounds(e);
    return { id: e.id, type: e.type, layer: e.layerId, box: [b.minX, b.minY, b.maxX, b.maxY] as const };
  });
  note({
    connectionId,
    drawingId: drawing.id,
    call: "stubs",
    returned: stubs.length,
    requested: found.length,
  });
  return {
    allowed: true,
    stubs,
    truncated: found.length > STUB_CAP,
    total: found.length,
    convention: "broad-phase-visible-only",
  };
}

/* ── tier 3: entities by id ────────────────────────────────────────────── */

/**
 * ⚠⚠ **A MISSING ID ANSWERS `found: false` RATHER THAN BEING OMITTED.** Ids are
 * per-drawing handles (§3.11) and the drawing changes under a driver between
 * calls, so an id it holds may be gone. **A shorter array than the one you asked
 * for is a difference nothing forces you to look at**; an explicit `found:
 * false` at the right index is one a driver cannot miss.
 */
export type EntityAnswer =
  | { readonly id: string; readonly found: true; readonly entity: Entity; readonly box: Bounds }
  | { readonly id: string; readonly found: false };

export interface EntitiesRead {
  readonly allowed: true;
  readonly entities: readonly EntityAnswer[];
  /** True when `ids` was longer than the cap and the tail was not read. */
  readonly truncated: boolean;
  readonly requested: number;
}

/**
 * ⚠ A cap, because 410 bytes each means a dozen is 5 KB and a thousand is a
 * mistake. Stated in the response rather than silently applied.
 */
export const ENTITY_READ_CAP = 200;

export function readEntities(
  connectionId: string,
  drawing: Drawing,
  ids: readonly EntityId[],
): EntitiesRead | ReadRefusal {
  if (!mayRead(connectionId, drawing.id)) {
    return { allowed: false, reason: "not-consented" };
  }
  const taken = ids.slice(0, ENTITY_READ_CAP);
  const entities: EntityAnswer[] = taken.map((id) => {
    const e = drawing.get(id);
    return e ? { id, found: true as const, entity: e, box: entityBounds(e) } : { id, found: false as const };
  });
  note({
    connectionId,
    drawingId: drawing.id,
    call: "entities",
    returned: entities.filter((e) => e.found).length,
    requested: ids.length,
  });
  return { allowed: true, entities, truncated: ids.length > ENTITY_READ_CAP, requested: ids.length };
}
