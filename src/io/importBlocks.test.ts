import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
import { readFileSync } from "node:fs";
import { importDxf } from "./dxfImport";
import { importDwg } from "./dwgImport";
import { isReservedBlockName, isSpaceBlockName, keepDrafterBlocks } from "./importBlocks";
import { mergeDxf } from "../commands/file/mergeImport";
import { createDrawing } from "../engine/scene/drawing";
import { History } from "../engine/commands/history";
import { makeBlockRefFields, type BlockDefinition } from "../engine/scene/block";
import type { Entity } from "../engine/scene/entity";
import type { CommandDef } from "../commands/types";
import { JOB, corpusPath, itPrivate, realName } from "../testing/privateFixtures";

/**
 * ⛔⛔ **ONLY THE DRAFTER'S BLOCKS COME IN** (0.6.7) — `importBlocks.ts`.
 *
 * Found by driving the AppImage: IMPORT `fixtures/ezdxf-dimstyles.dxf`
 * reported 10 block definitions — its `*Model_Space`, four arrowheads and five
 * `*D` dimension pictures, none a block anyone made — and a DXF saved from that
 * and imported again reported 20.
 */

const FIXTURES = new URL("../../fixtures/", import.meta.url);
let n = 0;
const nextId = () => `k${++n}`;

const block = (id: string, entities: Entity[] = []): BlockDefinition => ({ id, name: id, basePoint: { x: 0, y: 0 }, entities }) as BlockDefinition;
const ref = (definitionId: string): Entity =>
  ({ id: nextId(), layerId: "0", ...makeBlockRefFields(definitionId, { x: 0, y: 0 }) }) as Entity;

describe("⛔ which blocks are the drafter's", () => {
  it("names: a space, an anonymous block and a standard arrowhead are reserved; a drafter's is not", () => {
    expect(["*Model_Space", "*Paper_Space", "*PAPER_SPACE3"].every(isSpaceBlockName)).toBe(true);
    expect(["*D12", "*U3", "*X1", "_ARCHTICK", "_open", "_ClosedFilled"].every(isReservedBlockName)).toBe(true);
    expect(["DOOR", "_MY_ARROW", "X-TBLK-24x36", "Model_Space"].some(isReservedBlockName)).toBe(false);
  });

  it("⛔ an unplaced drafter's block stays; an unplaced reserved one goes; a placed one — and what IT places — stays", () => {
    const result = keepDrafterBlocks({
      entities: [ref("*U7"), ref("_DOT")],
      layouts: [],
      blocks: [
        block("*Model_Space"),
        block("DOOR"),
        block("*D3"),
        block("_OPEN"),
        block("*U7", [ref("*U8")]),
        block("*U8"),
        block("_DOT"),
      ],
    });
    expect(result.blocks.map((b) => b.id)).toEqual(["DOOR", "*U7", "*U8", "_DOT"]);
  });

  it("⚠ a drafter's block that places an anonymous one keeps it", () => {
    const result = keepDrafterBlocks({ entities: [], layouts: [], blocks: [block("TITLE", [ref("*U9")]), block("*U9")] });
    expect(result.blocks.map((b) => b.id)).toEqual(["TITLE", "*U9"]);
  });
});

describe("⛔⛔ the drive that found it", () => {
  const TEXT = readFileSync(new URL("ezdxf-dimstyles.dxf", FIXTURES), "utf8") as string;

  it("⛔ ezdxf's dimension-style file brings NO blocks — its spaces, arrowheads and *D pictures are not blocks", () => {
    expect(importDxf(TEXT, nextId).blocks.map((b) => b.id)).toEqual([]);
  });

  it("⛔ and IMPORT says so: no 'block definitions' in the sentence", () => {
    const said: string[] = [];
    const drawing = createDrawing();
    const ctx = { drawing, history: new History(), nextId, echo: (t: string) => said.push(t) } as unknown as Parameters<CommandDef["run"]>[0];
    expect(mergeDxf(ctx, TEXT, "DXF")).toBe(true);
    expect(drawing.blocks()).toEqual([]);
    expect(said.find((s) => s.startsWith("Imported"))).not.toMatch(/block definition/);
  });
});

describe("⛔⛔ the reference application's twins", () => {
  const PAIRS: [string, string][] = [
    ["basement.dwg", "basement_v1.dxf"],
    [realName(`${JOB}.dwg`), realName(`${JOB}.dxf`)],
    ["Amalagtive_template.dwt", "Amalagtive_template.dxf"],
  ];
  for (const [dwgName, dxfName] of PAIRS) {
    itPrivate(`${dwgName.length}-character pair: no space, no arrowhead, and every anonymous block placed`, [corpusPath(dwgName), corpusPath(dxfName)], () => {
      for (const r of [
        importDwg(new Uint8Array(readFileSync(corpusPath(dwgName))), nextId)!,
        importDxf(readFileSync(corpusPath(dxfName), "latin1") as string, nextId),
      ]) {
        const ids = r.blocks.map((b) => b.id);
        expect(ids.length).toBeGreaterThan(10);
        expect(ids.filter(isSpaceBlockName)).toEqual([]);
        expect(ids.filter((id) => !id.startsWith("*") && isReservedBlockName(id))).toEqual([]);
        const placed = new Set(
          [...r.entities, ...r.blocks.flatMap((b) => b.entities), ...r.layouts.flatMap((l) => l.entities)]
            .filter((e) => e.type === "blockref")
            .map((e) => (e as Entity & { definitionId: string }).definitionId),
        );
        expect(ids.filter((id) => id.startsWith("*") && !placed.has(id))).toEqual([]);
        // ⚠ Not vacuous: the drawing has placed anonymous blocks, and they stayed.
        expect(ids.some((id) => id.startsWith("*"))).toBe(true);
      }
    });
  }
});
