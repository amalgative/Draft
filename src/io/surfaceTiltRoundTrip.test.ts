import { beforeEach, describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { historyFor } from "../engine/commands/historyFor";
import { openDrawingAt, type OpenTarget } from "../commands/file/fileCommands";
import { resetDocuments } from "../state/documents";
import { amdrRead, amdrWrite } from "../ipc/commands";
import { resetWritten } from "../ipc/browserFiles";
import { deserialize, SCHEMA_VERSION, serialize } from "./amdr";
import type { SurfaceEntity } from "../engine/scene/entity";
import { surfaceWorldRings, surfaceWorldTriangles } from "../engine/scene/surface";
import { SURFACE_PLACEMENTS, sheet } from "../engine/geometry/__fixtures__/surfaceOracle";

/**
 * ⛔ A tilted surface survives SAVE and the real OPEN path — `openDrawingAt`,
 * which pours the file through `adoptFrom` — and an OLD file, which has no tilt
 * field, opens upright (feat/066-surface-tilt).
 *
 * ⚠ Through OPEN and not `deserialize` alone: `adoptFrom` once dropped most of a
 * drawing on OPEN while every `deserialize` test stayed green.
 *
 * ⚠⚠ Not a format bump, by `amdr.ts`'s own criterion — measured against
 * `git archive v0.6.5-beta` (see the note beside `SCHEMA_VERSION`): 0.6.5 opens
 * this file, carries the field through a re-save untouched, and draws the
 * surface upright.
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

const PATH = "tilted-surface.amdr";

async function throughOpen(saved: Drawing): Promise<{ opened: Drawing; echoes: string[] }> {
  (globalThis as { localStorage?: unknown }).localStorage = new MemoryStorage();
  resetWritten();
  await amdrWrite(PATH, JSON.stringify(serialize(saved)));
  const opened = new Drawing("opened", "OPENED");
  const session = new CommandSession(opened, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
  const echoes: string[] = [];
  const ctx = {
    drawing: opened,
    versions: session.versions,
    history: historyFor(opened),
    echo: (s: string, level?: string) => echoes.push(`${level ?? "info"}: ${s}`),
  } as unknown as OpenTarget;
  expect(await openDrawingAt(ctx, PATH)).toBe(true);
  return { opened, echoes };
}

beforeEach(() => {
  resetDocuments();
});

describe("⛔ .amdr: a surface's tilt and elevation round-trip through SAVE and OPEN", () => {
  it("every placement comes back as it was written, placed where it was", async () => {
    const saved = new Drawing("saved", "SAVED");
    const ids = SURFACE_PLACEMENTS.map((p, i) => {
      const e = { ...sheet(p.extra), id: `S${i}`, layerId: saved.activeLayer } as SurfaceEntity;
      saved.add(e);
      return e.id;
    });
    const { opened, echoes } = await throughOpen(saved);
    expect(echoes.filter((e) => e.startsWith("error"))).toEqual([]);
    for (const id of ids) {
      const a = saved.get(id) as SurfaceEntity;
      const b = opened.get(id) as SurfaceEntity;
      expect(b, `${id} did not come back`).toBeDefined();
      expect(JSON.parse(JSON.stringify(b))).toEqual(JSON.parse(JSON.stringify(a)));
      expect(surfaceWorldRings(b)).toEqual(surfaceWorldRings(a));
      expect(surfaceWorldTriangles(b)).toEqual(surfaceWorldTriangles(a));
    }
    // ⚠ The control: the tilted one really did carry a tilt into the file.
    const json = (await amdrRead(PATH))!;
    const row = deserialize(JSON.parse(json), "x").drawing.get("S2") as SurfaceEntity;
    expect(row.tilt).toEqual(SURFACE_PLACEMENTS[2].extra.tilt);
    expect(row.elevation).toBe(SURFACE_PLACEMENTS[2].extra.elevation);
  });

  it("an upright surface writes NO tilt field — a drawing that never tilts is the file it was", () => {
    const saved = new Drawing("saved", "SAVED");
    saved.add({ ...sheet(SURFACE_PLACEMENTS[1].extra), id: "U", layerId: saved.activeLayer });
    expect(JSON.stringify(serialize(saved))).not.toMatch(/\\"tilt\\"/);
    // ⚠ The control: the same probe FINDS a tilted one, so the negative above is not blind.
    saved.add({ ...sheet(SURFACE_PLACEMENTS[2].extra), id: "T", layerId: saved.activeLayer });
    expect(JSON.stringify(serialize(saved))).toMatch(/\\"tilt\\"/);
  });

  it("⚠ the format version is unchanged by a tilted surface", () => {
    const saved = new Drawing("saved", "SAVED");
    saved.add({ ...sheet(SURFACE_PLACEMENTS[2].extra), id: "T", layerId: saved.activeLayer });
    expect(serialize(saved).version).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBe(3);
  });

  it("an OLD file's surface — no tilt field at all — opens UPRIGHT", async () => {
    const saved = new Drawing("saved", "SAVED");
    // Exactly what a build before the tilt wrote: the entity carries no such key.
    const old = { ...sheet(SURFACE_PLACEMENTS[1].extra), id: "OLD", layerId: saved.activeLayer } as SurfaceEntity;
    expect("tilt" in old).toBe(false);
    saved.add(old);
    const { opened } = await throughOpen(saved);
    const back = opened.get("OLD") as SurfaceEntity;
    expect(back.tilt).toBeUndefined();
    // Upright: each ring point is the stored one turned by the bearing, raised by the elevation.
    const [c, s] = [Math.cos(old.rotation), Math.sin(old.rotation)];
    const p = old.faces[0].rings[0][4];
    const w = surfaceWorldRings(back)[0][4];
    expect(w.x).toBeCloseTo(old.at.x + p.x * c - p.y * s, 12);
    expect(w.y).toBeCloseTo(old.at.y + p.x * s + p.y * c, 12);
    expect(w.z).toBeCloseTo((old.elevation ?? 0) + p.z, 12);
  });
});
