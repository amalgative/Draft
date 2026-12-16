import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine } from "../../engine/scene/entity";
import { History } from "../../engine/commands/history";
import type { PdfSheet } from "../../io/pdfImport";
import type { CommandContext, ValueRequest } from "../types";
import { runPdfImport } from "./pdfImportCommand";

function stubContext(answers: {
  points?: { x: number; y: number }[];
  values?: number[];
  echoes?: string[];
}): CommandContext {
  const drawing = new Drawing("d", "Test");
  const history = new History();
  let seq = 0;
  let ptIdx = 0;
  let valIdx = 0;
  return {
    drawing,
    history,
    nextId: () => `id${++seq}`,
    echo: (text: string) => {
      answers.echoes?.push(text);
    },
    getPoint: async () => {
      const p = answers.points?.[ptIdx++];
      return p ? { kind: "point", point: p } : { kind: "cancelled" };
    },
    getValue: async (req: ValueRequest) => {
      const v = answers.values?.[valIdx++];
      if (v !== undefined) return { kind: "value", value: v };
      return req.defaultValue !== undefined
        ? { kind: "value", value: req.defaultValue }
        : { kind: "cancelled" };
    },
  } as unknown as CommandContext;
}

function fakeSheet(page: number, lines: number): PdfSheet {
  return {
    page,
    width: 10,
    height: 8,
    async render() {},
    async countIn() {
      return lines;
    },
    async extractIn(_rect, nextId, layerId) {
      const entities = Array.from({ length: lines }, (_, i) =>
        makeLine(nextId(), { x: i, y: 0 }, { x: i + 1, y: 2 }, layerId),
      );
      return {
        refused: false,
        count: entities.length,
        cap: 5000,
        entities,
        textEntities: 0,
        approximated: 1,
      };
    },
  };
}

describe("pdfImportCommand", () => {
  it("imports vector geometry from a PDF page with base point and scale", async () => {
    const echoes: string[] = [];
    const ctx = stubContext({
      points: [{ x: 10, y: 20 }],
      values: [2, 3], // page 2, scale 3
      echoes,
    });

    const pagesOpened: number[] = [];
    await runPdfImport(ctx, {
      pickFile: async () => "/work/plan.pdf",
      openSheet: async (src) => {
        pagesOpened.push(src.page);
        return { ok: true, sheet: fakeSheet(src.page, 1) };
      },
    });

    expect(pagesOpened).toEqual([2]);
    const ents = [...ctx.drawing.modelSpace().all()];
    expect(ents).toHaveLength(1);
    const line = ents[0]!;
    expect(line.type).toBe("line");
    if (line.type === "line") {
      expect(line.a).toEqual({ x: 10, y: 20 });
      expect(line.b).toEqual({ x: 13, y: 26 });
    }
    expect(echoes.some((e) => e.includes("1"))).toBe(true);
  });

  it("reports empty pages and cap refusals cleanly", async () => {
    const echoes: string[] = [];
    const ctx = stubContext({ points: [{ x: 0, y: 0 }], values: [1], echoes });
    await runPdfImport(ctx, {
      pickFile: async () => "/work/empty.pdf",
      openSheet: async (src) => ({
        ok: true,
        sheet: {
          page: src.page,
          width: 10,
          height: 8,
          render: async () => {},
          countIn: async () => 9000,
          extractIn: async () => ({ refused: true, count: 9000, cap: 5000 }),
        },
      }),
    });
    expect([...ctx.drawing.modelSpace().all()]).toHaveLength(0);
    expect(echoes.some((e) => e.includes("9000") || e.includes("9,000"))).toBe(true);
  });
});
