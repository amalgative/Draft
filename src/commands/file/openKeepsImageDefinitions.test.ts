import { beforeEach, describe, expect, it } from "vitest";
import { openDrawingAt } from "./fileCommands";
import { resetDocuments } from "../../state/documents";
import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../session";
import { historyFor } from "../../engine/commands/historyFor";
import { DEFAULT_APPEARANCE, type Entity } from "../../engine/scene/entity";
import { deserialize, serialize } from "../../io/amdr";
import type { OpenTarget } from "./fileCommands";
import { amdrRead, amdrWrite } from "../../ipc/commands";
import { resetWritten } from "../../ipc/browserFiles";

/**
 * ⛔⛔ **OPEN lost every image definition** (found 2026-09-23 by the materials
 * agent, MEASURED: 1 after `deserialize`, 0 after OPEN).
 *
 * The file held the table and `deserialize` restored it; `adoptFrom` — the seam
 * that pours the loaded drawing into the live one — had no line for it. So every
 * picture in an opened drawing drew as its empty placeholder frame, and the
 * first SAVE wrote `imageDefs: []`, making the loss permanent on disk.
 *
 * ⚠⚠ **Through `openDrawingAt`, not `deserialize`.** Every existing image test
 * asserted on `deserialize`'s output, which is the OTHER instance — the one the
 * app throws away. That is exactly how this stayed green.
 *
 * ⚠ With no Tauri runtime `amdrRead` is the BROWSER reader — since W2 the real
 * `.amdr` format, from the tab's file store (it read a localStorage slot).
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

const PATH = "site-photo.amdr";

const placement = (id: string, x: number): Entity =>
  ({
    id,
    type: "image",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    definitionId: "img1",
    at: { x, y: 0 },
    u: { x: 40, y: 0 },
    v: { x: 0, y: 30 },
    brightness: 50,
    contrast: 50,
    fade: 0,
    shown: true,
  }) as unknown as Entity;

/** Two placements of ONE picture, on "disk". */
async function seed(): Promise<Drawing> {
  const saved = new Drawing("saved", "SAVED");
  saved.setImageDef({
    id: "img1",
    path: "/site/photo.jpg",
    size: { width: 800, height: 600 },
    loaded: true,
  });
  saved.addMany([placement("p1", 0), placement("p2", 100)]);
  (globalThis as { localStorage?: unknown }).localStorage = new MemoryStorage();
  resetWritten();
  // ⚠ A real `.amdr` since W2 (it was JSON in the localStorage slot).
  await amdrWrite(PATH, JSON.stringify(serialize(saved)));
  return saved;
}

function target(echoes: string[]): { ctx: OpenTarget; drawing: Drawing } {
  const drawing = new Drawing("opened", "OPENED");
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  const ctx = {
    drawing,
    versions: session.versions,
    history: historyFor(drawing),
    echo: (s: string, level?: string) => echoes.push(`${level ?? "info"}: ${s}`),
  } as unknown as OpenTarget;
  return { ctx, drawing };
}

beforeEach(() => {
  resetDocuments();
});

describe("⛔⛔ OPEN keeps a drawing's image definitions", () => {
  it("⚠ the control: the FILE holds the definition, and the reader restores it", async () => {
    // Without this a green below could mean the fixture never wrote one.
    await seed();
    // ⚠ Read back out of the `.amdr` the seed wrote — the FILE, not the DTO.
    const json = (await amdrRead(PATH))!;
    const { drawing: loaded } = deserialize(JSON.parse(json), "x");
    expect(loaded.imageDefs()).toHaveLength(1);
  });

  it("⛔⛔ the definition and both placements survive, and each placement resolves", async () => {
    await seed();
    const echoes: string[] = [];
    const { ctx, drawing } = target(echoes);
    expect(await openDrawingAt(ctx, PATH)).toBe(true);

    expect(drawing.imageDefs(), "OPEN dropped the image definition table").toHaveLength(1);
    expect(drawing.imageDef("img1")?.path).toBe("/site/photo.jpg");
    expect(drawing.imageDef("img1")?.size).toEqual({ width: 800, height: 600 });

    const images = [...drawing.modelSpace().all()].filter((e) => e.type === "image");
    expect(images).toHaveLength(2);
    for (const e of images) {
      const id = (e as unknown as { definitionId: string }).definitionId;
      expect(drawing.imageDef(id), `placement ${e.id} names no definition after OPEN`).toBeDefined();
    }
  });

  it("⚠ nothing is reported lost — the open is clean, not merely quiet", async () => {
    await seed();
    const echoes: string[] = [];
    const { ctx } = target(echoes);
    await openDrawingAt(ctx, PATH);
    // ⚠ Every line OPEN printed, at its level: `someDamaged` is an ERROR line,
    // and so is every other way this open could have said it fell short.
    expect(echoes.length, "OPEN printed nothing, so silence proves nothing").toBeGreaterThan(0);
    expect(echoes.filter((s) => s.startsWith("error:"))).toEqual([]);
  });

  it("⛔ and a SAVE after the OPEN still writes the definition, so the loss is not made permanent", async () => {
    await seed();
    const { ctx, drawing } = target([]);
    await openDrawingAt(ctx, PATH);
    const again = JSON.parse(JSON.stringify(serialize(drawing))) as { imageDefs?: unknown[] };
    expect(again.imageDefs).toHaveLength(1);
  });
});
