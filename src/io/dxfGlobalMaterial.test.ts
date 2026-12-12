import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see dwgLayerInk.test.ts
import { readFileSync } from "node:fs";
import { importDxf } from "./dxfImport";
import { mergeDxfResult } from "../commands/file/mergeImport";
import { amdrJson, deserialize, serialize } from "./amdr";
import { createDrawing, Drawing } from "../engine/scene/drawing";
import { History } from "../engine/commands/history";
import { effectiveMaterial } from "../engine/scene/materialEdit";
import type { EntityId, LineEntity } from "../engine/scene/entity";
import type { CommandDef } from "../commands/types";

/**
 * ⛔ **An ENTITY naming `Global` KEEPS `Global`; only a LAYER's `Global` lands
 * absent** (pinned 2026-10-20).
 *
 * A review claimed the opposite — that Draft turned an entity's `Global` into
 * ByLayer, so on a layer naming Glass the entity silently became Glass — and a
 * fix was ruled on that claim before anyone measured it. Measured, it does not
 * happen: `dxfMaterialTable` maps `Global`'s handle to a real material id, so
 * `materialOf` gives the entity `Global` as its OWN material. Only the LAYER's
 * 347 maps `Global` to absent (`Layer.material`'s "absent means Global").
 *
 * ⚠ The fixture is ezdxf's, with ezdxf's own reading of it beside it
 * (`tools/ezdxfGlobalMaterialFixture.py`): layer `L` names Glass; a LINE at
 * y = 0 names Global and one at y = 1 has no 347.
 */
const FIXTURES = new URL("../../fixtures/dxf-materials/", import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, FIXTURES), "utf8") as string;
const ORACLE = JSON.parse(read("ezdxf-global-entity-R2010.json")) as {
  layers: Record<string, string | null>;
  lines: { y: number; material: string | null }[];
};

function imported(): { drawing: Drawing; said: { text: string; severity?: string }[]; losses: number } {
  const d = createDrawing();
  const said: { text: string; severity?: string }[] = [];
  let n = 0;
  const ctx = {
    drawing: d,
    history: new History(),
    nextId: () => `g${++n}` as EntityId,
    echo: (text: string, severity?: string) => said.push({ text, severity }),
  } as unknown as Parameters<CommandDef["run"]>[0];
  const result = importDxf(read("ezdxf-global-entity-R2010.dxf"), () => ctx.nextId());
  expect(mergeDxfResult(ctx, result, "DXF")).toBe(true);
  // OPEN's door, so what is pinned is what a saved drawing holds.
  const { drawing } = deserialize(JSON.parse(amdrJson(serialize(d))) as unknown, "reopened");
  const opened = createDrawing();
  opened.adoptFrom(drawing);
  return { drawing: opened, said, losses: result.materialLosses.size };
}

describe("⛔ an entity naming Global on a layer naming Glass", () => {
  it("the fixture says what it should: ezdxf reads L → Glass, one line Global, one with none", () => {
    expect(ORACLE).toEqual({
      layers: { L: "Glass" },
      lines: [
        { y: 0, material: "Global" },
        { y: 1, material: null },
      ],
    });
  });

  it("the Global line keeps Global as its OWN material; the plain line is ByLayer and resolves to Glass", () => {
    const { drawing } = imported();
    const nameOf = (id: string | undefined) => (id === undefined ? null : (drawing.material(id)?.name ?? "??missing"));
    expect(nameOf(drawing.layer("L")?.material), "the layer's own material").toBe("Glass");
    const lines = [...drawing.modelSpace().all()].filter((e): e is LineEntity => e.type === "line");
    const at = (y: number) => lines.find((e) => e.a.y === y)!;
    expect(lines).toHaveLength(2);
    // As ezdxf reads each line's own 347…
    for (const { y, material } of ORACLE.lines) {
      expect(nameOf(at(y).material), `line at y=${y}, its own material`).toBe(material);
    }
    // …and what each DRAWS with.
    const layerOf = (id: string) => drawing.layer(id);
    expect(nameOf(effectiveMaterial(at(0), layerOf)), "the Global line became its layer's Glass").toBe("Global");
    expect(nameOf(effectiveMaterial(at(1), layerOf)), "the plain line is not ByLayer").toBe("Glass");
  });

  it("no loss is reported — none happened", () => {
    const { said, losses } = imported();
    expect(losses).toBe(0);
    expect(said.filter((s) => s.severity === "error").map((s) => s.text)).toEqual([]);
  });
});
