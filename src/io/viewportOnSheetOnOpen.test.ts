import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDrawingAt, type OpenTarget } from "../commands/file/fileCommands";
import { resetCloseGuard, unsavedBecause } from "../commands/file/closeGuard";
import { resetDocuments } from "../state/documents";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { historyFor } from "../engine/commands/historyFor";
import { DEFAULT_APPEARANCE, makeLine, type Entity, type ViewportEntity } from "../engine/scene/entity";
import { deserialize, serialize } from "./amdr";
import { amdrWrite } from "../ipc/commands";
import { resetWritten } from "../ipc/browserFiles";
import { resetLanguageSource } from "../i18n/t";
import { pt } from "../engine/geometry/vec";
import { makeViewportFields, MODEL_SPACE, PAPER_SIZES } from "../engine/scene/layout";
import { rotatedAboutX, WORLD_UCS } from "../engine/scene/ucs";

/**
 * ⛔⛔ A layout VIEWPORT's stray `normal` and `elevation` are dropped on OPEN,
 * QUIETLY (fix/066-viewport-stays-on-sheet).
 *
 * A viewport always lies in its sheet's plane at height 0. Earlier builds wrote
 * both fields — MVIEW under ELEV or a tilted UCS, MOVE on a tilted UCS, 3DMOVE
 * upward, ROTATE about a tilted UCS (`viewportStaysOnSheet.test.ts` and
 * `viewportOffSheet.test.ts` measured each) — and Draft persists entities as raw
 * JSON, so a file saved by one holds them. Nothing that draws, plots or exports
 * a sheet reads either field, so dropping them changes nothing on the sheet:
 * it says nothing and leaves the drawing UNMODIFIED, as the solid's stray normal
 * does (`strayNormalOnOpen.test.ts`). What it changes is what read them wrongly
 * — a tilted viewport had no grips.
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

const TILTED = rotatedAboutX(WORLD_UCS, 0.9).normal;

const viewport = (id: string, x: number, extra: Partial<Entity>): ViewportEntity =>
  ({
    id,
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    ...makeViewportFields(pt(x, 80), 120, 80, { target: pt(250, 125), scale: 0.5 }),
    ...extra,
  }) as ViewportEntity;

/** A sheet an old build could have saved: one viewport turned and lifted, one lifted, one clean. */
function oldDrawing(): Drawing {
  const d = new Drawing("saved", "SAVED");
  d.add(makeLine("M", pt(200, 100), pt(300, 150), d.activeLayer));
  const sheet = d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
  d.setActiveSpace(sheet.id);
  d.addMany([
    viewport("TURNED", 100, { normal: TILTED, elevation: 7.8 }),
    viewport("LIFTED", 300, { elevation: 10 }),
    viewport("CLEAN", 500, {}),
    // A line ON the sheet keeps its plane: it is not a viewport.
    { ...makeLine("SHEETLINE", pt(0, 0), pt(5, 5), d.activeLayer), normal: TILTED, elevation: 2 },
  ]);
  d.setActiveSpace(MODEL_SPACE);
  return d;
}

const json = <T,>(e: T): T => JSON.parse(JSON.stringify(e)) as T;

/** The sheet's entities as the FILE holds them, read raw, past the reader. */
function sheetInFile(dto: ReturnType<typeof serialize>): Record<string, unknown>[] {
  return (dto.layouts ?? []).flatMap((l) => l!.entities.map((r) => JSON.parse(r!.data) as Record<string, unknown>));
}

function sheetOf(drawing: Drawing): Entity[] {
  const sheet = drawing.layouts().find((l) => l.name === "Sheet 1")!;
  return [...sheet.space.all()];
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

describe("⛔⛔ OPEN puts every viewport back on its sheet, and says nothing", () => {
  it("the fixture is what an old build wrote: the fields are IN the file", () => {
    // Without this, a reader that never saw the fields would pass everything below.
    const rows = sheetInFile(serialize(oldDrawing()));
    expect(rows.find((r) => r.id === "TURNED")).toMatchObject({ normal: TILTED, elevation: 7.8 });
    expect(rows.find((r) => r.id === "LIFTED")).toMatchObject({ elevation: 10 });
  });

  it("no viewport carries either field, and nothing else about any of them changed", () => {
    const saved = oldDrawing();
    const { drawing } = deserialize(json(serialize(saved)), "d");
    const opened = new Map(sheetOf(drawing).map((e) => [e.id, json(e)] as const));
    for (const e of sheetOf(saved)) {
      if (e.type !== "viewport") continue;
      const { normal: _n, elevation: _z, ...rest } = json(e);
      expect(opened.get(e.id), e.id).toEqual(rest);
    }
  });

  it("⚠ a line on the same sheet keeps its plane and its height", () => {
    const { drawing } = deserialize(json(serialize(oldDrawing())), "d");
    const line = sheetOf(drawing).find((e) => e.id === "SHEETLINE")!;
    expect(line.normal).toEqual(TILTED);
    expect(line.elevation).toBe(2);
  });

  it("what read the stray normal wrongly reads it right: the turned window has its grips back", () => {
    const old = oldDrawing();
    const turned = sheetOf(old).find((e) => e.id === "TURNED")!;
    // The control: on the World UCS the old file's viewport offered none.
    expect(old.grippable(turned)).toBe(false);
    const { drawing } = deserialize(json(serialize(old)), "d");
    expect(drawing.grippable(sheetOf(drawing).find((e) => e.id === "TURNED")!)).toBe(true);
  });

  it("through OPEN: no line on the command line, NOT modified, and a re-save writes neither field", async () => {
    await amdrWrite("old.amdr", JSON.stringify(serialize(oldDrawing())));
    const echoes: string[] = [];
    const { ctx, drawing } = target(echoes);
    expect(await openDrawingAt(ctx, "old.amdr")).toBe(true);
    expect(echoes.filter((e) => /viewport|normal|elevation|sheet/i.test(e))).toEqual([]);
    expect(drawing.modified).toBe(false);
    expect(drawing.rebuiltOnOpen).toBe(0);
    expect(unsavedBecause(drawing, "old")).toBeNull();
    const written = sheetInFile(serialize(drawing)).filter((r) => r.type === "viewport");
    expect(written).toHaveLength(3);
    for (const r of written) {
      expect("normal" in r, String(r.id)).toBe(false);
      expect("elevation" in r, String(r.id)).toBe(false);
    }
  });
});
