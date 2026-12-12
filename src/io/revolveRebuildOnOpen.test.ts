import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { deserialize, serialize } from "./amdr";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import type { CommandDef } from "../commands/types";
import { polylineCommand, rectangleCommand } from "../commands/draw/polyline";
import { revolveCommand } from "../commands/draw3d/revolveCommand";
import { filletSolidCommand } from "../commands/draw3d/filletCommand";
import { copyCommand, mirrorCommand, moveCommand, rotateCommand, scaleCommand } from "../commands/modify/transformCommands";
import { openDrawingAt, type OpenTarget } from "../commands/file/fileCommands";
import { guardUnsavedClose, resetCloseGuard, unsavedBecause } from "../commands/file/closeGuard";
import { resetDocuments } from "../state/documents";
import { historyFor } from "../engine/commands/historyFor";
import { amdrWrite } from "../ipc/commands";
import { resetWritten } from "../ipc/browserFiles";
import { normalOf, solidFacesOf, type Entity, type SolidEntity } from "../engine/scene/entity";
import { planeFrame, unplace } from "../engine/geometry/plane";
import { profilePoint, type RevolutionParams } from "../engine/scene/solid";
import { isOldFlippedRevolve, isOldUprightProfileSolid } from "../engine/scene/profileSolidRepair";
import { farSideSectionBefore066 } from "../engine/scene/revolve";
import { rotatedAboutX, rotatedAboutY, rotatedAboutZ, withOrigin, WORLD_UCS, type Ucs } from "../engine/scene/ucs";
import { mappedDefect, sameVertexSet } from "../engine/geometry/__fixtures__/solidOracle";
import { resetLanguageSource, setLanguageSource } from "../i18n/t";

/**
 * Ruled 2026-10-06: OPEN rebuilds the REVOLVEs an earlier build
 * stored flipped end for end along their axis — every revolve of a profile on
 * the RIGHT of its axis, until fix/066-tilted-followups — through the same
 * mechanism as the old fillets and the old upright profile solids, as a kind
 * of its own.
 *
 * ⛔⛔ **The census of CORRECT revolves is the one that matters.** Both sides
 * of the axis, every frame, then moved, turned, mirrored (keeping and
 * erasing), scaled and copied with their profiles and detached: the detector
 * names none, and each opens byte for byte, unmodified.
 *
 * The old files are made from today's body flipped as the old builder flipped
 * it — each section point's `t` negated, in the PROFILE's own order (today
 * stores the far side reversed) — which is checked once against the old
 * builder's own output: 0.6.5's REVOLVE, run from `git archive v0.6.5-beta`,
 * stores exactly that section for the same profile and axis (measured on this
 * branch, recorded rather than repeated: the old code is not importable here).
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

type H = ReturnType<typeof harness>;
function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: (s) => echoes.push(s) });
  return { drawing, session, echoes };
}
async function drive(session: CommandSession, cmd: CommandDef, lines: readonly string[]) {
  const running = session.run(cmd);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  await settle();
  session.cancel();
  await settle();
  await running;
}
const live = (d: Drawing): SolidEntity[] =>
  [...d.modelSpace().all()].filter((e): e is SolidEntity => e.type === "solid" && !e.consumedBy);
const json = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const reopen = (d: Drawing) => deserialize(json(serialize(d)), "back");
const byId = (d: Drawing) => new Map([...d.all()].map((e) => [e.id, json(e)]));
const get = (d: Drawing) => (id: string) => d.get(id);

const ROOF: Ucs = withOrigin(rotatedAboutX(WORLD_UCS, Math.PI / 6), { x: 2, y: 3, z: 4 });
const SKEW: Ucs = { ...rotatedAboutZ(rotatedAboutY(rotatedAboutX(WORLD_UCS, 0.9), 0.4), 0.5), origin: { x: 2, y: 3, z: 4 } };
const PLAN30: Ucs = withOrigin(rotatedAboutZ(WORLD_UCS, Math.PI / 6), { x: 2, y: 3, z: 1 });
const FRAMES: { name: string; u: Ucs }[] = [
  { name: "World", u: WORLD_UCS },
  { name: "the roof", u: ROOF },
  { name: "a frame tilted, turned in its plane and lifted", u: SKEW },
  { name: "a plan frame turned 30° and lifted", u: PLAN30 },
];

const L = ["0,1", "12,1", "12,4", "4,4", "4,10", "0,10", "Close"];
const shift = (q: string, dx: number) => {
  const [x, y] = q.split(",").map(Number);
  return `${x! + dx},${y}`;
};

/** The axes, each with the side of it the L lies on. */
const AXES: { name: string; answers: (dx: number) => string[]; far: boolean }[] = [
  { name: "near side, two points", answers: (dx) => [shift("-1,-1", dx), shift("20,0", dx)], far: false },
  // Typed bottom to top beside the L, the axis runs up its LEFT, so the L is on its right.
  { name: "far side, two points bottom to top", answers: (dx) => [shift("-2,0", dx), shift("-2,5", dx)], far: true },
  { name: "near side, two points top to bottom", answers: (dx) => [shift("-2,5", dx), shift("-2,0", dx)], far: false },
  { name: "far side, Y", answers: () => ["Y"], far: true },
  { name: "near side, X", answers: () => ["X"], far: false },
];

/** An L revolved about `axis`, drawn `dx` along; returns the new solid's id. */
async function revolveL(h: H, axis: (dx: number) => string[], dx: number): Promise<string> {
  const before = new Set([...h.drawing.modelSpace().all()].map((e) => e.id));
  await drive(h.session, polylineCommand, L.map((q) => (q === "Close" ? q : shift(q, dx))));
  h.drawing.setSelection([...h.drawing.modelSpace().all()].filter((e) => !before.has(e.id)).map((e) => e.id));
  await drive(h.session, revolveCommand, axis(dx));
  const made = live(h.drawing).find((s) => !before.has(s.id));
  if (!made) throw new Error(`not revolved: ${h.echoes.slice(-2).join(" / ")}`);
  return made.id;
}

/**
 * Today's revolve as the old builder stored it: flipped end for end — `t`
 * negated — with the section in the profile's own order, which today's far
 * side reverses.
 */
function asOldFlipped(s: SolidEntity): SolidEntity {
  const p = s.primitive as RevolutionParams;
  const section = [...p.section].reverse().map((q) => profilePoint({ alongAxis: -q.t, outFromAxis: q.r }));
  return { ...s, primitive: { ...p, section } };
}

const OPS: { name: string; cmd: CommandDef; answers: string[] }[] = [
  { name: "MOVE", cmd: moveCommand, answers: ["0,0", "6,-3"] },
  { name: "ROTATE", cmd: rotateCommand, answers: ["2,1", "37"] },
  { name: "MIRROR keeping", cmd: mirrorCommand, answers: ["0,0", "3,7", "No"] },
  { name: "MIRROR erasing", cmd: mirrorCommand, answers: ["0,0", "3,7", "Yes"] },
  { name: "SCALE", cmd: scaleCommand, answers: ["2,1", "1.5"] },
  { name: "COPY", cmd: copyCommand, answers: ["0,0", "6,-3", ""] },
];

describe("⛔⛔ CORRECT revolves open exactly as saved — no false positives", () => {
  for (const { name: frame, u } of FRAMES) {
    for (const axis of AXES) {
      it(`${axis.name}, on ${frame}: made, then every transform with its profile and detached`, async () => {
        const h = harness();
        h.drawing.setUcs(u);
        let dx = 0;
        await revolveL(h, axis.answers, (dx += 60));
        for (const detached of [false, true]) {
          for (const op of OPS) {
            const id = await revolveL(h, axis.answers, (dx += 60));
            if (detached) h.drawing.remove([...h.drawing.modelSpace().all()].filter((e) => e.consumedBy === id).map((e) => e.id));
            h.drawing.setUcs(WORLD_UCS);
            h.drawing.setSelection([id]);
            await drive(h.session, op.cmd, op.answers);
            h.drawing.setUcs(u);
          }
        }
        const solids = [...h.drawing.modelSpace().all()].filter((e): e is SolidEntity => e.type === "solid");
        expect(solids.length).toBeGreaterThanOrEqual(13);
        for (const s of solids) expect(isOldFlippedRevolve(s, get(h.drawing)), s.id).toBe(false);
        const before = byId(h.drawing);
        const { drawing: opened, rebuiltRevolves, rebuiltProfileSolids, rebuiltFillets } = reopen(h.drawing);
        expect([rebuiltRevolves, rebuiltProfileSolids, rebuiltFillets]).toEqual([0, 0, 0]);
        expect(byId(opened)).toEqual(before);
        expect(opened.modified).toBe(false);
      });
    }
  }

  it("⚠ a FILLET of a correct far-side revolve is left alone", async () => {
    const h = harness();
    const id = await revolveL(h, AXES[1]!.answers, 0);
    h.drawing.setSelection([id]);
    await drive(h.session, filletSolidCommand, ["0.5"]);
    expect(live(h.drawing)[0]!.primitive.kind).toBe("fillet");
    const before = byId(h.drawing);
    const { drawing: opened, rebuiltRevolves } = reopen(h.drawing);
    expect(rebuiltRevolves).toBe(0);
    expect(byId(opened)).toEqual(before);
  });
});

describe("⛔ an OLD file's flipped revolves are rebuilt by today's rule", () => {
  for (const { name: frame, u } of FRAMES.filter((f) => f.u === WORLD_UCS || f.u === PLAN30)) {
    for (const axis of AXES.filter((a) => a.far)) {
      it(`${axis.name}, on ${frame}: rebuilt to today's body, through its own profile; a correct one beside it untouched`, async () => {
        const h = harness();
        h.drawing.setUcs(u);
        const oldId = await revolveL(h, axis.answers, 0);
        const okId = await revolveL(h, axis.answers, 80);
        h.drawing.setUcs(WORLD_UCS);
        const today = h.drawing.get(oldId) as SolidEntity;
        const old = asOldFlipped(today);
        h.drawing.replace(old);
        // The old body really is flipped: it misses its own profile's corners.
        const profile = [...h.drawing.modelSpace().all()].find((e) => e.consumedBy === oldId)!;
        expect(mappedDefect(today, old, (q) => q, { reflection: false, curved: true })).not.toBeNull();
        expect(isOldFlippedRevolve(h.drawing.get(oldId)!, get(h.drawing))).toBe(true);
        const control = json(h.drawing.get(okId));
        const { drawing: opened, rebuiltRevolves } = reopen(h.drawing);
        expect(rebuiltRevolves).toBe(1);
        expect(mappedDefect(today, opened.get(oldId) as SolidEntity, (q) => q, { reflection: false, curved: true })).toBeNull();
        expect(json(opened.get(okId))).toEqual(control);
        void profile;
      });
    }
  }

  it("⚠ a profile symmetric along its axis — which the old rule got right — is not named", async () => {
    // A rectangle −3…3 along X below the X axis: flipped end for end, it is itself.
    const h = harness();
    await drive(h.session, rectangleCommand, ["-3,-5", "3,-2"]);
    h.drawing.setSelection([...h.drawing.modelSpace().all()].map((e) => e.id));
    await drive(h.session, revolveCommand, ["X"]);
    const s = live(h.drawing)[0]!;
    h.drawing.replace(asOldFlipped(s));
    expect(isOldFlippedRevolve(h.drawing.get(s.id)!, get(h.drawing))).toBe(false);
    const { rebuiltRevolves } = reopen(h.drawing);
    expect(rebuiltRevolves).toBe(0);
  });

  it("⚠ a far-side section that is NEITHER rule's — no evidence of the old defect — is not named", async () => {
    // The repair rebuilds only what the old rule demonstrably stored; a section
    // that disagrees with today's reading for some other reason is the drafter's.
    const h = harness();
    const id = await revolveL(h, AXES[1]!.answers, 0);
    const s = h.drawing.get(id) as SolidEntity;
    const p = s.primitive as RevolutionParams;
    const other = { ...s, primitive: { ...p, section: p.section.map((q) => profilePoint({ alongAxis: q.t + 1, outFromAxis: q.r })) } };
    h.drawing.replace(other);
    expect(isOldFlippedRevolve(h.drawing.get(id)!, get(h.drawing))).toBe(false);
    expect(reopen(h.drawing).rebuiltRevolves).toBe(0);
  });

  it("⚠ an old flipped section beside an outline it does NOT consume is not named", async () => {
    const h = harness();
    const id = await revolveL(h, AXES[1]!.answers, 0);
    // ⚠ The outline first: replacing it regenerates the solid, which would
    // overwrite the old section put there before it.
    const profile = [...h.drawing.modelSpace().all()].find((e) => e.consumedBy === id)!;
    h.drawing.replace({ ...profile, consumedBy: "someone-else" } as Entity);
    h.drawing.replace(asOldFlipped(h.drawing.get(id) as SolidEntity));
    expect(isOldFlippedRevolve(h.drawing.get(id)!, get(h.drawing))).toBe(false);
    // …and the same pair, consumed, is named: the test can see the difference.
    h.drawing.replace({ ...profile } as Entity);
    h.drawing.replace(asOldFlipped(h.drawing.get(id) as SolidEntity));
    expect(isOldFlippedRevolve(h.drawing.get(id)!, get(h.drawing))).toBe(true);
  });

  it("the old rule, by hand: a profile below the X axis → t and r both negated, in its own order; above it → none", () => {
    const below = [{ x: 1, y: -2 }, { x: 4, y: -2 }, { x: 4, y: -5 }];
    expect(farSideSectionBefore066(below, { x: 0, y: 0 }, 0)!.map((q) => [q.t, q.r])).toEqual([[-1, 2], [-4, 2], [-4, 5]]);
    expect(farSideSectionBefore066(below.map((q) => ({ x: q.x, y: -q.y })), { x: 0, y: 0 }, 0)).toBeNull();
    // Crossing the axis, or lying on it: no section by either rule.
    expect(farSideSectionBefore066([{ x: 1, y: -2 }, { x: 4, y: 2 }, { x: 4, y: -5 }], { x: 0, y: 0 }, 0)).toBeNull();
    expect(farSideSectionBefore066([{ x: 1, y: 0 }, { x: 4, y: 0 }], { x: 0, y: 0 }, 0)).toBeNull();
  });

  it("⚠ a fillet ALREADY of today's body beside an old source comes out of both repairs as today's", async () => {
    /**
     * The two repairs compose here, and this is the case that shows it. The
     * fillet repair runs first and sees a revolution fillet lying outside its
     * (flipped) source — its "frame" signature — so it rebuilds the fillet from
     * that source, flipped; this repair then flips both back. The end is
     * today's fillet either way, which is what matters, and both say so.
     *
     * ⚠ So the span check here (flip only a mesh along the OLD body) is an
     * EQUIVALENT mutant while the fillet repair runs first: every fillet it can
     * see has been made to agree with its source. It is kept for the one path
     * that repair leaves a mesh alone on — the kernel refusing the rebuild.
     */
    const h = harness();
    const id = await revolveL(h, AXES[1]!.answers, 0);
    h.drawing.setSelection([id]);
    await drive(h.session, filletSolidCommand, ["1"]);
    const want = live(h.drawing)[0]!;
    const src = [...h.drawing.modelSpace().all()].find((e) => e.id === id) as SolidEntity;
    h.drawing.replace(asOldFlipped(src));
    // ⚠ A fillet follows its source since 2026-10-20, so the line above rounded
    // the OLD body; the state this case is about is a fillet of TODAY's, so it
    // is put back after — as an old file would have saved it.
    h.drawing.replace(want);
    const { drawing: opened, rebuiltRevolves, rebuiltFillets } = reopen(h.drawing);
    expect([rebuiltFillets, rebuiltRevolves]).toEqual([1, 2]);
    expect(sameFilletBody(want, opened.get(want.id) as SolidEntity)).toBeNull();
  });

  it("⚠ a DETACHED old revolve — its profile gone — cannot be told, and keeps what it is", async () => {
    const h = harness();
    const id = await revolveL(h, AXES[1]!.answers, 0);
    const old = asOldFlipped(h.drawing.get(id) as SolidEntity);
    h.drawing.replace(old);
    h.drawing.remove([...h.drawing.modelSpace().all()].filter((e) => e.consumedBy === id).map((e) => e.id));
    const { drawing: opened, rebuiltRevolves } = reopen(h.drawing);
    expect(rebuiltRevolves).toBe(0);
    expect(json(opened.get(id))).toEqual(json(old));
  });

  it("a FILLET an old build made on a flipped revolve is flipped with it — the fillet of today's body", async () => {
    const run = async (old: boolean) => {
      const h = harness();
      const id = await revolveL(h, AXES[1]!.answers, 0);
      if (old) h.drawing.replace(asOldFlipped(h.drawing.get(id) as SolidEntity));
      h.drawing.setSelection([id]);
      await drive(h.session, filletSolidCommand, ["1"]);
      return h;
    };
    const [today, old] = [await run(false), await run(true)];
    const want = live(today.drawing)[0]!;
    expect(want.primitive.kind).toBe("fillet");
    // The old fillet really is the flipped one.
    expect(sameFilletBody(want, live(old.drawing)[0]!)).not.toBeNull();
    const { drawing: opened, rebuiltRevolves, rebuiltFillets } = reopen(old.drawing);
    expect(rebuiltRevolves).toBe(2);
    expect(rebuiltFillets).toBe(0);
    const got = live(opened)[0]!;
    expect(sameFilletBody(want, got)).toBeNull();
    // Faced out, with its volume.
    expect(signedVolumeOf(got)).toBeCloseTo(signedVolumeOf(want), 6);
  });

  it("⚠ a revolve both UPRIGHT on a tilted plane and flipped is rebuilt once, as the tilted kind", async () => {
    const h = harness();
    h.drawing.setUcs(ROOF);
    const id = await revolveL(h, AXES[1]!.answers, 0);
    h.drawing.setUcs(WORLD_UCS);
    const today = h.drawing.get(id) as SolidEntity;
    const profile = [...h.drawing.modelSpace().all()].find((e) => e.consumedBy === id)!;
    // Upright, at the axis origin's in-plane coordinates, and flipped.
    const f = planeFrame(normalOf(profile));
    const { point, elevation } = unplace({ x: today.at.x, y: today.at.y, z: today.elevation ?? 0 }, f);
    const { tilt: _t, ...rest } = asOldFlipped(today);
    h.drawing.replace({ ...rest, at: point, elevation } as SolidEntity);
    expect(isOldUprightProfileSolid(h.drawing.get(id)!, get(h.drawing))).toBe(true);
    const { drawing: opened, rebuiltRevolves, rebuiltProfileSolids } = reopen(h.drawing);
    expect([rebuiltProfileSolids, rebuiltRevolves]).toEqual([1, 0]);
    expect(mappedDefect(today, opened.get(id) as SolidEntity, (q) => q, { reflection: false, curved: true })).toBeNull();
  });

  it("⚠ in a BLOCK too — every reader gets the repair", async () => {
    const h = harness();
    const id = await revolveL(h, AXES[1]!.answers, 0);
    const today = h.drawing.get(id) as SolidEntity;
    const profile = [...h.drawing.modelSpace().all()].find((e) => e.consumedBy === id)!;
    const doc = json(serialize(h.drawing)) as { blocks?: unknown[] };
    doc.blocks = [...(doc.blocks ?? []), { id: "B1", name: "OLD", basePoint: { x: 0, y: 0 }, entities: JSON.stringify([asOldFlipped(today), profile]) }];
    const { drawing: opened, rebuiltRevolves } = deserialize(doc, "back");
    expect(rebuiltRevolves).toBe(1);
    const got = opened.block("B1")!.entities.find((e) => e.id === id) as SolidEntity;
    expect(mappedDefect(today, got, (q) => q, { reflection: false, curved: true })).toBeNull();
  });
});

describe("⚠⚠ FILLET rounds what REVOLVE made — it refused every one", () => {
  /**
   * Found writing the fillet case above (fix/066-revolve-rebuild): REVOLVE
   * stores its section CLOSED, the kernel read the repeat as a side of length
   * zero, and FILLET refused every revolved solid with "This solid has no size
   * in at least one direction" — the extrusion defect of b8eaa816 a second time.
   * Every revolution fillet test built its section by hand, open.
   *
   * Pappus, by hand: the 10 × 4 rectangle t 2…12, r 1…5 turned about X has
   * volume 2π·40·3; each of its four corners loses (1 − π/4)·ρ² at a centroid
   * ρ(10 − 3π)/(12 − 3π) in from each side — two at r 1, two at r 5.
   */
  it("RECTANGLE 2,1 12,5, REVOLVE X, FILLET 0.5: the hand-derived volume", async () => {
    const h = harness();
    await drive(h.session, rectangleCommand, ["2,1", "12,5"]);
    h.drawing.setSelection([...h.drawing.modelSpace().all()].map((e) => e.id));
    await drive(h.session, revolveCommand, ["X"]);
    h.drawing.setSelection([live(h.drawing)[0]!.id]);
    await drive(h.session, filletSolidCommand, ["0.5"]);
    const f = live(h.drawing)[0]!;
    expect(f.primitive.kind, h.echoes.slice(-1)[0]).toBe("fillet");
    const rho = 0.5;
    const a = (1 - Math.PI / 4) * rho * rho;
    const c = (rho * (10 - 3 * Math.PI)) / (12 - 3 * Math.PI);
    const byHand = 2 * Math.PI * (40 * 3 - 2 * a * (1 + c) - 2 * a * (5 - c));
    expect(Math.abs(signedVolumeOf(f) - byHand) / byHand).toBeLessThan(1e-3);
  });
});

/**
 * Is `b` the body `a` is — for two kernel FILLET meshes? Their WORLD vertices as
 * a set (the kernel faces a revolution from a phase fixed along its axis, so a
 * mesh mirrored along the axis lands on the same vertices), and the signed
 * volume, which a mesh wound inside out fails. ⚠ Not `mappedDefect`'s surface
 * search: on these meshes it took a minute under load (measured), and the
 * vertex set is the stricter question here anyway.
 */
function sameFilletBody(a: SolidEntity, b: SolidEntity): string | null {
  const [fa, fb] = [solidFacesOf(a), solidFacesOf(b)];
  const set = sameVertexSet(fb.flat(), fa.flat());
  if (set) return set;
  const [va, vb] = [signedVolumeOf(a), signedVolumeOf(b)];
  return vb > 0 && Math.abs(va - vb) <= 1e-9 * va ? null : `volume ${vb} where ${va}`;
}

function signedVolumeOf(s: SolidEntity): number {
  let six = 0;
  for (const f of solidFacesOf(s, 0.01)) {
    for (let k = 1; k + 1 < f.length; k++) {
      const [a, b, c] = [f[0]!, f[k]!, f[k + 1]!];
      six += a.x * (b.y * c.z - b.z * c.y) - a.y * (b.x * c.z - b.z * c.x) + a.z * (b.x * c.y - b.y * c.x);
    }
  }
  return six / 6;
}

// ── Through OPEN ─────────────────────────────────────────────────────────────

class MemoryStorage {
  private map = new Map<string, string>();
  getItem = (k: string): string | null => this.map.get(k) ?? null;
  setItem = (k: string, v: string): void => void this.map.set(k, v);
  removeItem = (k: string): void => void this.map.delete(k);
  clear = (): void => this.map.clear();
  key = (i: number): string | null => [...this.map.keys()][i] ?? null;
  get length(): number {
    return this.map.size;
  }
}

function target(echoes: string[]): { ctx: OpenTarget; drawing: Drawing } {
  const drawing = new Drawing("opened", "OPENED");
  const session = new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
  const ctx = {
    drawing,
    versions: session.versions,
    history: historyFor(drawing),
    echo: (s: string, level?: string) => echoes.push(`${level ?? "info"}: ${s}`),
  } as unknown as OpenTarget;
  return { ctx, drawing };
}

async function seed(path: string, n: number): Promise<void> {
  const h = harness();
  for (let i = 0; i < n; i++) {
    const id = await revolveL(h, AXES[1]!.answers, 60 * i);
    h.drawing.replace(asOldFlipped(h.drawing.get(id) as SolidEntity));
  }
  await amdrWrite(path, JSON.stringify(serialize(h.drawing)));
}

describe("OPEN says it, the drawing opens modified, and every save question says why", () => {
  beforeEach(() => {
    (globalThis as { localStorage?: unknown }).localStorage = new MemoryStorage();
    resetWritten();
    resetDocuments();
    resetCloseGuard();
  });
  afterEach(resetLanguageSource);

  it("one: the singular line; modified, as its own kind; the reason at the close guard", async () => {
    await seed("one.amdr", 1);
    const echoes: string[] = [];
    const { ctx, drawing } = target(echoes);
    await openDrawingAt(ctx, "one.amdr");
    expect(echoes).toContain(
      "info: Rebuilt 1 revolved solid that an earlier version of Draft had flipped end for end along its axis. Save the drawing to keep the repair.",
    );
    expect(drawing.modified).toBe(true);
    expect(drawing.rebuiltOnOpenByKind).toEqual({ fillets: 0, profileSolids: 0, revolves: 1 });
    const why =
      "\"one\" was changed when it opened — Draft rebuilt 1 revolved solid that an earlier version had flipped end for end along its axis. Save to keep the repair.";
    expect(unsavedBecause(drawing, "one")).toBe(why);
    drawing.name = "one";
    const said: string[] = [];
    expect(guardUnsavedClose(drawing, (s) => said.push(s))).toBe(false);
    expect(said[1]).toBe(why);
    drawing.markSaved();
    expect(unsavedBecause(drawing, "one")).toBeNull();
  });

  it("three: the plural, in English and in French", async () => {
    await seed("three.amdr", 3);
    const en: string[] = [];
    await openDrawingAt(target(en).ctx, "three.amdr");
    expect(en).toContain(
      "info: Rebuilt 3 revolved solids that an earlier version of Draft had flipped end for end along their axes. Save the drawing to keep the repair.",
    );
    setLanguageSource(() => "fr-FR");
    const fr: string[] = [];
    const { ctx, drawing } = target(fr);
    await openDrawingAt(ctx, "three.amdr");
    expect(fr).toContain(
      "info: 3 solides de révolution, retournés bout pour bout le long de leurs axes par une version antérieure de Draft, ont été reconstruits. Enregistrez le dessin pour conserver la réparation.",
    );
    expect(unsavedBecause(drawing, "trois")).toBe(
      "\"trois\" a été modifié à l'ouverture — Draft a reconstruit 3 solides de révolution qu'une version antérieure avait retournés bout pour bout le long de leurs axes. Enregistrez pour conserver la réparation.",
    );
  });
});

export type { Entity };
