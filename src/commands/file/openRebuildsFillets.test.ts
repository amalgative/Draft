import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDrawingAt, type OpenTarget } from "./fileCommands";
import { guardUnsavedClose, resetCloseGuard, unsavedBecause } from "./closeGuard";
import { resetDocuments } from "../../state/documents";
import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../session";
import { historyFor } from "../../engine/commands/historyFor";
import { DEFAULT_APPEARANCE, type SolidEntity } from "../../engine/scene/entity";
import { serialize } from "../../io/amdr";
import { amdrWrite } from "../../ipc/commands";
import { resetWritten } from "../../ipc/browserFiles";
import { featureEdges, meshFaces, type SolidPrimitive } from "../../engine/scene/solid";
import { filletSolidMesh, kernelFrameShift } from "../../engine/scene/fillet";
import { chamferPlan } from "../../engine/scene/chamfer";
import { resetLanguageSource, setLanguageSource } from "../../i18n/t";
import { pt } from "../../engine/geometry/vec";

/**
 * OPEN rebuilds the filleted solids an earlier build saved out of place, SAYS
 * so on the command line, and leaves the drawing MODIFIED — with the reason
 * given at every save question, since "unsaved changes" on a drawing that was
 * only opened would otherwise read as a defect (decided 2026-10-03).
 *
 * ⚠ Through `openDrawingAt`, not `deserialize`: the reader's count is only
 * worth anything if OPEN acts on it, and the instance OPEN keeps is not the one
 * `deserialize` returns.
 */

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

const WEDGE = { kind: "wedge", length: 40, width: 30, height: 20 } as SolidPrimitive;

/** A drawing with `n` wedges, each consumed by a fillet — as the OLD builder or today's wrote it. */
async function seed(path: string, n: number, old: boolean): Promise<void> {
  const saved = new Drawing("saved", "SAVED");
  for (let i = 0; i < n; i++) {
    const src: SolidEntity = {
      id: `S${i}`,
      type: "solid",
      layerId: saved.activeLayer,
      ...DEFAULT_APPEARANCE,
      at: pt(60 * i, 0),
      rotation: 0,
      primitive: WEDGE,
      consumedBy: `F${i}`,
    };
    const out = filletSolidMesh(WEDGE, 1);
    if (!out.ok) throw new Error("refused");
    const s = kernelFrameShift(WEDGE);
    // The old builder stored the kernel's mesh unmoved — corner at the origin.
    const mesh = old ? { verts: out.mesh.verts.map((v, k) => v - [s.x, s.y, s.z][k % 3]), tris: out.mesh.tris } : out.mesh;
    const plan = old
      ? featureEdges(meshFaces(mesh, src.at, 0, 0), { x: 0, y: 0, z: 1 }).map((e) => e.map((q) => ({ x: q.x - src.at.x, y: q.y - src.at.y })))
      : chamferPlan(mesh);
    const fillet: SolidEntity = {
      ...src,
      id: `F${i}`,
      consumedBy: undefined,
      primitive: { kind: "fillet", sourceId: src.id, radius: 1, mesh, plan },
    };
    saved.addMany([src, fillet]);
  }
  await amdrWrite(path, JSON.stringify(serialize(saved)));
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

beforeEach(() => {
  (globalThis as { localStorage?: unknown }).localStorage = new MemoryStorage();
  resetWritten();
  resetDocuments();
  resetCloseGuard();
});
afterEach(resetLanguageSource);

describe("OPEN rebuilds old fillets, says so, and leaves the drawing modified", () => {
  it("⚠ the control: a file of CORRECT fillets opens clean — no line, not modified", async () => {
    await seed("good.amdr", 2, false);
    const echoes: string[] = [];
    const { ctx, drawing } = target(echoes);
    expect(await openDrawingAt(ctx, "good.amdr")).toBe(true);
    expect(echoes.some((e) => /filleted solid/.test(e))).toBe(false);
    expect(drawing.modified).toBe(false);
    expect(drawing.rebuiltOnOpen).toBe(0);
    expect(unsavedBecause(drawing, "good")).toBeNull();
  });

  it("one old fillet: a counted line in the singular, and the drawing is modified", async () => {
    await seed("one.amdr", 1, true);
    const echoes: string[] = [];
    const { ctx, drawing } = target(echoes);
    await openDrawingAt(ctx, "one.amdr");
    expect(echoes).toContain(
      "info: Rebuilt 1 filleted solid that an earlier version of Draft had saved out of place. Save the drawing to keep the repair.",
    );
    expect(drawing.modified).toBe(true);
    expect(drawing.rebuiltOnOpen).toBe(1);
    // And the body is where its wedge is: centred, not cornered.
    const f = drawing.get("F0") as SolidEntity;
    const xs = (f.primitive as { mesh: { verts: number[] } }).mesh.verts.filter((_, k) => k % 3 === 0);
    expect(Math.max(...xs)).toBeLessThanOrEqual(20 + 1e-9);
  });

  it("three: the plural, in English and in French", async () => {
    await seed("three.amdr", 3, true);
    const en: string[] = [];
    await openDrawingAt(target(en).ctx, "three.amdr");
    expect(en).toContain(
      "info: Rebuilt 3 filleted solids that an earlier version of Draft had saved out of place. Save the drawing to keep the repair.",
    );
    setLanguageSource(() => "fr-FR");
    const fr: string[] = [];
    await openDrawingAt(target(fr).ctx, "three.amdr");
    expect(fr).toContain(
      "info: 3 solides avec congés, enregistrés mal placés par une version antérieure de Draft, ont été reconstruits. Enregistrez le dessin pour conserver la réparation.",
    );
  });

  it("⚠⚠ the save question SAYS why — the tab's ✕ guard, and the dialog's note", async () => {
    await seed("ask.amdr", 2, true);
    const { ctx, drawing } = target([]);
    await openDrawingAt(ctx, "ask.amdr");
    const why =
      "\"ask\" was changed when it opened — Draft rebuilt 2 filleted solids that an earlier version had saved out of place. Save to keep the repair.";
    expect(unsavedBecause(drawing, "ask")).toBe(why);
    const said: string[] = [];
    drawing.name = "ask";
    expect(guardUnsavedClose(drawing, (s) => said.push(s))).toBe(false);
    expect(said[1]).toBe(why);
  });

  it("a SAVE clears the reason: the file now holds the rebuilt bodies", async () => {
    await seed("save.amdr", 1, true);
    const { ctx, drawing } = target([]);
    await openDrawingAt(ctx, "save.amdr");
    drawing.markSaved();
    expect(drawing.modified).toBe(false);
    expect(drawing.rebuiltOnOpen).toBe(0);
    expect(unsavedBecause(drawing, "save")).toBeNull();
  });
});
