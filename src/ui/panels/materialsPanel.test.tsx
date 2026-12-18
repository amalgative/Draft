// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MaterialsPanel } from "./MaterialsPanel";
import { PropertiesPanel } from "./PropertiesPanel";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, makeLine, type SolidEntity } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { historyFor } from "../../engine/commands/historyFor";
import { newMaterial } from "../../engine/scene/materialEdit";
import { CommandSession } from "../../commands/session";
import { CATALOG } from "../../i18n/catalog";
import { resetLanguageSource, setLanguageSource } from "../../i18n/t";
import type { Material } from "../../engine/scene/material";
import { bus } from "../../ipc/bus";
import { useSettingsStore } from "../../state/settingsStore";

/**
 * The Materials panel (`docs/internal/MATERIALS_SCOPE.md` §9), RENDERED in jsdom and driven
 * through its DOM — the wiring a test of `materialEdit.ts` cannot see: that the
 * buttons reach the commands, that each edit is one undo step, that a refusal
 * is disabled AND said, and that booleans are switches.
 *
 * ⚠ jsdom has no layout and no CSS, so nothing here proves how it LOOKS; it
 * proves what it DOES. The live app could not be driven for this slice — it
 * opens on a licence agreement this session may not accept.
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

const box = (id: string, material?: string): SolidEntity => ({
  id,
  type: "solid",
  layerId: "0",
  ...DEFAULT_APPEARANCE,
  at: pt(0, 0),
  rotation: 0,
  primitive: { kind: "box", length: 10, width: 6, height: 4 },
  ...(material !== undefined ? { material } : {}),
});

const pbrRed = (): Material => ({
  ...newMaterial("m-red", "Red"),
  source: "3dm",
  diffuse: { r: 1, g: 0, b: 0, a: 1 },
  pbr: {
    baseColor: { r: 0.9, g: 0.1, b: 0.1, a: 1 },
    metallic: 0.25,
    roughness: 0.6,
    specular: 0.5,
    specularTint: 0,
    subsurface: 0,
    subsurfaceScatteringColor: { r: 1, g: 1, b: 1, a: 1 },
    subsurfaceScatteringRadius: 1,
    anisotropic: 0,
    anisotropicRotation: 0,
    sheen: 0,
    sheenTint: 0.5,
    clearcoat: 0.1,
    clearcoatRoughness: 0.03,
    opacity: 1,
    opacityIor: 1.5,
    opacityRoughness: 0,
    emission: { r: 0, g: 0, b: 0, a: 1 },
  },
  textures: [
    { slot: "bump", path: "/site/brick-bump.png", enabled: false, repeat: { u: 1, v: 1 }, offset: { u: 0, v: 0 }, rotation: 0 },
  ],
});

function render(which: "materials" | "properties" = "materials", setup?: (d: Drawing) => void) {
  setLanguageSource(() => "en-US");
  const drawing = new Drawing("d", "Test");
  drawing.setMaterial(pbrRed());
  const legacy = newMaterial("m-glass", "Glass");
  delete legacy.source; // as a pre-0.6.5 file holds it
  drawing.setMaterial(legacy);
  drawing.add(box("A", "m-red"));
  drawing.add(box("B"));
  drawing.add(makeLine("L", pt(0, 0), pt(5, 0), "0"));
  setup?.(drawing);
  drawing.markSaved();
  const session = new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      which === "materials" ? (
        <MaterialsPanel drawing={drawing} session={session} />
      ) : (
        <PropertiesPanel drawing={drawing} session={session} />
      ),
    ),
  );
  return { drawing, el: host };
}

const rowOf = (el: HTMLElement, id: string) => el.querySelector<HTMLElement>(`tr[data-material="${id}"]`)!;
const click = (node: Element) => act(() => (node as HTMLElement).click());
const button = (el: HTMLElement, text: string) =>
  [...el.querySelectorAll("button")].find((b) => b.textContent?.includes(text))!;
const inputNamed = (el: HTMLElement, name: string) =>
  el.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)!;
/**
 * ⚠ fix/069: the list and the editor TAKE TURNS. Clicking a row opens the
 * editor and hides the list, so a test that moves to another material goes
 * Back first, and a rename by double-click is on the editor's header now (the
 * row's own double-click could no longer be reached: its first click opens
 * the editor).
 */
const goBack = (el: HTMLElement) => click(button(el, CATALOG["materialsPanel.btn.back"]));
const renameInEditor = (el: HTMLElement) =>
  act(() => el.querySelector("[data-editor-name]")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));

/** React's own value setter, then blur — `propertiesComponentParams.test.tsx`. */
function type(input: HTMLInputElement, text: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  act(() => {
    input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    input.blur();
  });
}

describe("the Materials panel lists the table", () => {
  it("one row per material: a flat diffuse chip, the name, where it came from, how many use it", () => {
    const { el } = render();
    const red = rowOf(el, "m-red");
    expect(red.querySelector("[data-chip]")!.getAttribute("data-chip")).toBe("#ff0000");
    expect(red.textContent).toContain("Red");
    expect(red.textContent).toContain(CATALOG["material.source.3dm"]);
    expect(red.lastElementChild!.textContent).toBe("1");
    // ⚠ A material saved before 0.6.5 says NOT RECORDED, never "made in Draft".
    expect(rowOf(el, "m-glass").textContent).toContain(CATALOG["material.source.unknown"]);
    // And says, in words, that none of this is drawn.
    expect(el.textContent).toContain(CATALOG["materialsPanel.notDrawn"]);
  });

  it("an empty drawing says so and still offers New", () => {
    setLanguageSource(() => "en-US");
    const drawing = new Drawing("d", "Empty");
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => root!.render(<MaterialsPanel drawing={drawing} />));
    expect(host.textContent).toContain(CATALOG["materialsPanel.empty"]);
    click(button(host, CATALOG["materialsPanel.btn.new"]));
    type(inputNamed(host, CATALOG["material.aria.newName"]), "Brick");
    expect(drawing.materials().map((m) => [m.name, m.source])).toEqual([["Brick", "draft"]]);
  });
});

describe("every edit is ONE undo step and marks the drawing modified", () => {
  it("New → named → one step; undo removes it", () => {
    const { drawing, el } = render();
    click(button(el, CATALOG["materialsPanel.btn.new"]));
    const box = inputNamed(el, CATALOG["material.aria.newName"]);
    expect(box.value).toBe("Material1");
    type(box, "Brick");
    expect(drawing.materials().map((m) => m.name)).toEqual(["Red", "Glass", "Brick"]);
    expect(drawing.modified).toBe(true);
    historyFor(drawing).undo();
    expect(drawing.materials().map((m) => m.name)).toEqual(["Red", "Glass"]);
  });

  it("a clashing name is refused in the box and nothing is made", () => {
    const { drawing, el } = render();
    click(button(el, CATALOG["materialsPanel.btn.new"]));
    const box = inputNamed(el, CATALOG["material.aria.newName"]);
    type(box, "red");
    expect(drawing.materials()).toHaveLength(2);
    expect(inputNamed(el, CATALOG["material.aria.newName"]).title).toBe('A material called "Red" already exists.');
  });

  it("rename by double-click; a number channel; a switch; each one step", () => {
    const { drawing, el } = render();
    // ⚠ fix/069: the double-click is on the EDITOR's header name (`goBack`'s note).
    click(rowOf(el, "m-glass"));
    renameInEditor(el);
    type(inputNamed(el, CATALOG["material.aria.rename"]), "Frosted glass");
    expect(drawing.material("m-glass")!.name).toBe("Frosted glass");

    type(inputNamed(el, CATALOG["material.field.transparency"]), "0.8");
    expect(drawing.material("m-glass")!.transparency).toBe(0.8);

    // ⚠ A SWITCH, never a checkbox — the project's standing rule.
    const sw = el.querySelector<HTMLElement>(`[aria-label="${CATALOG["material.field.fresnel"]}"]`)!;
    expect(sw.getAttribute("role")).toBe("switch");
    expect(el.querySelector('input[type="checkbox"]')).toBeNull();
    click(sw);
    expect(drawing.material("m-glass")!.fresnelReflections).toBe(true);

    const h = historyFor(drawing);
    h.undo();
    expect(drawing.material("m-glass")!.fresnelReflections).toBe(false);
    h.undo();
    expect(drawing.material("m-glass")!.transparency).toBe(0);
    h.undo();
    expect(drawing.material("m-glass")!.name).toBe("Glass");
  });

  it("⚠ an out-of-range number is REFUSED and said — never clamped", () => {
    const { drawing, el } = render();
    click(rowOf(el, "m-glass"));
    type(inputNamed(el, CATALOG["material.field.shine"]), "300");
    expect(drawing.material("m-glass")!.shine).toBe(0);
    expect(el.querySelector('[role="alert"]')!.textContent).toBe(CATALOG["material.validate.shine"]);
    expect(inputNamed(el, CATALOG["material.field.shine"]).value).toBe("0");
  });

  it("⛔ a refusal under a box GOES when the box's value changes from elsewhere — undo, redo (DRIVE ND1)", () => {
    const { drawing, el } = render();
    click(rowOf(el, "m-glass"));
    const shine = () => inputNamed(el, CATALOG["material.field.shine"]);
    const alert = () => el.querySelector('[role="alert"]')?.textContent ?? null;
    type(shine(), "40");
    expect(drawing.material("m-glass")!.shine).toBe(40);
    type(shine(), "300");
    expect(alert()).toBe(CATALOG["material.validate.shine"]);
    // UNDO puts 0 back: a good value, so nothing is refused any more.
    act(() => historyFor(drawing).undo());
    expect(shine().value).toBe("0");
    expect(alert(), "the refusal outlived the value it refused against").toBeNull();
    type(shine(), "300");
    expect(alert()).toBe(CATALOG["material.validate.shine"]);
    act(() => historyFor(drawing).redo());
    expect(shine().value).toBe("40");
    expect(alert()).toBeNull();
  });

  it("a PBR material shows its physically-based channels; a legacy one does not", () => {
    const { drawing, el } = render();
    click(rowOf(el, "m-red"));
    expect(el.textContent).toContain(CATALOG["materialsPanel.section.pbr"]);
    type(inputNamed(el, CATALOG["material.pbr.roughness"]), "0.2");
    expect(drawing.material("m-red")!.pbr!.roughness).toBe(0.2);
    // The rest of the PBR half is untouched by a one-field edit.
    expect(drawing.material("m-red")!.pbr!.metallic).toBe(0.25);
    goBack(el);
    click(rowOf(el, "m-glass"));
    expect(el.textContent).not.toContain(CATALOG["materialsPanel.section.pbr"]);
  });

  it("texture maps are shown READ-ONLY, by file name, with their slot", () => {
    const { el } = render();
    click(rowOf(el, "m-red"));
    expect(el.textContent).toContain(CATALOG["material.slot.bump"]);
    expect(el.textContent).toContain("brick-bump.png " + CATALOG["materialsPanel.textureOff"]);
    expect(el.querySelector('input[value="/site/brick-bump.png"]')).toBeNull();
  });

  it("a colour picked from the swatch is ONE step, and keeps the colour's alpha", () => {
    const { drawing, el } = render();
    click(rowOf(el, "m-glass"));
    const depth = historyFor(drawing).entries().length;
    click(el.querySelector(`button[aria-label="${CATALOG["material.field.diffuse"]}"]`)!);
    // The palette is portaled to <body>.
    click(document.body.querySelector('button[aria-label="#1e88e5"]')!);
    expect(drawing.material("m-glass")!.diffuse).toEqual({ r: 0x1e / 255, g: 0x88 / 255, b: 0xe5 / 255, a: 1 });
    expect(historyFor(drawing).entries().length).toBe(depth + 1);
    // The editor's header chip follows at once, and the list's row once back.
    expect(el.querySelector('[data-view="editor"] [data-chip]')!.getAttribute("data-chip")).toBe("#1e88e5");
    goBack(el);
    expect(rowOf(el, "m-glass").querySelector("[data-chip]")!.getAttribute("data-chip")).toBe("#1e88e5");
  });
});

describe("duplicate, delete, assign", () => {
  it("duplicate lands beside its original as a Draft-made copy", () => {
    const { drawing, el } = render();
    click(rowOf(el, "m-red"));
    click(button(el, CATALOG["materialsPanel.btn.duplicate"]));
    const list = drawing.materials();
    expect(list.map((m) => m.name)).toEqual(["Red", "Red (2)", "Glass"]);
    expect(list[1]!.source).toBe("draft");
    expect(list[1]!.pbr).toEqual(list[0]!.pbr);
    expect(list[1]!.id).not.toBe("m-red");
  });

  it("⛔ Delete is DISABLED for a material in use, and the reason is read out", () => {
    const { drawing, el } = render();
    click(rowOf(el, "m-red"));
    const del = button(el, CATALOG["materialsPanel.btn.delete"]);
    expect(del.disabled).toBe(true);
    expect(el.textContent).toContain('1 object still uses "Red". Assign it another material first.');
    goBack(el);
    click(rowOf(el, "m-glass"));
    expect(button(el, CATALOG["materialsPanel.btn.delete"]).disabled).toBe(false);
    click(button(el, CATALOG["materialsPanel.btn.delete"]));
    expect(drawing.materials().map((m) => m.id)).toEqual(["m-red"]);
    historyFor(drawing).undo();
    expect(drawing.materials().map((m) => m.id)).toEqual(["m-red", "m-glass"]);
  });

  it("Assign gives the selection the chosen material in ONE step and says what it skipped", () => {
    const { drawing, el } = render();
    act(() => drawing.setSelection(["B", "L"]));
    click(rowOf(el, "m-glass"));
    const depth = historyFor(drawing).entries().length;
    click(button(el, CATALOG["materialsPanel.btn.assign"]));
    expect(drawing.get("B")!.material).toBe("m-glass");
    expect(drawing.get("L")!.material).toBeUndefined();
    expect(historyFor(drawing).entries().length).toBe(depth + 1);
    expect(el.textContent).toContain("1 object skipped: only solids, surfaces and regions take a material.");
    // And Clear takes it off again.
    click(button(el, CATALOG["materialsPanel.btn.clear"]));
    expect("material" in drawing.get("B")!).toBe(false);
  });
});

describe("⛔⛔ the list and the editor TAKE TURNS (fix/069, for the ~160 px top dock group)", () => {
  afterEach(() => useSettingsStore.getState().setDrafting({ collapsedMaterialSections: [] }));

  const view = (el: HTMLElement) => el.querySelector("[data-view]")?.getAttribute("data-view");
  const headerName = (el: HTMLElement) => el.querySelector("[data-editor-name]")?.textContent;
  /** The scrolling body is the element after the pinned row; its FIRST child is what is read first. */
  const firstInBody = (el: HTMLElement) => el.querySelector("[data-view]")!.nextElementSibling!.firstElementChild!;
  const sectionButton = (el: HTMLElement, id: string) =>
    el.querySelector<HTMLButtonElement>(`[data-section="${id}"] > button`)!;

  it("clicking a material OPENS its editor and hides the list; Back returns, with it still marked", () => {
    const { el } = render();
    expect(view(el)).toBe("list");
    expect(el.querySelector("[data-editor-name]")).toBeNull();
    click(rowOf(el, "m-glass"));
    expect(view(el)).toBe("editor");
    expect(headerName(el)).toBe("Glass");
    expect(rowOf(el, "m-glass"), "the list is hidden while editing").toBeNull();
    expect(inputNamed(el, CATALOG["material.field.transparency"])).not.toBeNull();

    goBack(el);
    expect(view(el)).toBe("list");
    expect(el.querySelector("[data-editor-name]")).toBeNull();
    expect(inputNamed(el, CATALOG["material.field.transparency"]), "no editor rows in the list").toBeNull();
    // The one last opened stays marked — it is what the list's Duplicate acts on.
    expect(rowOf(el, "m-glass").style.outline).toContain("solid");
    expect(rowOf(el, "m-red").style.outline).toBe("");
  });

  it("the list's Duplicate acts on the marked material and stays in the list", () => {
    const { drawing, el } = render();
    expect(button(el, CATALOG["materialsPanel.btn.duplicate"]).disabled, "nothing marked yet").toBe(true);
    click(rowOf(el, "m-glass"));
    goBack(el);
    click(button(el, CATALOG["materialsPanel.btn.duplicate"]));
    expect(drawing.materials().map((m) => m.name)).toEqual(["Red", "Glass", "Glass (2)"]);
    expect(view(el)).toBe("list");
  });

  it("New opens the editor on the NEW material once it is named", () => {
    const { drawing, el } = render();
    click(button(el, CATALOG["materialsPanel.btn.new"]));
    expect(view(el), "naming happens in the list").toBe("list");
    type(inputNamed(el, CATALOG["material.aria.newName"]), "Brick");
    expect(view(el)).toBe("editor");
    expect(headerName(el)).toBe("Brick");
    expect(drawing.materials().map((m) => m.name)).toEqual(["Red", "Glass", "Brick"]);
  });

  it("deleting the material being edited returns to the list — and so does undoing its New", () => {
    const { drawing, el } = render();
    click(rowOf(el, "m-glass"));
    click(button(el, CATALOG["materialsPanel.btn.delete"]));
    expect(drawing.materials().map((m) => m.id)).toEqual(["m-red"]);
    expect(view(el)).toBe("list");
    expect(el.querySelector("[data-editor-name]")).toBeNull();

    click(button(el, CATALOG["materialsPanel.btn.new"]));
    type(inputNamed(el, CATALOG["material.aria.newName"]), "Brick");
    expect(view(el)).toBe("editor");
    act(() => historyFor(drawing).undo());
    expect(view(el), "an editor of a material that no longer exists").toBe("list");
  });

  it("the note is the FIRST thing in either view's body, not behind every row", () => {
    const { el } = render();
    expect(firstInBody(el).textContent).toBe(CATALOG["materialsPanel.notDrawn"]);
    click(rowOf(el, "m-red"));
    expect(firstInBody(el).textContent).toBe(CATALOG["materialsPanel.notDrawn"]);
  });

  it("a section COLLAPSES and expands; remembered per drafter in the settings, never in the drawing", () => {
    const { drawing, el } = render();
    click(rowOf(el, "m-glass"));
    const depth = historyFor(drawing).entries().length;
    expect(sectionButton(el, "surface").getAttribute("aria-expanded")).toBe("true");
    expect(inputNamed(el, CATALOG["material.field.transparency"])).not.toBeNull();

    click(sectionButton(el, "surface"));
    expect(sectionButton(el, "surface").getAttribute("aria-expanded")).toBe("false");
    expect(inputNamed(el, CATALOG["material.field.transparency"]), "the rows are folded away").toBeNull();
    // The other sections are untouched.
    expect(sectionButton(el, "colors").getAttribute("aria-expanded")).toBe("true");
    expect(useSettingsStore.getState().drafting.collapsedMaterialSections).toEqual(["surface"]);
    expect(drawing.modified, "a fold is not an edit of the drawing").toBe(false);
    expect(historyFor(drawing).entries().length).toBe(depth);

    // Another material opens with the same fold — it is the drafter's, not the material's.
    goBack(el);
    click(rowOf(el, "m-red"));
    expect(sectionButton(el, "surface").getAttribute("aria-expanded")).toBe("false");
    click(sectionButton(el, "surface"));
    expect(inputNamed(el, CATALOG["material.field.transparency"])).not.toBeNull();
    expect(useSettingsStore.getState().drafting.collapsedMaterialSections).toEqual([]);
  });
});

describe("⛔ every edit is SAID on the command line (DRIVE 10-19 (d))", () => {
  /**
   * Measured before the fix: New, a valid edit and Delete went into history and
   * the command line said nothing. The panel speaks through `cli:output`, which
   * App writes into the log — listened to here, where App is not mounted.
   */
  let said: string[] = [];
  let off = () => {};
  beforeEach(() => {
    said = [];
    off = bus.on("cli:output", ({ text }) => said.push(text));
  });
  afterEach(() => off());

  it("New, rename, a number, a switch, a colour, duplicate and delete each say one line", () => {
    const { el } = render();
    click(button(el, CATALOG["materialsPanel.btn.new"]));
    type(inputNamed(el, CATALOG["material.aria.newName"]), "Brick");
    expect(said).toEqual(['Material "Brick" created.']);

    // ⚠ fix/069: New opened the editor on Brick; Back, open Glass, rename there.
    goBack(el);
    click(rowOf(el, "m-glass"));
    renameInEditor(el);
    type(inputNamed(el, CATALOG["material.aria.rename"]), "Frosted glass");
    expect(said[said.length - 1]).toBe('Material "Glass" renamed "Frosted glass".');

    type(inputNamed(el, CATALOG["material.field.transparency"]), "0.8");
    expect(said[said.length - 1]).toBe(`"Frosted glass": ${CATALOG["material.field.transparency"]} set to 0.8.`);

    click(el.querySelector(`[aria-label="${CATALOG["material.field.fresnel"]}"]`)!);
    expect(said[said.length - 1]).toBe(`"Frosted glass": ${CATALOG["material.field.fresnel"]} turned on.`);

    // A colour is ONE line per gesture, said at the commit, like its undo step.
    const before = said.length;
    click(el.querySelector(`button[aria-label="${CATALOG["material.field.diffuse"]}"]`)!);
    click(document.body.querySelector('button[aria-label="#1e88e5"]')!);
    expect(said.slice(before)).toEqual([`"Frosted glass": ${CATALOG["material.field.diffuse"]} set to #1e88e5.`]);

    click(button(el, CATALOG["materialsPanel.btn.duplicate"]));
    expect(said[said.length - 1]).toBe('"Frosted glass" copied as "Frosted glass (2)".');
    click(button(el, CATALOG["materialsPanel.btn.delete"]));
    expect(said[said.length - 1]).toBe('Material "Frosted glass (2)" deleted.');
  });

  it("an out-of-range value is refused in the panel and says NOTHING on the command line", () => {
    const { el } = render();
    click(rowOf(el, "m-glass"));
    type(inputNamed(el, CATALOG["material.field.shine"]), "300");
    expect(said).toEqual([]);
  });

  it("Assign and Clear say what MATERIALASSIGN says", () => {
    const { drawing, el } = render();
    act(() => drawing.setSelection(["B", "L"]));
    click(rowOf(el, "m-glass"));
    click(button(el, CATALOG["materialsPanel.btn.assign"]));
    expect(said).toEqual([
      "1 object skipped: only solids, surfaces and regions take a material.",
      '"Glass" assigned to 1 object.',
    ]);
    click(button(el, CATALOG["materialsPanel.btn.clear"]));
    expect(said[said.length - 1]).toBe("Material removed from 1 object.");
  });

  it("speaks the drafter's language", () => {
    const { el } = render();
    setLanguageSource(() => "fr-FR");
    click(button(el, CATALOG["materialsPanel.btn.new"]));
    type(el.querySelector<HTMLInputElement>("input[aria-label]")!, "Brique");
    expect(said).toEqual(["Matériau « Brique » créé."]);
  });

  it("creates a PBR preset from the toolbar dropdown and undoes cleanly", () => {
    const { drawing, el } = render();
    click(el.querySelector<HTMLElement>(`[role="combobox"][aria-label="${CATALOG["materialsPanel.btn.preset"]}"]`)!);
    const opt = [...document.body.querySelectorAll('[role="option"]')].find((o) => o.textContent === "Marble")!;
    act(() => opt.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })));
    expect(drawing.materials().some((m) => m.name === "Marble")).toBe(true);
    historyFor(drawing).undo();
    expect(drawing.materials().some((m) => m.name === "Marble")).toBe(false);
  });

  it("attaches a procedural shader, toggles it, edits UV/blend, and removes it as undoable steps", () => {
    const { drawing, el } = render();
    act(() => el.querySelector<HTMLElement>('tr[data-material="m-glass"]')!.click());

    // Attach procedural shader on diffuse -> adds diffuse + matching bump in one step.
    click(el.querySelector<HTMLElement>(`[role="combobox"][aria-label="${CATALOG["materialsPanel.texture.attachShader"]}"]`)!);
    const shaderOpt = [...document.body.querySelectorAll('[role="option"]')].find((o) => o.textContent === "marble")!;
    act(() => shaderOpt.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })));
    expect(drawing.material("m-glass")!.textures.map((tx) => tx.slot)).toEqual(["diffuse", "bump"]);
    expect(drawing.material("m-glass")!.textures[0]!.path).toBe("procedural:marble");

    // Toggle diffuse off.
    const toggleBtn = el.querySelector<HTMLElement>('[data-texture-row="diffuse"] button[role="switch"]')!;
    click(toggleBtn);
    expect(drawing.material("m-glass")!.textures[0]!.enabled).toBe(false);
    expect(el.textContent).toContain(CATALOG["materialsPanel.textureOff"]);

    // Expand UV editor and update Repeat U & Blend.
    const uvBtn = el.querySelector<HTMLElement>(`[data-texture-row="diffuse"] button[aria-label="${CATALOG["materialsPanel.texture.mapping"]}"]`)!;
    click(uvBtn);
    const repeatUInput = el.querySelector<HTMLInputElement>(`[data-texture-row="diffuse"] input[aria-label="${CATALOG["materialsPanel.texture.repeatU"]}"]`)!;
    type(repeatUInput, "2.5");
    expect(drawing.material("m-glass")!.textures[0]!.repeat.u).toBe(2.5);
    const blendInput = el.querySelector<HTMLInputElement>(`[data-texture-row="diffuse"] input[aria-label="${CATALOG["materialsPanel.texture.blend"]}"]`)!;
    type(blendInput, "0.6");
    expect(drawing.material("m-glass")!.textures[0]!.blend).toBe(0.6);

    // Remove diffuse texture and undo back.
    const rmBtn = el.querySelector<HTMLElement>(`[data-texture-row="diffuse"] button[aria-label="${CATALOG["materialsPanel.texture.remove"]}"]`)!;
    click(rmBtn);
    expect(drawing.material("m-glass")!.textures.map((tx) => tx.slot)).toEqual(["bump"]);
    historyFor(drawing).undo();
    expect(drawing.material("m-glass")!.textures.map((tx) => tx.slot)).toEqual(["diffuse", "bump"]);
  });
});

describe("the Properties palette's Material row", () => {
  const pick = (el: HTMLElement, label: string) => {
    click(el.querySelector(`[role="combobox"][aria-label="${CATALOG["propPanel.material"]}"]`)!);
    const option = [...document.body.querySelectorAll('[role="option"]')].find((o) => o.textContent === label)!;
    act(() => option.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })));
  };

  it("shows the assignment, None for unassigned, and changes it as one step", () => {
    const { drawing, el } = render("properties", (d) => d.setSelection(["B"]));
    const combo = el.querySelector(`[role="combobox"][aria-label="${CATALOG["propPanel.material"]}"]`)!;
    expect(combo.textContent).toContain(CATALOG["propPanel.material.none"]);
    pick(el, "Glass");
    expect(drawing.get("B")!.material).toBe("m-glass");
    pick(el, CATALOG["propPanel.material.none"]);
    expect("material" in drawing.get("B")!).toBe(false);
    historyFor(drawing).undo();
    expect(drawing.get("B")!.material).toBe("m-glass");
  });

  it("is absent for a selection that cannot carry one", () => {
    const { el } = render("properties", (d) => d.setSelection(["L"]));
    expect(el.textContent).not.toContain(CATALOG["propPanel.material"] + "None");
    expect(el.querySelector(`[aria-label="${CATALOG["propPanel.material"]}"]`)).toBeNull();
  });

  it("speaks French", () => {
    const { el } = render("properties", (d) => d.setSelection(["B"]));
    act(() => setLanguageSource(() => "fr-FR"));
    // Re-render under French.
    act(() => root!.render(<MaterialsPanel drawing={new Drawing("x", "X")} />));
    expect(el.textContent).toContain("Ce dessin n'a aucun matériau.");
  });

  it("counts both direct object materials and layer-inherited object materials in the Objects column", () => {
    const { el } = render("materials", (d) => {
      d.addLayer({
        id: "GLASS_LAYER",
        name: "GLASS_LAYER",
        color: "#ffffff",
        lineweight: 0.25,
        linetype: "Continuous",
        on: true,
        frozen: false,
        locked: false,
        plot: true,
        material: "m-glass",
      });
      d.add({
        id: "GL_SOLID",
        type: "solid",
        layerId: "GLASS_LAYER",
        ...DEFAULT_APPEARANCE,
        at: { x: 0, y: 0 },
        elevation: 0,
        rotation: 0,
        primitive: { kind: "box", length: 10, width: 10, height: 10 },
      });
    });
    const glassRow = rowOf(el, "m-glass");
    expect(glassRow.lastElementChild?.textContent).toBe("1");
  });
});
