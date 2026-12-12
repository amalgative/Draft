import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDrawingAt, type OpenTarget } from "../commands/file/fileCommands";
import { resetCloseGuard, unsavedBecause } from "../commands/file/closeGuard";
import { resetDocuments } from "../state/documents";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { historyFor } from "../engine/commands/historyFor";
import {
  DEFAULT_APPEARANCE,
  makeLine,
  type Entity,
  type SolidEntity,
  type SurfaceEntity,
} from "../engine/scene/entity";
import { deserialize, serialize } from "./amdr";
import { amdrWrite } from "../ipc/commands";
import { resetWritten } from "../ipc/browserFiles";
import { resetLanguageSource } from "../i18n/t";
import { pt } from "../engine/geometry/vec";
import { PAPER_SIZES, MODEL_SPACE } from "../engine/scene/layout";
import { rotatedAboutX, WORLD_UCS } from "../engine/scene/ucs";
import { KINDS, PLACEMENTS, solid } from "../engine/geometry/__fixtures__/solidOracle";

/**
 * ⛔⛔ A SOLID's stray `normal` is dropped on OPEN, QUIETLY (decided 2026-10-06;
 * fix/066-ucs-commands).
 *
 * Builds before fix/066-tilted-ucs-solids stamped the tilted UCS's normal onto
 * every solid committed while it was current. It has been inert since that
 * branch (`normalOf` answers the world for a solid), so removing it changes
 * nothing drawn — which is why, unlike the fillet rebuild
 * (`openRebuildsFillets.test.ts`), it says nothing and leaves the drawing
 * UNMODIFIED. Model space, a sheet and a block definition, because the reader
 * parses entities at three sites and a migration reaching two of them is a
 * drawing that opens half-migrated.
 *
 * ⚠ A SURFACE's normal and a planar entity's are KEPT: the first is the only
 * record of a turn `amdr.ts`'s `reviveEntity` explains, and the second is the
 * plane the entity's coordinates are in.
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

const ROOF = rotatedAboutX(WORLD_UCS, Math.PI / 3).normal;
const L = [[0, 0], [12, 0], [12, 3], [4, 3], [4, 9], [0, 9], [0, 0]].map(([x, y], i) => ({ x, y, z: i * 0.25 }));
const MESH = { verts: [0, 0, 0, 12, 0, 1, 0, 9, 2, 12, 3, 0.5], tris: [0, 1, 2, 1, 3, 2] };

/** Every solid kind, each carrying the roof's normal as an old build stamped it. */
const strays = (prefix: string): SolidEntity[] =>
  KINDS.map(({ p }, i) => ({ ...solid(p(), PLACEMENTS[i % 3].extra), id: `${prefix}${i}`, normal: ROOF }) as SolidEntity);

const surface = (): SurfaceEntity =>
  ({
    id: "SURF",
    type: "surface",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    at: pt(100, 50),
    rotation: 0.4,
    file: "f.step",
    name: "L",
    normal: ROOF,
    faces: [{ faceId: 1, surface: { kind: "plane" }, mesh: MESH, rings: [L], worstDeviation: 0, boundaryLimited: false }],
  }) as unknown as SurfaceEntity;

/** A drawing an old build could have saved: stray normals in model space, on a sheet and in a block. */
function oldDrawing(): Drawing {
  const d = new Drawing("saved", "SAVED");
  d.addMany([...strays("M"), surface(), { ...makeLine("LINE", pt(0, 0), pt(5, 5), d.activeLayer), normal: ROOF, elevation: 2 }]);
  d.setBlock({ id: "B", name: "B", basePoint: pt(0, 0), entities: strays("K") });
  const sheet = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
  d.setActiveSpace(sheet.id);
  d.addMany(strays("P"));
  d.setActiveSpace(MODEL_SPACE);
  return d;
}

const json = <T,>(e: T): T => JSON.parse(JSON.stringify(e)) as T;

/** Every solid as the FILE holds it — model space, every sheet, every block — read raw, past the reader. */
function solidsInFile(dto: ReturnType<typeof serialize>): Record<string, unknown>[] {
  // Rows are nullable in the DTO (the reader is lenient); this file writes none.
  const rows: Entity[] = [
    ...dto.entities.map((r) => JSON.parse(r!.data) as Entity),
    ...(dto.layouts ?? []).flatMap((l) => l!.entities.map((r) => JSON.parse(r!.data) as Entity)),
    ...(dto.blocks ?? []).flatMap((b) => JSON.parse(b!.entities) as Entity[]),
  ];
  return rows.filter((e) => e.type === "solid") as unknown as Record<string, unknown>[];
}
const withoutNormal = (e: Entity) => {
  const { normal: _n, ...rest } = json(e);
  return rest;
};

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

describe("⛔⛔ OPEN drops a solid's stray normal, everywhere, and says nothing", () => {
  it("the fixture is what an old build wrote: the field is IN the file", () => {
    // Without this, a reader that never saw the field would pass everything below.
    expect(solidsInFile(serialize(oldDrawing())).filter((s) => "normal" in s).length).toBe(3 * KINDS.length);
  });

  it("no solid in model space, on a sheet or in a block carries one, and nothing else about them changed", () => {
    const saved = oldDrawing();
    const { drawing, rebuiltFillets } = deserialize(json(serialize(saved)), "d");
    expect(rebuiltFillets).toBe(0);
    const model = [...drawing.modelSpace().all()];
    const sheet = drawing.layouts().find((l) => l.name === "Sheet 1")!;
    drawing.setActiveSpace(sheet.id);
    const paper = [...drawing.all()];
    drawing.setActiveSpace(MODEL_SPACE);
    const block = drawing.block("B")!.entities;
    const solids = [...model, ...paper, ...block].filter((e): e is SolidEntity => e.type === "solid");
    expect(solids.length).toBe(3 * KINDS.length);
    for (const s of solids) expect("normal" in s, s.id).toBe(false);
    // Field for field the saved solid, less the one key.
    const before = new Map(
      [...saved.modelSpace().all(), ...saved.block("B")!.entities].map((e) => [e.id, withoutNormal(e)] as const),
    );
    for (const s of [...model, ...block]) if (s.type === "solid") expect(json(s)).toEqual(before.get(s.id));
  });

  it("⚠ a surface's normal and a planar entity's are KEPT", () => {
    const { drawing } = deserialize(json(serialize(oldDrawing())), "d");
    expect(drawing.get("SURF")!.normal).toEqual(ROOF);
    expect(drawing.get("LINE")!.normal).toEqual(ROOF);
  });

  it("through OPEN: no line on the command line, NOT modified, and a re-save writes no solid normal", async () => {
    await amdrWrite("old.amdr", JSON.stringify(serialize(oldDrawing())));
    const echoes: string[] = [];
    const { ctx, drawing } = target(echoes);
    expect(await openDrawingAt(ctx, "old.amdr")).toBe(true);
    expect(echoes.filter((e) => /normal|solid/i.test(e))).toEqual([]);
    expect(drawing.modified).toBe(false);
    expect(drawing.rebuiltOnOpen).toBe(0);
    expect(unsavedBecause(drawing, "old")).toBeNull();
    const written = solidsInFile(serialize(drawing));
    expect(written.length).toBe(3 * KINDS.length);
    expect(written.filter((s) => "normal" in s)).toEqual([]);
  });
});
