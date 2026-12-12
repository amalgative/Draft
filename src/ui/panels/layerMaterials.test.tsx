// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { LayersPanel } from "./LayersPanel";
import { PropertiesPanel } from "./PropertiesPanel";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, type SolidEntity } from "../../engine/scene/entity";
import { makeLayer } from "../../engine/scene/layer";
import { pt } from "../../engine/geometry/vec";
import { historyFor } from "../../engine/commands/historyFor";
import { UpdateLayerCommand } from "../../engine/commands/layerCommands";
import { effectiveMaterial, materialDeleteRefusal, newMaterial } from "../../engine/scene/materialEdit";
import { CommandSession } from "../../commands/session";
import { CATALOG } from "../../i18n/catalog";
import type { LanguageTag } from "../../i18n/locales";
import { resetLanguageSource, setLanguageSource, t, tPlural } from "../../i18n/t";

/**
 * LAYER MATERIALS in the two panels that show them (0.6.6, `Layer.material`):
 * the Layers panel's Material column, which EDITS one, and the Properties
 * row, which says what an object without its own takes BY LAYER. Rendered in
 * jsdom and driven through the DOM, `materialsPanel.test.tsx`'s way.
 *
 * ⚠ jsdom has no layout: this proves what the panels DO, not how they look.
 */
let root: Root | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  resetLanguageSource();
});

const box = (id: string, layerId: string, material?: string): SolidEntity => ({
  id,
  type: "solid",
  layerId,
  ...DEFAULT_APPEARANCE,
  at: pt(0, 0),
  rotation: 0,
  primitive: { kind: "box", length: 10, width: 6, height: 4 },
  ...(material !== undefined ? { material } : {}),
});

function drawingWithMaterials(): Drawing {
  const d = new Drawing("d", "Test");
  d.setMaterial(newMaterial("m-brick", "Brick"));
  d.setMaterial(newMaterial("m-glass", "Glass"));
  d.addLayer(makeLayer("WALLS"));
  d.addLayer({ ...makeLayer("GLAZING"), material: "m-glass" });
  d.add(box("A", "WALLS"));
  d.add(box("B", "GLAZING"));
  d.add(box("C", "GLAZING", "m-brick"));
  d.markSaved();
  return d;
}

function render(which: "layers" | "properties", drawing: Drawing, language: LanguageTag = "en-US") {
  setLanguageSource(() => language);
  const session = new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      which === "layers" ? <LayersPanel drawing={drawing} session={session} /> : <PropertiesPanel drawing={drawing} session={session} />,
    ),
  );
  return host;
}

const combo = (el: HTMLElement, label: string) => el.querySelector<HTMLElement>(`[role="combobox"][aria-label="${label}"]`);
function pick(el: HTMLElement, comboLabel: string, option: string) {
  act(() => combo(el, comboLabel)!.click());
  const o = [...document.body.querySelectorAll('[role="option"]')].find((x) => x.textContent === option)!;
  expect(o, `option "${option}"`).toBeDefined();
  act(() => o.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })));
}

describe("⛔ the Layers panel's Material column", () => {
  it("shows each layer's material, and None for a layer without one", () => {
    const el = render("layers", drawingWithMaterials());
    expect(el.textContent).toContain(CATALOG["layersPanel.col.material"]);
    expect(combo(el, t("layer.aria.materialOf", { name: "GLAZING" }))!.textContent).toContain("Glass");
    expect(combo(el, t("layer.aria.materialOf", { name: "WALLS" }))!.textContent).toContain(CATALOG["layer.material.none"]);
  });

  it("⛔ assigns one as ONE undo step, and undo leaves the layer with NO key — not `material: undefined`", () => {
    const d = drawingWithMaterials();
    const el = render("layers", d);
    pick(el, t("layer.aria.materialOf", { name: "WALLS" }), "Brick");
    expect(d.layer("WALLS")!.material).toBe("m-brick");
    expect(d.modified).toBe(true);
    act(() => historyFor(d).undo());
    expect(d.layer("WALLS")!.material).toBeUndefined();
    expect(Object.keys(d.layer("WALLS")!), "a cleared field is ABSENT").not.toContain("material");
  });

  it("⛔ choosing None clears it — the key goes, so the file is the one that never had it", () => {
    const d = drawingWithMaterials();
    const el = render("layers", d);
    pick(el, t("layer.aria.materialOf", { name: "GLAZING" }), CATALOG["layer.material.none"]);
    expect(Object.keys(d.layer("GLAZING")!)).not.toContain("material");
    act(() => historyFor(d).undo());
    expect(d.layer("GLAZING")!.material).toBe("m-glass");
  });

  it("⚠ the column is absent from a drawing with no materials — and kept for a layer naming a lost one", () => {
    const bare = new Drawing("d", "Bare");
    expect(render("layers", bare).textContent).not.toContain(CATALOG["layersPanel.col.material"]);
    act(() => root?.unmount());
    host?.remove();

    const lost = new Drawing("d", "Lost");
    lost.addLayer({ ...makeLayer("OLD"), material: "gone" });
    const el = render("layers", lost);
    expect(combo(el, t("layer.aria.materialOf", { name: "OLD" }))!.textContent).toContain(CATALOG["layer.material.missing"]);
  });

  it("⚠ French: the column and the None option follow the language", () => {
    const el = render("layers", drawingWithMaterials(), "fr-FR");
    expect(combo(el, t("layer.aria.materialOf", { name: "WALLS" }))!.textContent).toContain("Aucun");
    expect(el.querySelector("th[title]")?.getAttribute("title") ?? "").not.toBe("");
  });
});

describe("⛔ the Properties row says what an object without its own takes BY LAYER", () => {
  it("ByLayer (the layer's material) — and None when the layer has none", () => {
    const d = drawingWithMaterials();
    act(() => d.setSelection(["B"]));
    const el = render("properties", d);
    expect(combo(el, CATALOG["propPanel.material"])!.textContent).toContain(t("propPanel.material.byLayer", { name: "Glass" }));
    act(() => d.setSelection(["A"]));
    expect(combo(el, CATALOG["propPanel.material"])!.textContent).toContain(CATALOG["propPanel.material.none"]);
    act(() => d.setSelection(["A", "B"]));
    // ⚠ Two layers that disagree: "varies", never one of them.
    const options = (() => {
      act(() => combo(el, CATALOG["propPanel.material"])!.click());
      return [...document.body.querySelectorAll('[role="option"]')].map((o) => o.textContent);
    })();
    expect(options).toContain(CATALOG["propPanel.material.byLayerVaries"]);
  });

  it("an object with its OWN material still shows it, and clearing it is the ByLayer option", () => {
    const d = drawingWithMaterials();
    act(() => d.setSelection(["C"]));
    const el = render("properties", d);
    expect(combo(el, CATALOG["propPanel.material"])!.textContent).toContain("Brick");
    pick(el, CATALOG["propPanel.material"], t("propPanel.material.byLayer", { name: "Glass" }));
    expect(d.get("C")!.material).toBeUndefined();
  });
});

describe("⛔ the rules beneath the panels", () => {
  it("effectiveMaterial: the object's own, else its layer's, else none", () => {
    const d = drawingWithMaterials();
    const layer = (id: string) => d.layer(id);
    expect(effectiveMaterial(d.get("A")!, layer)).toBeUndefined();
    expect(effectiveMaterial(d.get("B")!, layer)).toBe("m-glass");
    expect(effectiveMaterial(d.get("C")!, layer)).toBe("m-brick");
  });

  it("⛔ a material a LAYER names cannot be deleted — and says to go to the Layers panel", () => {
    const d = drawingWithMaterials();
    // Glass: no object names it, one layer does.
    expect(d.materialUsage().get("m-glass") ?? 0).toBe(0);
    expect(materialDeleteRefusal(d, "m-glass")).toBe(tPlural("material.refuse.layerUses", 1, { name: "Glass" }));
    d.updateLayer("GLAZING", { material: undefined });
    expect(materialDeleteRefusal(d, "m-glass")).toBeNull();
  });

  it("⛔ the version log's layer row carries the material — and a cleared one as NO key", () => {
    const d = drawingWithMaterials();
    // ⚠ Through the command's own delta, the seam the log reads.
    const set = new UpdateLayerCommand(d, "WALLS", { material: "m-brick" }, "Layer material");
    historyFor(d).execute(set);
    const a = set.versionDelta()!.tables!;
    expect(Object.keys(a.before.find((r) => r.name === "WALLS")!.value)).not.toContain("material");
    expect(a.after.find((r) => r.name === "WALLS")!.value.material).toBe("m-brick");

    const clear = new UpdateLayerCommand(d, "WALLS", { material: undefined }, "Layer material");
    historyFor(d).execute(clear);
    const b = clear.versionDelta()!.tables!;
    expect(b.before.find((r) => r.name === "WALLS")!.value.material).toBe("m-brick");
    expect(Object.keys(b.after.find((r) => r.name === "WALLS")!.value)).not.toContain("material");
  });
});
