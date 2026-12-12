import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { existsSync, readFileSync } from "node:fs";
import { serialize, deserialize } from "./amdr";
// ⚠ `…WithEveryBlock` (0.6.7): this measures DECODING, so the blocks a drawing no longer keeps — its dimension pictures, spaces and arrowheads — stay in the sample. `importBlocks.ts`.
import { importDxfWithEveryBlock } from "./dxfImport";
import { Drawing } from "../engine/scene/drawing";
import { MODEL_SPACE } from "../engine/scene/layout";
import { makeLine, type Entity } from "../engine/scene/entity";
import { corpusPath, withPrivate } from "../testing/privateFixtures";

/**
 * ⚠⚠ **`.amdr` IS THE FORMAT A DRAFTER'S WORK LIVES IN, and until today nothing
 * asked whether saving and reopening it returns the same drawing.**
 *
 * DXF had a convergence check; `.amdr` did not. DXF is the exchange format,
 * opened and saved occasionally. `.amdr` is opened and saved dozens of times a
 * day, and **a drift of one field per save is invisible between two saves and
 * fatal over a week.**
 *
 * ## ⚠ Why this compares OPEN to PASS 1, and not pass N to pass N−1
 *
 * The first version of this measurement ran six save/reopen cycles and found
 * them byte-identical. **That proves nothing about fidelity** — it is a round
 * trip compared to itself. Six readings of one artefact agree with each other
 * whatever that artefact is, and **a value that is wrong from the first save is
 * stable forever after.** The question is whether pass 1 equals what was OPENED.
 *
 * ## ⚠⚠ Why it goes through `adoptFrom`
 *
 * `fileCommands.ts` deserializes and then `ctx.drawing.adoptFrom(loaded)`. Using
 * the deserialized drawing directly skips that seam — **and that seam once
 * dropped most of a drawing on OPEN.** A round trip that stops at `deserialize`
 * is testing a function no drafter reaches.
 */

/** Key order must not decide equality. */
function canon(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canon);
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(o).sort()) if (o[k] !== undefined) out[k] = canon(o[k]);
    return out;
  }
  return v;
}
const S = (v: unknown) => JSON.stringify(canon(v));

/**
 * Every entity in the document, keyed by where it lives.
 *
 * ⚠⚠ **BLOCK CONTENTS INCLUDED, and they are the point.** In `basement_v1` the
 * model holds 367 entities and the document holds 6,247 — so a walk over
 * `drawing.all()` sees 6% of it and would report a much weaker result as if it
 * were the whole. Of the 3,962 entities carrying `hidden`, almost none are at
 * the top level.
 */
function everyEntity(d: Drawing): Map<string, Record<string, unknown>> {
  const m = new Map<string, Record<string, unknown>>();
  for (const e of d.all()) m.set(`model/${(e as Entity).id}`, e as never);
  for (const L of d.layouts()) {
    for (const e of L.space.ordered()) m.set(`sheet:${L.name}/${(e as Entity).id}`, e as never);
  }
  for (const b of d.blocks()) {
    const blk = b as unknown as { id: string; entities: readonly Entity[] };
    for (const e of blk.entities) m.set(`block:${blk.id}/${e.id}`, e as never);
  }
  return m;
}

/** Save and reopen exactly as OPEN does. */
function saveAndReopen(d: Drawing): Drawing {
  const loaded = deserialize(JSON.parse(JSON.stringify(serialize(d))), "reopened");
  const live = new Drawing("reopened", "D");
  live.adoptFrom(loaded.drawing);
  return live;
}

/** Which entities differ, and in which fields. */
function differences(a: Drawing, b: Drawing): string[] {
  const A = everyEntity(a), B = everyEntity(b);
  const out: string[] = [];
  for (const k of A.keys()) if (!B.has(k)) out.push(`${k}: LOST on reopen`);
  for (const k of B.keys()) if (!A.has(k)) out.push(`${k}: APPEARED on reopen`);
  for (const [k, x] of A) {
    const y = B.get(k);
    if (!y || S(x) === S(y)) continue;
    const fields = [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((f) => S(x[f]) !== S(y[f]));
    out.push(`${k} [${String(x.type)}]: ${fields.map((f) => `${f} ${S(x[f])} -> ${S(y[f])}`).join(", ")}`);
  }
  return out;
}

const countField = (d: Drawing, f: string) =>
  [...everyEntity(d).values()].filter((e) => e[f] !== undefined).length;

/** A drawing exercising the things a count cannot see. */
function synthetic(): Drawing {
  const d = new Drawing("d", "D");
  const L = d.activeLayer;
  const hide = (e: Entity): Entity => ({ ...e, hidden: true }) as Entity;
  // ⚠ `hidden` is SPARSE — absent, never `false` — so a drawing must carry both
  // kinds or the comparison cannot tell "preserved" from "dropped everywhere".
  d.addMany([makeLine("m1", { x: 0, y: 0 }, { x: 10, y: 0 }, L),
             hide(makeLine("m2", { x: 0, y: 1 }, { x: 10, y: 1 }, L))] as never);
  d.setBlock({
    id: "B1", name: "B1", basePoint: { x: 0, y: 0 },
    entities: [makeLine("b1", { x: 0, y: 0 }, { x: 1, y: 1 }, L),
               hide(makeLine("b2", { x: 0, y: 0 }, { x: 2, y: 2 }, L))],
  } as never);
  const sheet = d.addLayout("S1", { width: 11, height: 8.5, units: "in" } as never);
  if (sheet) {
    d.setActiveSpace(sheet.id);
    d.addMany([hide(makeLine("s1", { x: 1, y: 1 }, { x: 5, y: 5 }, L))] as never);
  }
  d.setActiveSpace(MODEL_SPACE);
  return d;
}

describe("⚠⚠ saving and reopening a .amdr returns the same drawing", () => {
  it("every entity identical, field by field — model, sheet and block alike", () => {
    const before = synthetic();
    expect(differences(before, saveAndReopen(before))).toEqual([]);
  });

  it("⚠⚠ and the comparison can SEE a difference — the control on the zero", () => {
    /**
     * **"No differences" is a ZERO, and a comparator that compared a thing with
     * itself reports the same zero.** This perturbs one field of one entity and
     * requires that exact difference to be named — so an empty result above is
     * evidence rather than silence.
     */
    const before = synthetic();
    const after = saveAndReopen(before);
    const victim = [...everyEntity(after).values()].find((e) => e.id === "m1")!;
    victim.layerId = "__PERTURBED__";
    const found = differences(before, after);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain("layerId");
  });

  it("⚠ and it can see a dropped `hidden`, which is the field most likely to go", () => {
    // ⚠ Sparse fields are the ones a serializer drops silently: absent is the
    // normal state, so "not there" looks exactly like "never was". A drawing
    // that came back with every `hidden` gone would draw the hidden geometry
    // and nobody would be told.
    const before = synthetic();
    const after = saveAndReopen(before);
    expect(countField(before, "hidden"), "the fixture must HAVE hidden entities").toBe(3);
    expect(countField(after, "hidden")).toBe(3);
    const victim = [...everyEntity(after).values()].find((e) => e.hidden !== undefined)!;
    delete victim.hidden;
    expect(differences(before, after).join(" ")).toContain("hidden");
  });
});

/**
 * ⚠⚠ **THE CORPUS IS EVIDENCE, NOT COVERAGE.** The real drawings are megabytes
 * and are not in the repository, so a clean checkout must not fail — but the
 * cases above exercise every branch and do NOT skip, so nothing about the logic
 * drops out of a run without them.
 *
 * ⚠ **A skip is a negative that reports as green**, so the skip here is made to
 * prove the corpus is genuinely absent: if the DIRECTORY exists and the file
 * does not, that is a rename or a deletion rather than a machine without the
 * corpus, and the test below fails loudly instead of quietly skipping.
 */
const CORPUS = corpusPath();
const REAL = `${CORPUS}basement_v1.dxf`;

it("⚠ the corpus is wholly absent, or it contains the file — never half", () => {
  // ⚠⚠ This test NEVER skips. It is what stops the block below from vanishing
  // silently the day somebody renames a folder, which would leave the belief
  // behind with nothing checking it.
  if (existsSync(CORPUS)) {
    expect(existsSync(REAL), `${CORPUS} exists but ${REAL} does not — renamed or deleted?`).toBe(true);
  }
});

withPrivate([REAL]).describe("⚠⚠ a real drawing, 6,247 entities", () => {
  const opened = (): Drawing => {
    let n = 0;
    const r = importDxfWithEveryBlock(readFileSync(REAL, "utf8") as string, () => `x${++n}`);
    const d = new Drawing("d", "D");
    for (const L of r.layers) if (!d.layer(L.id)) d.addLayer(L);
    for (const b of r.blocks) d.setBlock(b as never);
    d.addMany(r.entities as never);
    // ⚠ `r.layouts` is typed — the widened cast this carried was a probe idiom,
    // where no tsconfig objects to it, and it does not survive into `src/`.
    for (const s of r.layouts) {
      const made = d.addLayout(s.name, s.paper);
      if (made && s.entities.length) { d.setActiveSpace(made.id); d.addMany(s.entities as never); }
    }
    d.setActiveSpace(MODEL_SPACE);
    return d;
  };

  it("comes back identical, field by field, sheets and hidden flags included", () => {
    const before = opened();
    const after = saveAndReopen(before);
    // ⚠ The vacuity guard: assert the fixture is the size it should be, so an
    // empty comparison cannot pass as agreement.
    expect(everyEntity(before).size).toBe(6247);
    expect(countField(before, "hidden")).toBe(3962);
    expect(differences(before, after).slice(0, 20)).toEqual([]);
    expect(countField(after, "hidden")).toBe(3962);
    expect(after.layouts().map((l) => l.name)).toEqual(before.layouts().map((l) => l.name));
  });

  /**
   * ⚠⚠ **TWO ROWS THIS DRAWING CANNOT SPEAK FOR.** `elevation` and `thickness`
   * are carried by ZERO entities in it, so `0 -> 0` across the round trip reads
   * exactly like `6,247 -> 6,247` and means nothing at all. **A field absent
   * from both sides is not evidence that it survives.** The synthetic cases
   * above are what cover the sparse-field mechanism; this records which fields
   * the real drawing leaves untested so the table is not misread.
   */
  it("⚠ names the fields this drawing does NOT exercise", () => {
    const before = opened();
    expect(countField(before, "elevation"), "if this is non-zero the note above is stale").toBe(0);
    expect(countField(before, "thickness"), "if this is non-zero the note above is stale").toBe(0);
  });
});
