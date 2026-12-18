import { afterEach, describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { makeLine } from "../engine/scene/entity";
import { defaultLayers } from "../engine/scene/layer";
import { historyFor } from "../engine/commands/historyFor";
import { registry } from "../commands/registry";
import { eraseCommand } from "../commands/modify/erase";
import {
  documentKindOf,
  resetDocuments,
  setActiveDocument,
  addDocument,
  tabLabel,
} from "../state/documents";
import { CommandSession } from "../commands/session";
import { initNewBimDocument, loadBimWorkspace, openBimDocumentInto, serializeBimDocument } from "./loader";
import {
  getBimState,
  hasBimState,
  newBimModel,
  setBimState,
  subscribeBimState,
} from "./state/bimDocumentStore";
import { syncEmitted } from "./element/sync";
import { makeView } from "./views/view";
import { DISTANCE_PARAMETER } from "./element/opening";
import { makeSheet, TITLEBLOCK_FIELDS, type Titleblock } from "./views/sheet";

function makeSession(drawing: Drawing): CommandSession {
  return new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
}

afterEach(() => {
  resetDocuments();
});

describe("BIM Phase 2 integration — side-by-side tabs, scoped commands, ERASE hook, .ambd DTO", () => {
  it("isolates .amdr and .ambd documents side-by-side with scoped alias resolution and tab labels", async () => {
    await loadBimWorkspace();

    const cad = new Drawing("cad-1", "Detail");
    cad.setLayers(defaultLayers());
    const bim = new Drawing("bim-1", "Tower");
    bim.setLayers(defaultLayers());
    await initNewBimDocument(bim);

    const cadSession = makeSession(cad);
    const bimSession = makeSession(bim);
    addDocument({ drawing: cad, session: cadSession });
    addDocument({ drawing: bim, session: bimSession });

    expect(documentKindOf(cad)).toBe("amdr");
    expect(documentKindOf(bim)).toBe("ambd");
    expect(tabLabel(cad)).toBe("Detail");
    expect(tabLabel(bim)).toBe("Tower (BIM)");

    setActiveDocument(cad.id);
    expect(registry.resolve("grid")?.id).toBe("settings.grid");
    expect(registry.resolve("publish")?.id).toBe("layout.publish");

    setActiveDocument(bim.id);
    expect(registry.resolve("grid")?.id).toBe("bim.grid");
    expect(registry.resolve("publish")?.id).toBe("bim.publish");

    cadSession.dispose();
    bimSession.dispose();
  });

  it("deletes parent BIM element + hosted openings in one undo step via eraseCommand hook without affecting CAD", async () => {
    await loadBimWorkspace();

    const drawing = new Drawing("bim-erase", "House");
    drawing.setLayers(defaultLayers());
    await initNewBimDocument(drawing);
    const state = getBimState(drawing)!;
    const model = state.model;
    const level = model.levels()[0]!;

    const wt = model.mint();
    model.addType({
      id: wt,
      category: "wall",
      name: "W200",
      parameters: [{ name: "thickness", kind: "length", binding: "type" }],
      values: { thickness: 200 },
    });
    const dt = model.mint();
    model.addType({
      id: dt,
      category: "door",
      name: "D900",
      parameters: [],
      values: { width: 900, height: 2100 },
    });

    const wallId = model.mint();
    expect(
      model.addElement({
        id: wallId,
        category: "wall",
        typeId: wt,
        host: { kind: "level", id: level.id },
        level: level.id,
        location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 5000, y: 0 } },
        parameters: {},
      }),
    ).toBeNull();
    const doorId = model.mint();
    expect(
      model.addElement({
        id: doorId,
        category: "door",
        typeId: dt,
        host: { kind: "element", id: wallId },
        level: level.id,
        parameters: { [DISTANCE_PARAMETER]: 2500, width: 900 },
      }),
    ).toBeNull();

    syncEmitted(drawing, model, "Wall + Door");
    const emittedDoorEntity = [...drawing.modelSpace().all()].find((e) =>
      e.generatedBy?.includes(wallId),
    );
    expect(emittedDoorEntity).toBeDefined();

    drawing.setSelection([emittedDoorEntity!.id]);
    const echoes: string[] = [];
    const session = makeSession(drawing);
    await eraseCommand.run({
      drawing,
      echo: (msg: string) => echoes.push(msg),
      refuse: () => {},
      getPoint: async () => ({ kind: "cancelled" }),
      getString: async () => ({ kind: "cancelled" }),
      getValue: async () => ({ kind: "cancelled" }),
      getSelection: async () => ({ kind: "selection", ids: [...drawing.selected] }),
      erase: (ids: readonly string[]) => {
        drawing.modelSpace().remove(ids);
        return true;
      },
      history: historyFor(drawing),
      versions: session.versions,
    } as unknown as Parameters<typeof eraseCommand.run>[0]);

    expect(state.model.element(wallId)).toBeUndefined();
    expect(state.model.element(doorId)).toBeUndefined();
    expect(echoes.some((m) => m.includes("2 BIM elements"))).toBe(true);

    historyFor(drawing).undo();
    expect(state.model.element(wallId)).toBeDefined();
    expect(state.model.element(doorId)).toBeDefined();
    session.dispose();
  });

  it("round-trips Phase 3-5 views, sheets, phases, quantityLinks, and authored lines via .ambd serialization", async () => {
    await loadBimWorkspace();
    const src = new Drawing("bim-rt", "Villa");
    src.setLayers(defaultLayers());
    await initNewBimDocument(src);
    const model = getBimState(src)!.model;

    const wt = model.mint();
    model.addType({
      id: wt,
      category: "wall",
      name: "W200",
      parameters: [{ name: "thickness", kind: "length", binding: "type" }],
      values: { thickness: 200 },
    });
    const wallId = model.mint();
    const baseLevel = model.levels()[0]!;
    expect(
      model.addElement({
        id: wallId,
        category: "wall",
        typeId: wt,
        host: { kind: "level", id: baseLevel.id },
        level: baseLevel.id,
        location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 4000, y: 0 } },
        parameters: {},
      }),
    ).toBeNull();

    const tb: Titleblock = { id: model.mint(), name: "Arch A1", size: "A1", fields: [...TITLEBLOCK_FIELDS] };
    model.addTitleblock(tb);
    const v = makeView(model.mint(), "Second Plan", "plan", model.levels()[1]?.id);
    v.scale = 50;
    model.addView(v);
    const sh = makeSheet(model.mint(), "A201", "Plans");
    sh.titleblockId = tb.id;
    sh.viewports.push({ id: model.mint(), viewId: v.id, at: { x: 400, y: 300 }, showTitle: true });
    model.addSheet(sh);
    expect(model.addPhase({ id: model.mint(), name: "New Construction", order: 1 })).toBeNull();
    expect(
      model.addQuantityLink({
        id: model.mint(),
        name: "Interior Partitions",
        measure: "area",
        basis: "netOfOpenings",
        elementIds: [wallId],
      }),
    ).toBeNull();

    const plainLine = makeLine("plain-1", { x: 0, y: 0 }, { x: 1000, y: 1000 }, "0");
    src.modelSpace().put(plainLine);

    const json = serializeBimDocument(src, "Villa");

    const dst = new Drawing("bim-dst", "Reopened");
    dst.setLayers(defaultLayers());
    const { dropReport } = await openBimDocumentInto(dst, json);
    expect(dropReport).toBeNull();

    const reopened = getBimState(dst)!.model;
    expect(reopened.views().some((x) => x.name === "Second Plan")).toBe(true);
    expect(reopened.sheets().map((x) => x.number)).toEqual(["A201"]);
    expect(reopened.phases().map((x) => x.name)).toContain("New Construction");
    expect(reopened.quantityLinks().map((x) => x.name)).toEqual(["Interior Partitions"]);
    expect(dst.get("plain-1")).toBeDefined();
  });

  it("subscribeBimState does not convert plain .amdr drawings into .ambd", async () => {
    await loadBimWorkspace();

    const cad = new Drawing("cad-sub-1", "Detail");
    cad.setLayers(defaultLayers());

    let calls = 0;
    const unsubscribe = subscribeBimState(cad, () => {
      calls += 1;
    });

    expect(hasBimState(cad)).toBe(false);
    expect(documentKindOf(cad)).toBe("amdr");

    setBimState(cad, newBimModel());
    expect(hasBimState(cad)).toBe(true);
    expect(documentKindOf(cad)).toBe("ambd");
    expect(calls).toBe(1);

    unsubscribe();
  });
});
