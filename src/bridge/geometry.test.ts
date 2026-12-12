import { beforeEach, describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { makeCircle, makeLine } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import {
  ENTITY_READ_CAP,
  STUB_CAP,
  readStubs,
  accessRecord,
  approveDrawing,
  drawingApproved,
  readEntities,
  readSummary,
  resetAccessRecord,
  revokeAllReads,
  revokeClient,
  revokeDrawing,
} from "./geometry";

/**
 * Reading a drawing over the bridge — tiers 1 and 3.
 *
 * ⚠ The properties worth pinning are the two the design rests on: **consent is
 * the PAIR of client and drawing, and absence of a pair is never a yes**, and
 * **the record holds the access and never the geometry.**
 */
function drawn(id = "d1"): Drawing {
  const d = new Drawing(id, `Drawing ${id}`);
  d.add(makeLine(d.nextId(), pt(0, 0), pt(10, 0), d.activeLayer));
  d.add(makeLine(d.nextId(), pt(0, 0), pt(0, 10), d.activeLayer));
  d.add(makeCircle(d.nextId(), pt(5, 5), 2, d.activeLayer));
  return d;
}

beforeEach(() => {
  revokeAllReads();
  resetAccessRecord();
});

describe("⚠⚠ consent is the PAIR, and absence is never a yes", () => {
  it("refuses a drawing the client was not approved for", () => {
    const d = drawn();
    expect(readSummary("c1", d)).toEqual({ allowed: false, reason: "not-consented" });
    expect(readEntities("c1", d, ["1"])).toEqual({ allowed: false, reason: "not-consented" });
  });

  it("⚠⚠ approving ONE drawing does not approve the client's next one", () => {
    const first = drawn("d1");
    const second = drawn("d2");
    approveDrawing("c1", first.id);
    expect(readSummary("c1", first)).toMatchObject({ allowed: true });
    // The confidential second drawing is the whole reason the ruling went this
    // way — a pair, not a client.
    expect(readSummary("c1", second)).toEqual({ allowed: false, reason: "not-consented" });
  });

  it("⚠ approving one CLIENT does not approve another", () => {
    const d = drawn();
    approveDrawing("c1", d.id);
    expect(readSummary("c2", d)).toEqual({ allowed: false, reason: "not-consented" });
  });

  it("⚠⚠ a client with an EMPTY set is not approved for anything", () => {
    const d = drawn();
    approveDrawing("c1", d.id);
    revokeDrawing("c1", d.id);
    // ⚠ The client is still known — its set exists and is empty. That must not
    // read as "approved generally", which is the failure the pair key invites.
    expect(drawingApproved("c1", d.id)).toBe(false);
    expect(drawingApproved("c1", "anything")).toBe(false);
    expect(readSummary("c1", d)).toEqual({ allowed: false, reason: "not-consented" });
  });

  it("⚠ hostile ids never read as approved", () => {
    const d = drawn();
    for (const id of ["", " ", "__proto__", "constructor", "toString", "null", "undefined"]) {
      expect(drawingApproved(id, d.id), `client ${JSON.stringify(id)}`).toBe(false);
      expect(drawingApproved("c1", id), `drawing ${JSON.stringify(id)}`).toBe(false);
    }
  });

  it("⚠ there is no delimiter to collide on", () => {
    // A joined "${client}|${drawing}" key would make these two pairs one.
    approveDrawing("a|b", "c");
    expect(drawingApproved("a", "b|c"), "two different pairs answered as one").toBe(false);
  });

  it("revoking a client withdraws every drawing at once", () => {
    const a = drawn("d1");
    const b = drawn("d2");
    approveDrawing("c1", a.id);
    approveDrawing("c1", b.id);
    revokeClient("c1");
    expect(drawingApproved("c1", a.id)).toBe(false);
    expect(drawingApproved("c1", b.id)).toBe(false);
  });
});

describe("tier 1 — the summary", () => {
  it("⚠⚠ counts top-level AND block definitions, separately", () => {
    const d = drawn();
    d.setBlock({ id: "b1", name: "TITLE", basePoint: pt(0, 0),
      entities: [makeLine("i1", pt(0, 0), pt(1, 0), "0"), makeLine("i2", pt(0, 0), pt(0, 1), "0")] } as never);
    approveDrawing("c1", d.id);
    const s = readSummary("c1", d);
    expect(s.allowed).toBe(true);
    if (!s.allowed) return;
    // A single number would report this drawing as 3 things when it holds 5 —
    // measured on the real template, 30 against 3,747.
    expect(s.entities).toEqual({ topLevel: 3, inBlockDefinitions: 2, total: 5 });
  });

  it("⚠ names the SPACE and states the extents convention in the response", () => {
    const d = drawn();
    approveDrawing("c1", d.id);
    const s = readSummary("c1", d);
    if (!s.allowed) throw new Error("refused");
    expect(s.space, "a driver would have to assume which space").toBeTruthy();
    // Right for ZOOM EXTENTS, unguessable for a driver, so it is in the answer.
    expect(s.extentsConvention).toBe("excludes-frozen-includes-off");
    expect(s.extents).not.toBeNull();
  });

  it("breaks the count down by type and by layer", () => {
    const d = drawn();
    approveDrawing("c1", d.id);
    const s = readSummary("c1", d);
    if (!s.allowed) throw new Error("refused");
    expect(s.byType).toEqual({ line: 2, circle: 1 });
    expect(Object.values(s.byLayer).reduce((a, b) => a + b, 0)).toBe(3);
  });

  it("⚠ is JSON, on the same terms as every other bridge response", () => {
    const d = drawn();
    approveDrawing("c1", d.id);
    const s = readSummary("c1", d);
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });
});

describe("tier 3 — entities by id", () => {
  it("⚠⚠ answers found:false for an id that is gone, rather than omitting it", () => {
    const d = drawn();
    approveDrawing("c1", d.id);
    const ids = [...d.all()].map((e) => e.id);
    const r = readEntities("c1", d, [ids[0], "vanished", ids[1]]);
    if (!("entities" in r)) throw new Error("refused");
    // A shorter array is a difference nothing forces a driver to look at.
    expect(r.entities).toHaveLength(3);
    expect(r.entities[1]).toEqual({ id: "vanished", found: false });
    expect(r.entities[0].found).toBe(true);
  });

  it("⚠ caps, and SAYS it capped", () => {
    const d = drawn();
    approveDrawing("c1", d.id);
    const many = Array.from({ length: ENTITY_READ_CAP + 5 }, (_, i) => `x${i}`);
    const r = readEntities("c1", d, many);
    if (!("entities" in r)) throw new Error("refused");
    expect(r.entities).toHaveLength(ENTITY_READ_CAP);
    expect(r.truncated, "a silent cap is indistinguishable from a complete answer").toBe(true);
    expect(r.requested).toBe(many.length);
  });

  it("does not claim truncation when it read everything asked for", () => {
    const d = drawn();
    approveDrawing("c1", d.id);
    const r = readEntities("c1", d, [...d.all()].map((e) => e.id));
    if (!("entities" in r)) throw new Error("refused");
    expect(r.truncated).toBe(false);
  });
});

describe("tier 2 — stubs in a required region", () => {
  const wide = { minX: -1000, minY: -1000, maxX: 1000, maxY: 1000 };

  it("refuses an unapproved connection, like every other read", () => {
    const d = drawn();
    expect(readStubs("c1", d, wide)).toEqual({ allowed: false, reason: "not-consented" });
  });

  it("returns id, type, layer and an UNROUNDED box", () => {
    const d = drawn();
    approveDrawing("c1", d.id);
    const r = readStubs("c1", d, wide);
    if (!("stubs" in r)) throw new Error("refused");
    expect(r.stubs).toHaveLength(3);
    const line = r.stubs.find((s) => s.type === "line")!;
    expect(Object.keys(line).sort()).toEqual(["box", "id", "layer", "type"]);
    expect(line.box).toHaveLength(4);
  });

  /**
   * ⚠⚠ **WRITTEN BECAUSE A MUTANT SURVIVED, and the fixture was why.** The
   * assertion that the box is "unrounded" checked only that it had four
   * elements, and every coordinate in `drawn()` is an integer — so rounding to
   * three places changed nothing and a rounding mutant passed. **Third fixture
   * today that could not distinguish the thing its comment claimed.**
   *
   * Rounding is lossy and a driver that echoed a rounded coordinate back into a
   * command would move geometry. The 5× stub saving does not depend on it.
   */
  it("⚠⚠ does NOT round — a coordinate survives to full precision", () => {
    const d = new Drawing("prec", "P");
    const x = 12.3456789012345;
    d.add(makeLine(d.nextId(), pt(x, 0), pt(x + 1, 1), d.activeLayer));
    approveDrawing("c1", d.id);
    const r = readStubs("c1", d, wide);
    if (!("stubs" in r)) throw new Error("refused");
    expect(r.stubs[0].box[0], "the coordinate was rounded on the way out").toBe(x);
  });

  it("⚠ the AREA bounds it — a region holding nothing returns nothing", () => {
    const d = drawn();
    approveDrawing("c1", d.id);
    const far = readStubs("c1", d, { minX: 1e6, minY: 1e6, maxX: 1e6 + 1, maxY: 1e6 + 1 });
    if (!("stubs" in far)) throw new Error("refused");
    expect(far.stubs).toEqual([]);
    expect(far.total).toBe(0);
    expect(far.truncated).toBe(false);
  });

  it("⚠⚠ caps, and reports the TRUE total so a driver can subdivide", () => {
    const d = new Drawing("many", "Many");
    for (let i = 0; i < STUB_CAP + 37; i++) {
      d.add(makeLine(d.nextId(), pt(i, 0), pt(i, 1), d.activeLayer));
    }
    approveDrawing("c1", d.id);
    const r = readStubs("c1", d, { minX: -1, minY: -1, maxX: 1e6, maxY: 1e6 });
    if (!("stubs" in r)) throw new Error("refused");
    expect(r.stubs).toHaveLength(STUB_CAP);
    // 500 of 537 must be distinguishable from 500 of 500, and the true count is
    // what lets a driver narrow the region rather than guess.
    expect(r.truncated).toBe(true);
    expect(r.total).toBe(STUB_CAP + 37);
  });

  it("does not claim truncation when the region fitted", () => {
    const d = drawn();
    approveDrawing("c1", d.id);
    const r = readStubs("c1", d, wide);
    if (!("stubs" in r)) throw new Error("refused");
    expect(r.truncated).toBe(false);
    expect(r.total).toBe(3);
  });

  it("⚠ states what the query DID, in the answer rather than in documentation", () => {
    const d = drawn();
    approveDrawing("c1", d.id);
    const r = readStubs("c1", d, wide);
    if (!("stubs" in r)) throw new Error("refused");
    // broad-phase means bounds-intersecting, not exact; visible-only means
    // hidden and frozen layers are absent. Neither is guessable.
    expect(r.convention).toBe("broad-phase-visible-only");
  });

  it("⚠ is JSON", () => {
    const d = drawn();
    approveDrawing("c1", d.id);
    const r = readStubs("c1", d, wide);
    expect(JSON.parse(JSON.stringify(r))).toEqual(r);
  });
});

describe("⚠⚠ the record holds the ACCESS and never the geometry", () => {
  it("records what was read, by whom, of which drawing", () => {
    const d = drawn();
    approveDrawing("c1", d.id);
    readSummary("c1", d);
    readEntities("c1", d, [[...d.all()][0].id]);
    const rec = accessRecord();
    expect(rec).toHaveLength(2);
    expect(rec[0]).toMatchObject({ connectionId: "c1", drawingId: d.id, call: "summary", returned: 3 });
    expect(rec[1]).toMatchObject({ call: "entities", returned: 1, requested: 1 });
  });

  it("⚠⚠ contains NO geometry — the fields are a fixed, checkable set", () => {
    const d = drawn();
    approveDrawing("c1", d.id);
    readSummary("c1", d);
    // The whole point of a record a drafter can be shown: it says what was
    // looked at, never what was seen. A coordinate here would make the record
    // itself a copy of the drawing.
    expect(Object.keys(accessRecord()[0]).sort()).toEqual(
      ["at", "call", "connectionId", "drawingId", "requested", "returned", "seq"],
    );
  });

  it("⚠ a REFUSAL is not an access and is not recorded", () => {
    const d = drawn();
    readSummary("c1", d);
    readEntities("c1", d, ["1"]);
    // Recording refusals would put rejected clients in a list of what was read.
    expect(accessRecord()).toEqual([]);
  });

  it("⚠ orders by a monotonic seq, so two reads in one millisecond still order", () => {
    const d = drawn();
    approveDrawing("c1", d.id);
    readSummary("c1", d);
    readSummary("c1", d);
    readSummary("c1", d);
    const seqs = accessRecord().map((a) => a.seq);
    expect(seqs).toEqual([1, 2, 3]);
  });

  it("⚠ is JSON", () => {
    const d = drawn();
    approveDrawing("c1", d.id);
    readSummary("c1", d);
    const rec = accessRecord();
    expect(JSON.parse(JSON.stringify(rec))).toEqual(rec);
  });
});
