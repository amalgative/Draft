import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { deserialize, serialize } from "./amdr";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import type { CommandDef } from "../commands/types";
import { polylineCommand } from "../commands/draw/polyline";
import { extrudeCommand } from "../commands/draw3d/extrudeCommand";
import { revolveCommand } from "../commands/draw3d/revolveCommand";
import { sweepCommand } from "../commands/draw3d/sweepCommand";
import { loftCommand } from "../commands/draw3d/loftCommand";
import { pressPullCommand } from "../commands/draw3d/pressPullCommand";
import { filletSolidCommand } from "../commands/draw3d/filletCommand";
import { copyCommand, mirrorCommand, moveCommand, rotateCommand, scaleCommand } from "../commands/modify/transformCommands";
import { openDrawingAt, type OpenTarget } from "../commands/file/fileCommands";
import { guardUnsavedClose, resetCloseGuard, unsavedBecause } from "../commands/file/closeGuard";
import { resetDocuments } from "../state/documents";
import { historyFor } from "../engine/commands/historyFor";
import { amdrWrite } from "../ipc/commands";
import { resetWritten } from "../ipc/browserFiles";
import { DEFAULT_APPEARANCE, makeCircle, normalOf, type Entity, type SolidEntity } from "../engine/scene/entity";
import { translateEntityInWorld } from "../engine/geometry/transform";
import { planeFrame, unplace } from "../engine/geometry/plane";
import { isOldUprightProfileSolid } from "../engine/scene/profileSolidRepair";
import {
  rotatedAboutX,
  rotatedAboutY,
  rotatedAboutZ,
  ucsFrame,
  withOrigin,
  WORLD_UCS,
  type Ucs,
} from "../engine/scene/ucs";
import { mappedDefect } from "../engine/geometry/__fixtures__/solidOracle";
import { resetLanguageSource, setLanguageSource } from "../i18n/t";

/**
 * Ruled 2026-10-06: OPEN rebuilds the solids an earlier build stood
 * UPRIGHT from an outline on a tilted plane, exactly as it rebuilds old fillets
 * — in the reader, over model space, sheets and blocks; a counted line; the
 * drawing modified, with the reason at every save question.
 *
 * ⛔⛔ **The census of CORRECT solids is the one that matters**: a rebuild of a
 * right body moves it. Every operation kind, on the World UCS and on frames
 * tilted, turned within their plane and lifted, then moved, turned, mirrored
 * (keeping and erasing), scaled and copied — with its sources and detached —
 * opens byte for byte as it was saved, and the detector names none of them.
 *
 * The old files are built as the old builders built them: today's body taken
 * back off its plane — the same entity with no tilt, `at` the base point's
 * IN-PLANE coordinates and `elevation` the source's level (fix/066-extrude-tilted
 * records exactly that difference).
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

const ROOF: Ucs = withOrigin(rotatedAboutX(WORLD_UCS, Math.PI / 6), { x: 2, y: 3, z: 4 });
const SKEW: Ucs = { ...rotatedAboutZ(rotatedAboutY(rotatedAboutX(WORLD_UCS, 0.9), 0.4), 0.5), origin: { x: 2, y: 3, z: 4 } };
const PLAN30: Ucs = withOrigin(rotatedAboutZ(WORLD_UCS, Math.PI / 6), { x: 2, y: 3, z: 1 });

const L = ["0,1", "12,1", "12,4", "4,4", "4,10", "0,10", "Close"];
/** The entities added from now on — what the next command drew. */
const fresh = (h: H) => {
  const ids = new Set([...h.drawing.modelSpace().all()].map((e) => e.id));
  return () => [...h.drawing.modelSpace().all()].filter((e) => !ids.has(e.id) && e.type !== "solid").map((e) => e.id);
};

/**
 * Each kind, made through its command in the CURRENT UCS. Returns the ids
 * that go with the solid when it is transformed — a sweep's path, which is not
 * consumed.
 */
const KINDS: { name: string; make: (h: H, dx: number) => Promise<string[]> }[] = [
  {
    name: "EXTRUDE",
    make: async (h, dx) => {
      const added = fresh(h);
      await drive(h.session, polylineCommand, L.map((q) => (q === "Close" ? q : shift(q, dx))));
      h.drawing.setSelection(added());
      await drive(h.session, extrudeCommand, ["5"]);
      return [];
    },
  },
  {
    name: "REVOLVE (both sides of its axis)",
    make: async (h, dx) => {
      const added = fresh(h);
      await drive(h.session, polylineCommand, L.map((q) => (q === "Close" ? q : shift(q, dx))));
      h.drawing.setSelection(added());
      await drive(h.session, revolveCommand, [shift("-1,-1", dx), shift("20,0", dx)]);
      const again = fresh(h);
      await drive(h.session, polylineCommand, L.map((q) => (q === "Close" ? q : shift(q, dx + 40))));
      h.drawing.setSelection(again());
      await drive(h.session, revolveCommand, [shift("-2,5", dx + 40), shift("-2,0", dx + 40)]);
      return [];
    },
  },
  {
    name: "SWEEP",
    make: async (h, dx) => {
      const added = fresh(h);
      await drive(h.session, polylineCommand, ["-1,0", "1,0", "1,1", "-0.5,1", "-0.5,3", "-1,3", "Close"].map((q) => (q === "Close" ? q : shift(q, dx))));
      const profile = added();
      const pathAdded = fresh(h);
      await drive(h.session, polylineCommand, ["20,0", "40,0", "50,12"].map((q) => shift(q, dx)));
      const path = pathAdded().filter((id) => !profile.includes(id));
      h.drawing.setSelection(profile);
      await drive(h.session, sweepCommand, [shift("30,0", dx)]);
      return path;
    },
  },
  {
    name: "LOFT",
    make: async (h, dx) => {
      await drive(h.session, polylineCommand, L.map((q) => (q === "Close" ? q : shift(q, dx))));
      const z = h.drawing.currentElevation;
      h.drawing.currentElevation = z + 6;
      await drive(h.session, polylineCommand, ["8,6", "13,6", "13,9", "8,9", "Close"].map((q) => (q === "Close" ? q : shift(q, dx))));
      h.drawing.currentElevation = z;
      const running = h.session.run(loftCommand);
      await settle();
      h.session.submitText(shift("6,1", dx));
      await settle();
      h.drawing.currentElevation = z + 6;
      h.session.submitText(shift("13,7", dx));
      await settle();
      h.session.submitText("");
      await settle();
      await settle();
      h.session.cancel();
      await running;
      h.drawing.currentElevation = z;
      return [];
    },
  },
  {
    // PRESSPULL refuses a pick on a tilted UCS, so the outline is drawn in the
    // frame and pulled from the World UCS by clicking it where it is.
    name: "PRESSPULL",
    make: async (h, dx) => {
      const u = h.drawing.ucs.current;
      await drive(h.session, polylineCommand, L.map((q) => (q === "Close" ? q : shift(q, dx))));
      const f = ucsFrame(u);
      const w = { x: u.origin.x + f.x.x * (6 + dx) + f.y.x * 1, y: u.origin.y + f.x.y * (6 + dx) + f.y.y * 1 };
      h.drawing.setUcs(WORLD_UCS);
      await drive(h.session, pressPullCommand, [`${w.x},${w.y}`, "5"]);
      h.drawing.setUcs(u);
      return [];
    },
  },
];
function shift(q: string, dx: number): string {
  const [x, y] = q.split(",").map(Number);
  return `${x! + dx},${y}`;
}

const OPS: { name: string; cmd: CommandDef; answers: string[] }[] = [
  { name: "MOVE", cmd: moveCommand, answers: ["0,0", "6,-3"] },
  { name: "ROTATE", cmd: rotateCommand, answers: ["2,1", "37"] },
  { name: "MIRROR keeping", cmd: mirrorCommand, answers: ["0,0", "3,7", "No"] },
  { name: "MIRROR erasing", cmd: mirrorCommand, answers: ["0,0", "3,7", "Yes"] },
  { name: "SCALE", cmd: scaleCommand, answers: ["2,1", "1.5"] },
  { name: "COPY", cmd: copyCommand, answers: ["0,0", "6,-3", ""] },
];

/** The sources gone: a DETACHED solid, which nothing regenerates and nothing names. */
function detachAll(d: Drawing, ids: readonly string[]) {
  const gone = [...d.modelSpace().all()].filter((e) => e.consumedBy && ids.includes(e.consumedBy)).map((e) => e.id);
  d.remove(gone);
}

const FRAMES: { name: string; u: Ucs }[] = [
  { name: "World", u: WORLD_UCS },
  { name: "the roof", u: ROOF },
  { name: "a frame tilted, turned in its plane and lifted", u: SKEW },
  { name: "a plan frame turned 30° and lifted", u: PLAN30 },
];

describe("⛔⛔ CORRECT solids from this build open exactly as saved — no false positives", () => {
  for (const { name: frame, u } of FRAMES) {
    for (const k of KINDS) {
      it(`${k.name} on ${frame}: made, then every transform with its sources and detached`, async () => {
        const h = harness();
        h.drawing.setUcs(u);
        // One untouched, then one per transform with its sources, then one per
        // transform detached — each made apart from the others.
        let dx = 0;
        const groups: { solids: string[]; extra: string[] }[] = [];
        const make = async () => {
          const before = new Set(live(h.drawing).map((s) => s.id));
          const extra = await k.make(h, dx);
          dx += 100;
          const solids = live(h.drawing).map((s) => s.id).filter((id) => !before.has(id));
          expect(solids.length, h.echoes.slice(-2).join(" / ")).toBeGreaterThan(0);
          groups.push({ solids, extra });
          return { solids, extra };
        };
        await make();
        for (const detached of [false, true]) {
          for (const op of OPS) {
            const g = await make();
            if (detached) detachAll(h.drawing, g.solids);
            h.drawing.setSelection([...g.solids, ...g.extra]);
            await drive(h.session, op.cmd, op.answers);
          }
        }
        h.drawing.setUcs(WORLD_UCS);
        const solids = [...h.drawing.modelSpace().all()].filter((e): e is SolidEntity => e.type === "solid");
        // ⚠ The detector asked directly first, so a failure names the solid.
        for (const s of solids) expect(isOldUprightProfileSolid(s, (id) => h.drawing.get(id)), `${s.id} ${s.primitive.kind}`).toBe(false);
        const before = byId(h.drawing);
        const { drawing: opened, rebuiltProfileSolids, rebuiltFillets } = reopen(h.drawing);
        expect(rebuiltProfileSolids).toBe(0);
        expect(rebuiltFillets).toBe(0);
        expect(byId(opened)).toEqual(before);
        expect(opened.modified).toBe(false);
      });
    }
  }
});

it("⚠ a SWEEP of an outline on the roof along a path in PLAN is upright today, and is not named", async () => {
  // The body goes on the PATH's plane; the outline's tilt says nothing about
  // where it stands. Reading the outline's plane here would rebuild it.
  const h = harness();
  h.drawing.setUcs(ROOF);
  await drive(h.session, polylineCommand, ["-1,0", "1,0", "1,1", "-0.5,1", "-0.5,3", "-1,3", "Close"]);
  const profile = [...h.drawing.modelSpace().all()].map((e) => e.id);
  h.drawing.setUcs(WORLD_UCS);
  await drive(h.session, polylineCommand, ["20,0", "40,0", "50,12"]);
  h.drawing.setSelection(profile);
  await drive(h.session, sweepCommand, ["30,0"]);
  const [s] = live(h.drawing);
  expect(s?.tilt).toBeUndefined();
  expect(isOldUprightProfileSolid(s!, (id) => h.drawing.get(id))).toBe(false);
  const before = byId(h.drawing);
  const { drawing: opened, rebuiltProfileSolids } = reopen(h.drawing);
  expect(rebuiltProfileSolids).toBe(0);
  expect(byId(opened)).toEqual(before);
});

// ── Old files ────────────────────────────────────────────────────────────────

/** The plane-and-level source of today's solid, as the repair reads it. */
function sourceOf(d: Drawing, s: SolidEntity): Entity {
  const p = s.primitive;
  if (p.kind === "sweep") return d.get(p.pathId)!;
  if (p.kind === "loft") return d.get(p.sections[0]!.id)!;
  return d.get((p as { profileId: string }).profileId)!;
}

/** Today's solid, taken back off its plane the way the old builder left it. */
function asOldBuilt(d: Drawing, s: SolidEntity): SolidEntity {
  const src = sourceOf(d, s);
  const f = planeFrame(normalOf(src));
  const { point, elevation } = unplace({ x: s.at.x, y: s.at.y, z: s.elevation ?? 0 }, f);
  const { tilt: _t, ...rest } = s;
  const old: SolidEntity = { ...rest, at: point, elevation };
  if (Math.abs(elevation) < 1e-12) delete old.elevation;
  return old;
}

describe("⛔ an OLD file's upright solids are rebuilt onto their plane", () => {
  for (const { name: frame, u } of FRAMES.filter((f) => f.u !== WORLD_UCS && f.u !== PLAN30)) {
    for (const k of KINDS) {
      // An old sweep was read with no roll; on a frame turned in its plane
      // today's has one, so the comparison is made where the roll is 0.
      if (k.name === "SWEEP" && u === SKEW) continue;
      it(`${k.name} on ${frame}: rebuilt to today's body, counted, and the rest left alone`, async () => {
        const h = harness();
        h.drawing.setUcs(u);
        await k.make(h, 0);
        // A correct control beside it, which must not move.
        await k.make(h, 200);
        h.drawing.setUcs(WORLD_UCS);
        const all = live(h.drawing);
        // Made in order: the first half is the one taken back off its plane.
        const old = all.slice(0, all.length / 2);
        const control = all.slice(all.length / 2);
        expect(old.length).toBeGreaterThan(0);
        for (const s of old) h.drawing.replace(asOldBuilt(h.drawing, s));
        for (const s of old) expect(isOldUprightProfileSolid(h.drawing.get(s.id)!, (id) => h.drawing.get(id))).toBe(true);
        const { drawing: opened, rebuiltProfileSolids } = reopen(h.drawing);
        expect(rebuiltProfileSolids).toBe(old.length);
        for (const s of old) {
          const got = opened.get(s.id) as SolidEntity;
          expect(mappedDefect(s, got, (q) => q, { reflection: false, curved: s.primitive.kind !== "extrusion" && s.primitive.kind !== "loft" })).toBeNull();
        }
        for (const s of control) expect(json(opened.get(s.id))).toEqual(json(s));
      });
    }
  }

  it("⚠ in a BLOCK and on a SHEET too — every reader gets the repair", async () => {
    const h = harness();
    h.drawing.setUcs(ROOF);
    await KINDS[0]!.make(h, 0);
    h.drawing.setUcs(WORLD_UCS);
    const [s] = live(h.drawing);
    const profile = h.drawing.get((s!.primitive as { profileId: string }).profileId)!;
    const old = asOldBuilt(h.drawing, s!);
    const doc = json(serialize(h.drawing)) as { blocks?: unknown[]; entities: unknown[] };
    // The same pair as a block's contents.
    doc.blocks = [...(doc.blocks ?? []), { id: "B1", name: "OLD", basePoint: { x: 0, y: 0 }, entities: JSON.stringify([old, profile]) }];
    const { drawing: opened, rebuiltProfileSolids } = deserialize(doc, "back");
    // Model space holds today's correct pair, untouched; the block's old one is rebuilt.
    expect(rebuiltProfileSolids).toBe(1);
    const block = opened.block("B1")!;
    const got = block.entities.find((e) => e.id === s!.id) as SolidEntity;
    expect(mappedDefect(s!, got, (q) => q, { reflection: false, curved: false })).toBeNull();
  });

  it("a FILLET an old build made on such a solid moves with it, and is counted", async () => {
    const run = async (old: boolean) => {
      const h = harness();
      h.drawing.setUcs(ROOF);
      await KINDS[0]!.make(h, 0);
      h.drawing.setUcs(WORLD_UCS);
      const [s] = live(h.drawing);
      if (old) h.drawing.replace(asOldBuilt(h.drawing, s!));
      h.drawing.setSelection([s!.id]);
      await drive(h.session, filletSolidCommand, ["0.5"]);
      return h;
    };
    const [today, old] = [await run(false), await run(true)];
    const want = live(today.drawing)[0]!;
    expect(want.primitive.kind).toBe("fillet");
    const { drawing: opened, rebuiltProfileSolids, rebuiltFillets } = reopen(old.drawing);
    expect(rebuiltProfileSolids).toBe(2);
    expect(rebuiltFillets).toBe(0);
    const got = live(opened)[0]!;
    expect(mappedDefect(want, got, (q) => q, { reflection: false, curved: false })).toBeNull();
  });

  it("⚠ a fillet MOVED off such a solid stays where it was put, and neither repair touches it", async () => {
    // The source is rebuilt; the fillet no longer sits on it, so its place is
    // the drafter's. ⚠ With the repairs run the other way round, the fillet
    // repair read it as having lost its source's tilt (mutation-checked).
    const h = harness();
    h.drawing.setUcs(ROOF);
    await KINDS[0]!.make(h, 0);
    h.drawing.setUcs(WORLD_UCS);
    const [s] = live(h.drawing);
    h.drawing.replace(asOldBuilt(h.drawing, s!));
    h.drawing.setSelection([s!.id]);
    await drive(h.session, filletSolidCommand, ["0.5"]);
    const fillet = live(h.drawing)[0]!;
    const moved = { ...fillet, at: { x: fillet.at.x + 40, y: fillet.at.y } };
    h.drawing.replace(moved);
    const { drawing: opened, rebuiltProfileSolids, rebuiltFillets } = reopen(h.drawing);
    expect(rebuiltProfileSolids).toBe(1);
    expect(rebuiltFillets).toBe(0);
    expect(json(opened.get(fillet.id))).toEqual(json(moved));
  });

  it("an old pair MOVED in the old build is rebuilt from where its outline is now", async () => {
    // MOVE carries the outline, so the outline says where the body belongs —
    // not the old body's `at`, which that build moved in PLAN.
    const delta = { x: 7, y: -4, z: 2 };
    const run = async (old: boolean) => {
      const h = harness();
      h.drawing.setUcs(ROOF);
      await KINDS[0]!.make(h, 0);
      h.drawing.setUcs(WORLD_UCS);
      const [s] = live(h.drawing);
      if (old) h.drawing.replace(asOldBuilt(h.drawing, s!));
      const pair = [...h.drawing.modelSpace().all()].filter((e) => e.id === s!.id || e.consumedBy === s!.id);
      // The world translation both builds' MOVE applies (`translateEntityInWorld`).
      for (const e of pair) h.drawing.replace(translateEntityInWorld(e, delta));
      return h;
    };
    const [today, old] = [await run(false), await run(true)];
    const { drawing: opened, rebuiltProfileSolids } = reopen(old.drawing);
    expect(rebuiltProfileSolids).toBe(1);
    expect(mappedDefect(live(today.drawing)[0]!, live(opened)[0]!, (q) => q, { reflection: false, curved: false })).toBeNull();
  });

  it("⚠ an upright solid naming a tilted outline it does NOT consume is detached, and is not named", () => {
    // A merged or hand-edited file can point a solid at an outline that is not
    // its own; only a CONSUMED source says where an old builder put the body.
    const h = harness();
    const outline = { ...makeCircle("P", { x: 0, y: 0 }, 2, "0"), normal: ROOF.normal };
    const solid = {
      id: "S",
      type: "solid",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      at: { x: 0, y: 0 },
      rotation: 0,
      primitive: { kind: "extrusion", profileId: "P", loop: [{ x: 2, y: 0 }, { x: 0, y: 2 }, { x: -2, y: 0 }, { x: 2, y: 0 }], height: 3 },
    } as SolidEntity;
    h.drawing.addMany([outline, solid]);
    expect(isOldUprightProfileSolid(solid, (id) => h.drawing.get(id))).toBe(false);
    h.drawing.replace({ ...outline, consumedBy: "S" });
    expect(isOldUprightProfileSolid(solid, (id) => h.drawing.get(id))).toBe(true);
  });
});

// ── Through OPEN: the line, the flag, the save question ─────────────────────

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

/** A file with `n` old upright extrusions on the roof. */
async function seed(path: string, n: number): Promise<void> {
  const h = harness();
  h.drawing.setUcs(ROOF);
  for (let i = 0; i < n; i++) await KINDS[0]!.make(h, 30 * i);
  h.drawing.setUcs(WORLD_UCS);
  for (const s of live(h.drawing)) h.drawing.replace(asOldBuilt(h.drawing, s));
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

  it("one: the singular line; modified; the reason at the close guard", async () => {
    await seed("one.amdr", 1);
    const echoes: string[] = [];
    const { ctx, drawing } = target(echoes);
    await openDrawingAt(ctx, "one.amdr");
    expect(echoes).toContain(
      "info: Rebuilt 1 solid that an earlier version of Draft had stood upright instead of on the tilted plane its outline was drawn on. Save the drawing to keep the repair.",
    );
    expect(drawing.modified).toBe(true);
    expect(drawing.rebuiltOnOpenByKind).toEqual({ fillets: 0, profileSolids: 1, revolves: 0 });
    const why =
      "\"one\" was changed when it opened — Draft rebuilt 1 solid that an earlier version had stood upright instead of on the tilted plane its outline was drawn on. Save to keep the repair.";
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
      "info: Rebuilt 3 solids that an earlier version of Draft had stood upright instead of on the tilted plane their outlines were drawn on. Save the drawing to keep the repair.",
    );
    setLanguageSource(() => "fr-FR");
    const fr: string[] = [];
    const { ctx, drawing } = target(fr);
    await openDrawingAt(ctx, "three.amdr");
    expect(fr).toContain(
      "info: 3 solides, dressés à la verticale par une version antérieure de Draft au lieu d'être posés sur le plan incliné de leur contour, ont été reconstruits. Enregistrez le dessin pour conserver la réparation.",
    );
    expect(unsavedBecause(drawing, "trois")).toBe(
      "\"trois\" a été modifié à l'ouverture — Draft a reconstruit 3 solides qu'une version antérieure avait dressés à la verticale au lieu de les poser sur le plan incliné de leur contour. Enregistrez pour conserver la réparation.",
    );
  });
});
