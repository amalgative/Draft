import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { BY_LAYER } from "../engine/scene/entity";
import { History } from "../engine/commands/history";
import { ON_MATERIAL_DEFAULTS } from "../engine/scene/material";
import { importDesignCenterItem, listDesignCenterItems } from "./designCenter";

describe("designCenter", () => {
  it("lists and imports blocks (including nested deps and layers) with undo/redo", () => {
    const src = new Drawing("src", "src");
    src.addLayer({
      id: "A-WALL",
      name: "A-WALL",
      color: "#00ffaa",
      lineweight: 0.25,
      linetype: "Continuous",
      on: true,
      frozen: false,
      locked: false,
      plot: true,
    });
    src.setBlock({
      id: "inner",
      name: "Handle",
      basePoint: { x: 0, y: 0 },
      entities: [
        {
          id: "h1",
          layerId: "0",
          color: BY_LAYER,
          lineweight: BY_LAYER,
          linetype: BY_LAYER,
          type: "circle",
          center: { x: 0, y: 0 },
          radius: 1,
        },
      ],
    });
    src.setBlock({
      id: "outer",
      name: "Door",
      basePoint: { x: 0, y: 0 },
      entities: [
        {
          id: "d-leaf",
          layerId: "A-WALL",
          color: BY_LAYER,
          lineweight: BY_LAYER,
          linetype: BY_LAYER,
          type: "line",
          a: { x: 0, y: 0 },
          b: { x: 0, y: 36 },
        },
        {
          id: "d-handle",
          layerId: "0",
          color: BY_LAYER,
          lineweight: BY_LAYER,
          linetype: BY_LAYER,
          type: "blockref",
          definitionId: "inner",
          at: { x: 0, y: 30 },
          rotation: 0,
          scale: { x: 1, y: 1 },
        },
      ],
    });

    const blocks = listDesignCenterItems(src, "blocks");
    expect(blocks.map((b) => b.name)).toContain("Door");

    const dst = new Drawing("dst", "dst");
    const history = new History();
    const res = importDesignCenterItem(dst, src, "blocks", "outer", { history });
    expect(res.imported).toBe(true);
    expect(dst.blockByName("Door")).toBeDefined();
    expect(dst.blockByName("Handle")).toBeDefined();
    expect(dst.layer("A-WALL")).toBeDefined();

    // Duplicate import is skipped without overwrite.
    const dup = importDesignCenterItem(dst, src, "blocks", "outer");
    expect(dup.imported).toBe(false);

    // Undo restores cleanly.
    history.undo();
    expect(dst.blockByName("Door")).toBeUndefined();
    expect(dst.blockByName("Handle")).toBeUndefined();
  });

  it("imports styles, materials, and layouts", () => {
    const src = new Drawing("src", "src");
    src.addTextStyle({
      id: "NOTES",
      name: "Notes",
      font: "monospace",
      height: 0.125,
      widthFactor: 1,
      obliqueAngle: 0,
      bold: false,
      italic: false,
      underline: false,
    });
    src.setMaterial({
      ...ON_MATERIAL_DEFAULTS,
      id: "mat-oak",
      name: "Oak",
      diffuse: { r: 0.6, g: 0.4, b: 0.2, a: 1 },
      specular: { r: 0.1, g: 0.1, b: 0.1, a: 1 },
      ambient: { r: 0.2, g: 0.2, b: 0.2, a: 1 },
      transparency: 0,
      shine: 20,
      indexOfRefraction: 1.4,
      reflectivity: 0.05,
      textures: [],
    });
    const sheet = src.addLayout("A101", { width: 36, height: 24 });
    sheet.space.put({
      id: "tb1",
      layerId: "0",
      color: BY_LAYER,
      lineweight: BY_LAYER,
      linetype: BY_LAYER,
      type: "line",
      a: { x: 0, y: 0 },
      b: { x: 36, y: 24 },
    });

    const dst = new Drawing("dst", "dst");
    expect(importDesignCenterItem(dst, src, "textStyles", "NOTES").imported).toBe(true);
    expect(importDesignCenterItem(dst, src, "materials", "mat-oak").imported).toBe(true);
    expect(importDesignCenterItem(dst, src, "layouts", "A101").imported).toBe(true);
    expect(dst.textStyles().some((s) => s.name === "Notes")).toBe(true);
    expect(dst.materials().some((m) => m.name === "Oak")).toBe(true);
    const copiedSheet = dst.layoutByName("A101");
    expect(copiedSheet).toBeDefined();
    expect([...copiedSheet!.space.all()]).toHaveLength(1);
  });
});
