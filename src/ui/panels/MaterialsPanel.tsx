import { useEffect, useMemo, useRef, useState } from "react";
import { t, tPlural } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { StringKey } from "../../i18n/catalog";
import type { Drawing } from "../../engine/scene/drawing";
import type { Entity } from "../../engine/scene/entity";
import type {
  Material,
  MaterialColor,
  MaterialPbr,
  MaterialTexture,
  TextureSlot,
} from "../../engine/scene/material";
import type { CommandSession } from "../../commands/session";
import { historyFor } from "../../engine/commands/historyFor";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import {
  AddMaterialCommand,
  DeleteMaterialCommand,
  UpdateMaterialCommand,
} from "../../engine/commands/materialCommands";
import {
  COLOR_CHANNELS,
  PBR_COLOR_CHANNELS,
  PBR_SCALAR_CHANNELS,
  SCALAR_CHANNELS,
  SWITCH_CHANNELS,
  assignMaterial,
  attachTexturePatch,
  attachTexturesPatch,
  duplicateMaterial,
  duplicateName,
  effectiveMaterial,
  hexToMaterialColor,
  materialColorHex,
  materialDeleteRefusal,
  materialNameRefusal,
  materialSourceKey,
  newMaterial,
  newMaterialId,
  nextMaterialName,
  pbrPatch,
  rangeRefusal,
  type RangeRule,
} from "../../engine/scene/materialEdit";
import {
  MATERIAL_PRESET_NAMES,
  makePresetMaterial,
  type MaterialPresetName,
  type ProceduralTextureId,
} from "../../engine/render3d/pbrMaterials";
import { MaterialPreviewBall } from "./materials/MaterialPreviewBall";
import { MaterialPresetGallery } from "./materials/MaterialPresetGallery";
import { ShaderGraphEditorModal } from "./materials/ShaderGraphEditorModal";
import { TextureStackSection } from "./materials/TextureStackSection";
import { importPbrFromBrowserFiles } from "../../io/pbrPackImport";
import { ColorField, type ColorFieldText } from "../common/ColorField";
import { type ContextMenuItem } from "../common/ContextMenu";
import { ContextMenu } from "../SurfaceMenu";
import { Select } from "../common/Select";
import { Toggle } from "../common/Toggle";
import { panelLevelItems } from "./panelLevelMenu";
import { bus } from "../../ipc/bus";
import { pickFolder } from "../../ipc/commands";
import { failureText } from "../../failureText";
import { useSettingsStore } from "../../state/settingsStore";
import {
  listMaterialLibrary,
  saveMaterialToLibrary,
  type LibraryMaterialEntry,
} from "../../io/materialLibrary";
import { materialAssignMessage } from "../../commands/material/materialAssignCommand";
import { FoldButton, useFold } from "./foldSection";

/**
 * The Materials panel (`docs/internal/MATERIALS_SCOPE.md` §9) — the first place a drafter can
 * SEE and EDIT the material table §7 has been carrying since 0.6.4.
 *
 * ⛔⛔ **NOTHING HERE IS DRAWN.** Rendering is deferred by ruling (§6): shading
 * stays by layer and object colour, and the swatch in each row is a flat chip
 * of the diffuse colour — a number the file carries, painted as a square. The
 * panel says so, because a drafter who recolours a material and sees the model
 * stay grey would otherwise conclude the panel is broken.
 *
 * ## ⚠⚠ Two VIEWS, one at a time (redesigned 2026-10-19, fix/069)
 *
 * The panel opens tabbed with Layers in the TOP group of the right-hand column,
 * which the default split leaves about 160 px of content at the default window
 * (`shell/columnSplit.ts`). The first design stacked the list, two button rows,
 * every channel of the selected material and the "not drawn" note in ONE
 * scroll: the drive of 2026-10-19 found the editor a thin strip and the note
 * reachable only by scrolling past every row. Decided (option 6 of that
 * report): the list and the editor TAKE TURNS.
 *
 * - **LIST** — New, Duplicate and Delete pinned on top; the note, then the
 *   materials. Clicking a material OPENS it; the one last opened stays marked,
 *   and is what Duplicate and Delete act on here.
 * - **EDITOR** — a pinned header: Back, the chip and the name (double-click to
 *   rename). Below it the note, the material's own actions (Duplicate, Delete,
 *   Assign, Clear), then its channels in sections the drafter can COLLAPSE —
 *   remembered per drafter in the settings (`collapsedMaterialSections`), never
 *   in the drawing.
 * - ⚠ **The note comes FIRST in both views rather than pinned.** Pinned, its
 *   two or three lines would cost a quarter of a 160 px strip on every visit;
 *   first, it is the thing read on arrival and scrolls away once read.
 * - New names its material in the list, as before, and the editor opens on it.
 *   Deleting the material being edited — or undoing its New — returns to the
 *   list, because the editor shows only a material that EXISTS.
 *
 * Built the way the Layers panel is, and for its reasons:
 *
 * - **It reads the Drawing and re-renders on its notification** — no mirrored
 *   store, so there is one copy of the table.
 * - **Every edit is ONE undo step through the history** (`materialCommands.ts`),
 *   and every command notifies, which is what marks the drawing modified.
 * - **The rules are not here.** Names, delete refusals and which objects can
 *   carry a material are `materialEdit.ts`'s, which `MATERIALASSIGN` and the
 *   Properties row ask too.
 * - **A refused action is disabled AND says why** — the Delete button of a
 *   material still in use is greyed with the count read out beside it.
 */

/** The name editor's target when the row does not exist yet — `LayersPanel`'s sentinel. */
const NEW_ROW = "\0new";

/**
 * Say on the command line what a panel edit just did (DRIVE 10-19, item (d)).
 *
 * ⚠⚠ **Every edit here went into history and said NOTHING.** The panel runs
 * `history.execute` directly — New, rename, duplicate, delete and every channel
 * have no typed command to go through, so no session ever heard of them, and
 * the command line a drafter reads after every other change stayed silent.
 *
 * ⚠ **`cli:output`, the route a surface with no typed command already takes**
 * (`SpaceTabs`' New sheet, the status bar, the PLOT dialog). Assign and Clear
 * say what `MATERIALASSIGN` says, in its words (`materialAssignMessage`), since
 * they are the same edit.
 */
const say = (text: string) => bus.emit("cli:output", { text, kind: "info" });

/**
 * Texture slots, as KEYS written out — `materialSourceKey`'s rule: a templated
 * `material.slot.${slot}` would hide every one from the orphan sweep.
 * ⚠ `Record<TextureSlot, …>` so a slot added to `material.ts` is a compile
 * error here rather than a row with a raw token in it.
 */
const SLOT_KEYS: Record<TextureSlot, StringKey> = {
  diffuse: "material.slot.diffuse",
  bump: "material.slot.bump",
  transparency: "material.slot.transparency",
  environment: "material.slot.environment",
  pbrSubsurface: "material.slot.pbrSubsurface",
  pbrSubsurfaceScattering: "material.slot.pbrSubsurfaceScattering",
  pbrSubsurfaceScatteringRadius: "material.slot.pbrSubsurfaceScatteringRadius",
  pbrMetallic: "material.slot.pbrMetallic",
  pbrSpecular: "material.slot.pbrSpecular",
  pbrSpecularTint: "material.slot.pbrSpecularTint",
  pbrRoughness: "material.slot.pbrRoughness",
  pbrAnisotropic: "material.slot.pbrAnisotropic",
  pbrAnisotropicRotation: "material.slot.pbrAnisotropicRotation",
  pbrSheen: "material.slot.pbrSheen",
  pbrSheenTint: "material.slot.pbrSheenTint",
  pbrClearcoat: "material.slot.pbrClearcoat",
  pbrClearcoatRoughness: "material.slot.pbrClearcoatRoughness",
  pbrOpacityIor: "material.slot.pbrOpacityIor",
  pbrOpacityRoughness: "material.slot.pbrOpacityRoughness",
  pbrEmission: "material.slot.pbrEmission",
  pbrAmbientOcclusion: "material.slot.pbrAmbientOcclusion",
  pbrDisplacement: "material.slot.pbrDisplacement",
  pbrClearcoatBump: "material.slot.pbrClearcoatBump",
  // ⚠ DWG and DXF's own two map channels (`material.ts`). "Specular COLOR map"
  // rather than "Specular map": `pbrSpecular` already says that, and the two
  // are different maps — a panel listing both must not show one label twice.
  specular: "material.slot.specular",
  refraction: "material.slot.refraction",
};

function effectiveMaterialUsage(drawing: Drawing): Map<string, number> {
  const counts = new Map<string, number>();
  const layerOf = (id: string) => drawing.layer(id);
  const count = (e: Entity) => {
    const matId = effectiveMaterial(e, layerOf);
    if (matId !== undefined) counts.set(matId, (counts.get(matId) ?? 0) + 1);
  };
  for (const e of drawing.modelSpace().all()) count(e);
  for (const layout of drawing.layouts()) for (const e of layout.space.all()) count(e);
  for (const b of drawing.blocks()) for (const e of b.entities) count(e);
  return counts;
}

export function MaterialsPanel({
  drawing,
  session,
}: {
  drawing: Drawing;
  /** For the panel-level menu only, as in `LayersPanel`. */
  session?: CommandSession;
}) {
  // dockview mounts panels outside App's tree — see `LayersPanel`.
  const language = useLanguage();
  const [, bump] = useState(0);
  useEffect(() => drawing.subscribe(() => bump((n) => n + 1)), [drawing]);

  const colorText: ColorFieldText = useMemo(
    () => ({
      none: t("colorField.none"),
      custom: t("colorField.custom"),
      customAria: (label) => t("colorField.customAria", { label }),
    }),
    [language],
  );

  const materials = drawing.materials();
  const usage = effectiveMaterialUsage(drawing);
  const materialsFolder = useSettingsStore((s) => s.drafting.materialsFolder);
  const presetGalleryFold = useFold("collapsedMaterialSections", "presetGallery");
  const libraryFold = useFold("collapsedMaterialSections", "library");
  const [libraryItems, setLibraryItems] = useState<LibraryMaterialEntry[]>([]);
  const [libraryLoading, setLibraryLoading] = useState(false);

  const loadLibrary = (folder: string) => {
    const trimmed = folder.trim();
    if (!trimmed) {
      setLibraryItems([]);
      setLibraryLoading(false);
      return;
    }
    setLibraryLoading(true);
    listMaterialLibrary(trimmed)
      .then((items) => setLibraryItems(items))
      .catch((err) => {
        setLibraryItems([]);
        setNote(failureText(err));
      })
      .finally(() => setLibraryLoading(false));
  };

  useEffect(() => {
    loadLibrary(materialsFolder);
  }, [materialsFolder]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // A deleted or undone row leaves the id dangling; it resolves back to null.
  const selected = selectedId ? (drawing.material(selectedId) ?? null) : null;
  /**
   * Whether the EDITOR is showing. ⚠ The editor needs BOTH this and a material
   * that exists, so a delete or an undo under it lands in the list by itself
   * rather than in an editor of nothing.
   */
  const [open, setOpen] = useState(false);
  const [shaderGraphOpen, setShaderGraphOpen] = useState(false);
  const pbrInputRef = useRef<HTMLInputElement | null>(null);
  const editingMaterial = open ? selected : null;
  const openEditor = (id: string) => {
    setSelectedId(id);
    setOpen(true);
    setNote(null);
  };
  const back = () => {
    setOpen(false);
    setEditing(null);
    setNote(null);
  };
  const [editing, setEditingState] = useState<{ target: string; text: string } | null>(null);
  /**
   * ⚠⚠ **The box's state, read SYNCHRONOUSLY at commit — found by the jsdom
   * test, which made every New material TWICE** (a `focusout` then a `blur()`,
   * the sequence `propertiesComponentParams.test.tsx` uses). A second commit
   * handler bound in the SAME render still sees the box holding "Brick", so
   * state alone cannot stop it. ⚠ The same sequence against `LayersPanel`
   * measured ONE step, and why the two differ was not measured; the ref makes
   * a second call see nothing to commit, whatever fires it.
   */
  const editingRef = useRef(editing);
  const setEditing = (e: { target: string; text: string } | null) => {
    editingRef.current = e;
    setEditingState(e);
  };
  const [menu, setMenu] = useState<{ x: number; y: number; material?: Material } | null>(null);
  /** The last assign's report — how many objects could not take a material. */
  const [note, setNote] = useState<string | null>(null);

  const history = historyFor(drawing);
  const selection = [...drawing.selected]
    .map((id) => drawing.get(id))
    .filter((e): e is Entity => e !== undefined);

  const nameRefusal = (e: { target: string; text: string }) =>
    materialNameRefusal(materials, e.text, e.target === NEW_ROW ? undefined : e.target);

  const commitName = () => {
    const e = editingRef.current;
    if (!e) return;
    if (nameRefusal(e)) return; // Stay in the box; the reason is on screen.
    setEditing(null);
    const name = e.text.trim();
    if (e.target === NEW_ROW) {
      const m = newMaterial(newMaterialId(), name);
      history.execute(new AddMaterialCommand(drawing, m));
      // A new material is made to be edited: the editor opens on it.
      openEditor(m.id);
      say(t("material.echo.created", { name }));
    } else {
      const from = drawing.material(e.target);
      // Unchanged is not an undo step.
      if (from && from.name !== name) {
        history.execute(new UpdateMaterialCommand(drawing, from.id, { name }, "Rename material"));
        say(t("material.echo.renamed", { from: from.name, name }));
      }
    }
  };

  const create = () => setEditing({ target: NEW_ROW, text: nextMaterialName(materials) });

  const createPreset = (preset: MaterialPresetName) => {
    const mat = makePresetMaterial(preset, newMaterialId());
    if (materials.some((x) => x.name.toLowerCase() === preset.toLowerCase())) {
      mat.name = duplicateName(materials, preset);
    }
    history.execute(new AddMaterialCommand(drawing, mat));
    openEditor(mat.id);
    say(t("material.preset.echo.created", { name: mat.name }));
  };

  const duplicate = (m: Material) => {
    const copy = duplicateMaterial(m, newMaterialId(), duplicateName(materials, m.name));
    // Beside its original, where a drafter is looking.
    const at = materials.findIndex((x) => x.id === m.id) + 1;
    history.execute(new AddMaterialCommand(drawing, copy, at, "Duplicate material"));
    setSelectedId(copy.id);
    say(t("material.echo.duplicated", { name: m.name, copy: copy.name }));
  };

  const remove = (m: Material) => {
    // Asked again at the click, not trusted from the render — `LayersPanel`.
    if (materialDeleteRefusal(drawing, m.id)) return;
    history.execute(new DeleteMaterialCommand(drawing, m.id));
    say(t("material.echo.deleted", { name: m.name }));
  };

  /** Assign (or clear, for undefined) on the drawing's selected objects — ONE step. */
  const assign = (id: string | undefined) => {
    const { before, after, skipped } = assignMaterial(selection, id);
    setNote(skipped ? tPlural("material.echo.skipped", skipped) : null);
    if (skipped) say(tPlural("material.echo.skipped", skipped));
    if (!before.length) return;
    history.execute(
      new ModifyEntitiesCommand(drawing, before, after, id ? "Assign material" : "Clear material"),
    );
    say(materialAssignMessage(before.length, id ? drawing.material(id)?.name : undefined));
  };

  const deleteRefusal = selected ? materialDeleteRefusal(drawing, selected.id) : null;
  const selectionNames = selection.filter((e) => e.material !== undefined).length;

  const saveToLibrary = (m: Material) => {
    saveMaterialToLibrary(materialsFolder, m)
      .then((savedPath) => {
        say(t("materialsPanel.library.saved", { name: m.name, path: savedPath }));
        if (materialsFolder.trim()) loadLibrary(materialsFolder);
      })
      .catch((err) => setNote(failureText(err)));
  };

  const importFromLibrary = (entry: LibraryMaterialEntry) => {
    const copy = duplicateMaterial(
      entry.material,
      newMaterialId(),
      materials.some((x) => x.name.toLowerCase() === entry.name.toLowerCase())
        ? duplicateName(materials, entry.name)
        : entry.name,
    );
    copy.source = "draft";
    history.execute(new AddMaterialCommand(drawing, copy));
    openEditor(copy.id);
    say(t("materialsPanel.library.imported", { name: copy.name }));
  };

  const chooseMaterialsFolder = () => {
    pickFolder(t("materialsFolder.dialog.title"))
      .then((chosen) => {
        if (!chosen) return;
        useSettingsStore.getState().setDrafting({ materialsFolder: chosen });
        say(t("materialsFolder.echo.set", { folder: chosen }));
      })
      .catch((err) => setNote(failureText(err)));
  };

  const handleImportPbrFiles = async (files: readonly File[]) => {
    if (files.length === 0) return;
    try {
      const imported = await importPbrFromBrowserFiles(files);
      if (imported.length === 0) return;
      for (const m of imported) {
        if (materials.some((x) => x.name.toLowerCase() === m.name.toLowerCase())) {
          m.name = duplicateName(materials, m.name);
        }
        history.execute(new AddMaterialCommand(drawing, m, undefined, t("materialsPanel.btn.importPbr")));
      }
      setSelectedId(imported[imported.length - 1]!.id);
      const msg = t("materialsPanel.pbrImported", { count: String(imported.length) });
      setNote(msg);
      say(msg);
    } catch (err) {
      setNote(failureText(err));
    }
  };

  const rowMenu = (m: Material): ContextMenuItem[] => {
    const cannotDelete = materialDeleteRefusal(drawing, m.id);
    return [
      { label: t("material.menu.rename", { name: m.name }), onClick: () => setEditing({ target: m.id, text: m.name }) },
      { label: t("material.menu.duplicate", { name: m.name }), onClick: () => duplicate(m) },
      { label: t("material.menu.saveToLibrary", { name: m.name }), onClick: () => saveToLibrary(m) },
      { label: t("material.menu.new"), onClick: create },
      {
        label: t("material.menu.assign", { name: m.name }),
        onClick: () => assign(m.id),
        disabled: selection.length === 0,
        separatorBefore: true,
      },
      {
        label: cannotDelete
          ? t("material.menu.deleteRefused", { name: m.name, reason: cannotDelete })
          : t("material.menu.delete", { name: m.name }),
        onClick: () => remove(m),
        disabled: cannotDelete !== null,
        separatorBefore: true,
      },
    ];
  };

  const nameEditor = (e: { target: string; text: string }) => {
    const refusal = nameRefusal(e);
    return (
      <input
        autoFocus
        aria-label={e.target === NEW_ROW ? t("material.aria.newName") : t("material.aria.rename")}
        value={e.text}
        title={refusal ?? ""}
        onFocus={(ev) => ev.target.select()}
        onChange={(ev) => setEditing({ ...e, text: ev.target.value })}
        onKeyDown={(ev) => {
          // Stopped: Enter and Escape belong to the command line otherwise.
          if (ev.key === "Enter") {
            ev.preventDefault();
            ev.stopPropagation();
            commitName();
          } else if (ev.key === "Escape") {
            ev.preventDefault();
            ev.stopPropagation();
            setEditing(null);
          }
        }}
        // Blur COMMITS — `LayersPanel`'s rule; an invalid name keeps the box.
        onBlur={commitName}
        style={{
          font: "inherit",
          width: "100%",
          color: "var(--text)",
          border: `1px solid ${refusal ? "var(--danger, #d05)" : "var(--accent)"}`,
          padding: "0 2px",
        }}
      />
    );
  };

  /**
   * "Not drawn", FIRST in whichever view is showing — see the header for why it
   * is first rather than pinned.
   */
  const notDrawn = <div style={notDrawnNote}>{t("materialsPanel.notDrawn")}</div>;
  /**
   * The refusal READ OUT, not only in a tooltip — `LayersPanel`'s footer. The
   * last action's report first: it answers what was just clicked.
   * ⚠ Ellipsised in a narrow dock, so the whole sentence rides in the title too
   * (seen in a real Chromium render, 2026-09-24).
   */
  const readout = note ?? (selected && deleteRefusal ? deleteRefusal : "");
  const readoutSpan = (
    <span style={reason} title={readout}>
      {readout}
    </span>
  );
  const duplicateButton = (
    <button
      type="button"
      style={toolBtn}
      disabled={!selected}
      title={selected ? t("materialsPanel.tip.duplicate", { name: selected.name }) : t("materialsPanel.tip.selectFirst")}
      onClick={() => selected && duplicate(selected)}
    >
      {t("materialsPanel.btn.duplicate")}
    </button>
  );
  const deleteButton = (
    <button
      type="button"
      style={toolBtn}
      disabled={!selected || deleteRefusal !== null}
      title={!selected ? t("materialsPanel.tip.selectFirst") : (deleteRefusal ?? t("materialsPanel.tip.delete", { name: selected.name }))}
      onClick={() => selected && remove(selected)}
    >
      − {t("materialsPanel.btn.delete")}
    </button>
  );

  return (
    <div
      className="materials-panel"
      onDragOver={(e) => {
        if (e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes("Files")) {
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = "copy";
        }
      }}
      onDrop={(e) => {
        const files = Array.from(e.dataTransfer?.files ?? []);
        if (files.length === 0) return;
        const hasPbr = files.some((f) => /\.(mtlx|zip|png|jpe?g|webp)$/i.test(f.name));
        if (!hasPbr) return;
        e.preventDefault();
        e.stopPropagation();
        void handleImportPbrFiles(files).catch(() => {});
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
      style={{
        height: "100%",
        // ⚠ The VIEW's body scrolls, not the panel: the header or toolbar above
        // it stays put, which is what makes Back and New reachable from anywhere.
        overflow: "hidden",
        font: "12px/1.5 system-ui, sans-serif",
        display: "flex",
        flexDirection: "column",
      }}
    >
      {editingMaterial ? (
        <>
          <div style={pinned} data-view="editor">
            <button type="button" style={toolBtn} title={t("materialsPanel.tip.back")} onClick={back}>
              ‹ {t("materialsPanel.btn.back")}
            </button>
            <MaterialPreviewBall material={editingMaterial} size={32} />
            <Chip color={editingMaterial.diffuse} />
            <span style={{ flex: 1, minWidth: 0 }}>
              {editing?.target === editingMaterial.id ? (
                nameEditor(editing)
              ) : (
                <span
                  data-editor-name
                  title={t("materialsPanel.tip.renameHere")}
                  onDoubleClick={() => setEditing({ target: editingMaterial.id, text: editingMaterial.name })}
                  style={{ display: "block", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                >
                  {editingMaterial.name}
                </span>
              )}
            </span>
          </div>
          <div style={body}>
            {notDrawn}
            <div style={footer}>
              {duplicateButton}
              {deleteButton}
              <button
                type="button"
                style={toolBtn}
                disabled={selection.length === 0}
                title={
                  selection.length === 0
                    ? t("materialsPanel.tip.selectObjects")
                    : tPlural("materialsPanel.tip.assign", selection.length, { name: editingMaterial.name })
                }
                onClick={() => assign(editingMaterial.id)}
              >
                {t("materialsPanel.btn.assign")}
              </button>
              <button
                type="button"
                style={toolBtn}
                disabled={selectionNames === 0}
                title={
                  selectionNames === 0
                    ? t("materialsPanel.tip.nothingToClear")
                    : tPlural("materialsPanel.tip.clear", selectionNames)
                }
                onClick={() => assign(undefined)}
              >
                {t("materialsPanel.btn.clear")}
              </button>
              <button
                type="button"
                data-testid="materials-open-shader-graph"
                style={toolBtn}
                onClick={() => setShaderGraphOpen(true)}
              >
                {t("materialsPanel.btn.shaderNodes")}
              </button>
              <button
                type="button"
                style={toolBtn}
                title={t("materialsPanel.tip.saveToLibrary")}
                onClick={() => saveToLibrary(editingMaterial)}
              >
                {t("materialsPanel.btn.saveToLibrary")}
              </button>
              {readoutSpan}
            </div>
            <MaterialDetail
              key={editingMaterial.id}
              material={editingMaterial}
              drawing={drawing}
              colorText={colorText}
            />
          </div>
        </>
      ) : (
        <>
          <div style={pinned} data-view="list">
            <button type="button" style={toolBtn} title={t("materialsPanel.tip.new")} onClick={create}>
              + {t("materialsPanel.btn.new")}
            </button>
            <Select
              ariaLabel={t("materialsPanel.btn.preset")}
              title={t("materialsPanel.btn.preset")}
              value=""
              buttonLabel={`+ ${t("materialsPanel.btn.preset")}`}
              options={MATERIAL_PRESET_NAMES.map((p) => ({ value: p, label: p }))}
              onChange={(v) => {
                if (v) createPreset(v as MaterialPresetName);
              }}
            />
            <button
              type="button"
              data-testid="materials-import-pbr-pack"
              style={toolBtn}
              onClick={() => pbrInputRef.current?.click()}
            >
              {t("materialsPanel.btn.importPbr")}
            </button>
            <input
              ref={pbrInputRef}
              type="file"
              multiple
              accept=".mtlx,.zip,image/png,image/jpeg,image/webp"
              style={{ display: "none" }}
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = "";
                if (files.length > 0) void handleImportPbrFiles(files).catch(() => {});
              }}
            />
            {duplicateButton}
            {deleteButton}
            {readoutSpan}
          </div>
          <div style={body}>
            {notDrawn}
            {materials.length === 0 && editing?.target !== NEW_ROW ? (
              <div className="palette-empty">{t("materialsPanel.empty")}</div>
            ) : (
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ color: "var(--text-dim)", textAlign: "left" }}>
                    <th style={{ ...th, width: 24 }} aria-label={t("materialsPanel.col.swatch")} />
                    <th style={th}>{t("materialsPanel.col.name")}</th>
                    <th style={{ ...th, width: 80 }}>{t("materialsPanel.col.source")}</th>
                    <th style={{ ...th, width: 44, textAlign: "right" }}>{t("materialsPanel.col.objects")}</th>
                  </tr>
                </thead>
                <tbody>
                  {materials.map((m) => {
                    // The one last opened stays marked: it is what Duplicate
                    // and Delete above act on.
                    const isSelected = m.id === selectedId;
                    const renaming = editing?.target === m.id;
                    return (
                      <tr
                        key={m.id}
                        data-material={m.id}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer?.setData("application/x-amalgative-material", m.id);
                          if (e.dataTransfer) e.dataTransfer.effectAllowed = "copy";
                        }}
                        tabIndex={0}
                        title={t("materialsPanel.tip.open", { name: m.name })}
                        // ⚠ Not while its name is being typed: a click in the
                        // rename box must not swap the view out from under it.
                        onClick={() => !renaming && openEditor(m.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !renaming) {
                            e.preventDefault();
                            e.stopPropagation();
                            openEditor(m.id);
                          }
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setSelectedId(m.id);
                          setMenu({ x: e.clientX, y: e.clientY, material: m });
                        }}
                        style={{
                          background: isSelected ? "var(--bg-elev)" : "transparent",
                          outline: isSelected ? "1px solid var(--accent)" : undefined,
                          outlineOffset: -1,
                          cursor: "pointer",
                        }}
                      >
                        <td style={td}>
                          <Chip color={m.diffuse} />
                        </td>
                        <td style={nameTd}>
                          {renaming ? (
                            nameEditor(editing)
                          ) : (
                            <span style={{ display: "inline-flex", alignItems: "center", gap: 5, minWidth: 0, maxWidth: "100%" }}>
                              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {m.name}
                              </span>
                              {m.shaderGraph && (
                                <button
                                  type="button"
                                  data-testid={`material-ng-badge-${m.id}`}
                                  title={t("materialsPanel.badge.nodeGraph")}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedId(m.id);
                                    setOpen(true);
                                    setShaderGraphOpen(true);
                                  }}
                                  style={{
                                    padding: "0 4px",
                                    borderRadius: 3,
                                    border: "1px solid var(--accent)",
                                    background: "color-mix(in srgb, var(--accent) 16%, transparent)",
                                    color: "var(--accent)",
                                    fontSize: 9,
                                    fontWeight: 700,
                                    lineHeight: "14px",
                                    cursor: "pointer",
                                    flexShrink: 0,
                                  }}
                                >
                                  NG
                                </button>
                              )}
                            </span>
                          )}
                        </td>
                        <td style={sourceTd}>{t(materialSourceKey(m.source))}</td>
                        <td style={{ ...td, textAlign: "right", color: "var(--text-dim)" }}>{usage.get(m.id) ?? 0}</td>
                      </tr>
                    );
                  })}
                  {editing?.target === NEW_ROW && (
                    <tr>
                      {/* ⚠ Must agree with the four `<th>`s above — `LayersPanel`'s warning. */}
                      <td style={td} colSpan={4}>
                        {nameEditor(editing)}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
            <div style={{ borderTop: "1px solid var(--border)", marginTop: 8 }}>
              <div style={{ display: "flex", alignItems: "center", padding: "4px 6px 2px 2px" }}>
                <FoldButton
                  open={presetGalleryFold.open}
                  name={t("materialsPanel.presets.heading")}
                  onToggle={presetGalleryFold.toggle}
                  style={{ ...sectionName, padding: "2px 4px", width: "auto" }}
                />
              </div>
              {presetGalleryFold.open && (
                <div style={{ padding: "2px 6px 8px" }}>
                  <MaterialPresetGallery onPickPreset={createPreset} compact />
                </div>
              )}
            </div>
            <div style={{ borderTop: "1px solid var(--border)", marginTop: 8 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "4px 6px 2px 2px", gap: 4 }}>
                <FoldButton
                  open={libraryFold.open}
                  name={t("materialsPanel.library.heading")}
                  onToggle={libraryFold.toggle}
                  style={{ ...sectionName, padding: "2px 4px", width: "auto" }}
                />
                <div style={{ display: "flex", gap: 4 }}>
                  <button type="button" style={toolBtn} onClick={chooseMaterialsFolder}>
                    {t("materialsPanel.library.chooseFolder")}
                  </button>
                  {materialsFolder.trim() && (
                    <button type="button" style={toolBtn} onClick={() => loadLibrary(materialsFolder)}>
                      {t("materialsPanel.library.refresh")}
                    </button>
                  )}
                </div>
              </div>
              {libraryFold.open && (
                <div style={{ padding: "2px 6px 8px" }}>
                  {!materialsFolder.trim() ? (
                    <div style={emptyNote}>{t("materialsPanel.library.unset")}</div>
                  ) : libraryLoading ? (
                    <div style={emptyNote}>{t("materialsPanel.library.loading")}</div>
                  ) : libraryItems.length === 0 ? (
                    <div style={emptyNote}>{t("materialsPanel.library.empty")}</div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                      {libraryItems.map((entry) => (
                        <div
                          key={entry.path}
                          style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, padding: "2px 4px" }}
                        >
                          <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                            <Chip color={entry.material.diffuse} />
                            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {entry.name}
                            </span>
                          </span>
                          <button
                            type="button"
                            style={toolBtn}
                            onClick={() => importFromLibrary(entry)}
                          >
                            {t("materialsPanel.library.use")}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {menu && (menu.material || session) && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menu.material ? rowMenu(menu.material) : session ? panelLevelItems(session, "materials") : []}
          onClose={() => setMenu(null)}
        />
      )}
      <ShaderGraphEditorModal
        open={shaderGraphOpen}
        drawing={drawing}
        material={editingMaterial}
        onClose={() => setShaderGraphOpen(false)}
      />
    </div>
  );
}

/** A flat colour chip. ⚠ NOT a render: one square of the diffuse colour. */
function Chip({ color }: { color: MaterialColor }) {
  return (
    <span
      aria-hidden="true"
      data-chip={materialColorHex(color)}
      style={{
        display: "inline-block",
        width: 14,
        height: 14,
        verticalAlign: "middle",
        background: materialColorHex(color),
        border: "1px solid var(--border)",
      }}
    />
  );
}

function MaterialDetail({
  material: m,
  drawing,
  colorText,
}: {
  material: Material;
  drawing: Drawing;
  colorText: ColorFieldText;
}) {
  const history = historyFor(drawing);
  const update = (patch: Partial<Material>, label = "Edit material") =>
    history.execute(new UpdateMaterialCommand(drawing, m.id, patch, label));
  /** One channel set: the field's own label, and the value as its box shows it. */
  const saySet = (field: string, value: string) => say(t("material.echo.valueSet", { name: m.name, field, value }));

  /**
   * ⚠⚠ **ONE undo step per colour GESTURE, not per `input` event.** The native
   * picker fires `onChange` on every drag, and a step per event would take forty
   * Ctrl+Zs to undo one colour. Each change is applied (the chip follows the
   * drag) and the run is collapsed into one step at `onCommit` with
   * `History.group`. A picker closed without a commit leaves the steps
   * ungrouped — more Ctrl+Zs, never a lost change.
   */
  const gesture = useRef<{ key: string; mark: number; field: string; hex: string } | null>(null);
  /**
   * ⚠ The command-line line is said at the COMMIT, once per gesture, with the
   * colour the gesture ended on — forty lines for one drag would be the forty
   * undo steps again. A picker closed without a commit says nothing, as it
   * leaves its steps ungrouped.
   */
  const [texSlot, setTexSlot] = useState<TextureSlot>("diffuse");

  const colorChange = (key: string, field: string, hex: string, patch: Partial<Material>) => {
    if (gesture.current?.key !== key) gesture.current = { key, mark: history.groupMark(), field, hex };
    gesture.current.hex = hex;
    update(patch, "Material color");
  };
  const colorCommit = () => {
    const g = gesture.current;
    if (g) {
      history.group(g.mark, "Material color", m.name);
      saySet(g.field, g.hex);
    }
    gesture.current = null;
  };

  const attachImageFile = (file: File) => {
    if (file.size > 4 * 1024 * 1024) {
      say(t("materialsPanel.texture.tooLarge"));
      return;
    }
    const targetSlot = texSlot;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") return;
      const tex: MaterialTexture = {
        slot: targetSlot,
        path: reader.result,
        enabled: true,
        repeat: { u: 1, v: 1 },
        offset: { u: 0, v: 0 },
        rotation: 0,
        blend: 1,
      };
      update(attachTexturePatch(m, tex), "Attach texture");
      say(t("material.echo.textureAttached", { name: m.name, slot: t(SLOT_KEYS[targetSlot]), source: file.name }));
    };
    reader.readAsDataURL(file);
  };

  const attachShader = (kind: ProceduralTextureId) => {
    const shaderPath = `procedural:${kind}`;
    const list: MaterialTexture[] = [
      {
        slot: texSlot,
        path: shaderPath,
        enabled: true,
        repeat: { u: 1, v: 1 },
        offset: { u: 0, v: 0 },
        rotation: 0,
        blend: 1,
      },
    ];
    if (texSlot === "diffuse" && !m.textures.some((tx) => tx.slot === "bump")) {
      list.push({
        slot: "bump",
        path: shaderPath,
        enabled: true,
        repeat: { u: 1, v: 1 },
        offset: { u: 0, v: 0 },
        rotation: 0,
        blend: 1,
      });
    }
    update(attachTexturesPatch(m, list), "Attach shader");
    say(t("material.echo.textureAttached", { name: m.name, slot: t(SLOT_KEYS[texSlot]), source: kind }));
  };

  return (
    <div style={{ borderTop: "1px solid var(--border)" }}>
      <Section id="colors" name={t("materialsPanel.section.colors")}>
        {COLOR_CHANNELS.map((c) => (
          <Row key={c.key} label={t(c.labelKey)}>
            <ColorField
              value={materialColorHex(m[c.key])}
              allowNone={false}
              ariaLabel={t(c.labelKey)}
              text={colorText}
              onChange={(v) => {
                const next = v ? hexToMaterialColor(v, m[c.key]) : null;
                if (next && v) colorChange(c.key, t(c.labelKey), v, { [c.key]: next });
              }}
              onCommit={colorCommit}
            />
          </Row>
        ))}
      </Section>
      <Section id="surface" name={t("materialsPanel.section.surface")}>
        {SCALAR_CHANNELS.map((c) => (
          <NumberRow
            key={c.key}
            label={t(c.labelKey)}
            value={m[c.key]}
            rule={c.rule}
            onCommit={(v) => {
              update({ [c.key]: v });
              saySet(t(c.labelKey), String(round(v)));
            }}
          />
        ))}
        {SWITCH_CHANNELS.map((c) => (
          <Row key={c.key} label={t(c.labelKey)}>
            {/* A switch, never a checkbox — the project's standing rule. */}
            <Toggle
              label=""
              ariaLabel={t(c.labelKey)}
              checked={m[c.key]}
              onChange={(v) => {
                update({ [c.key]: v });
                say(t(v ? "material.echo.switchedOn" : "material.echo.switchedOff", { name: m.name, field: t(c.labelKey) }));
              }}
            />
          </Row>
        ))}
      </Section>
      {m.pbr && (
        <Section id="pbr" name={t("materialsPanel.section.pbr")}>
          {PBR_COLOR_CHANNELS.map((c) => (
            <Row key={c.key} label={t(c.labelKey)}>
              <ColorField
                value={materialColorHex(m.pbr![c.key])}
                allowNone={false}
                ariaLabel={t(c.labelKey)}
                text={colorText}
                onChange={(v) => {
                  const next = v ? hexToMaterialColor(v, m.pbr![c.key]) : null;
                  const patch = next ? pbrPatch(m, { [c.key]: next } as Partial<MaterialPbr>) : null;
                  if (patch && v) colorChange(`pbr.${c.key}`, t(c.labelKey), v, patch);
                }}
                onCommit={colorCommit}
              />
            </Row>
          ))}
          {PBR_SCALAR_CHANNELS.map((c) => (
            <NumberRow
              key={c.key}
              label={t(c.labelKey)}
              value={m.pbr![c.key]}
              rule={c.rule}
              onCommit={(v) => {
                const patch = pbrPatch(m, { [c.key]: v } as Partial<MaterialPbr>);
                if (patch) {
                  update(patch);
                  saySet(t(c.labelKey), String(round(v)));
                }
              }}
            />
          ))}
        </Section>
      )}
      <Section id="textures" name={t("materialsPanel.section.textures")}>
        <TextureStackSection
          material={m}
          slotKeys={SLOT_KEYS}
          texSlot={texSlot}
          setTexSlot={setTexSlot}
          onAttachImageFile={attachImageFile}
          onAttachShader={attachShader}
          onUpdate={update}
          onSay={say}
          renderRow={(label, child) => <Row label={label}>{child}</Row>}
          renderNumberRow={(nr) => (
            <NumberRow
              key={nr.label}
              label={nr.label}
              value={nr.value}
              rule={nr.rule}
              onCommit={nr.onCommit}
            />
          )}
          toolBtnStyle={toolBtn}
          emptyNoteStyle={emptyNote}
        />
      </Section>
    </div>
  );
}

/**
 * A number committed on blur or Enter, never per keystroke — a half-typed `1.`
 * is not a value (`PropertiesPanel`'s `NumberRow`). A refused value is SAID,
 * with the channel's range, and the box goes back to what the material holds.
 */
function NumberRow({
  label,
  value,
  rule,
  onCommit,
}: {
  label: string;
  value: number;
  rule: RangeRule;
  onCommit: (v: number) => void;
}) {
  const [text, setText] = useState(String(round(value)));
  const [why, setWhy] = useState<string | null>(null);
  // An undo under the box has to show in it — and a refusal said against the old
  // value goes with it (DRIVE ND1): an undo, a redo or a change made elsewhere left
  // the red line under a box now showing a good value, refusing nothing typed.
  useEffect(() => {
    setText(String(round(value)));
    setWhy(null);
  }, [value]);

  const commit = () => {
    const v = Number(text.trim());
    const refusal = text.trim() === "" ? rangeRefusal(rule, NaN) : rangeRefusal(rule, v);
    if (refusal) {
      setWhy(refusal);
      setText(String(round(value)));
      return;
    }
    setWhy(null);
    if (v !== value) onCommit(v);
  };

  return (
    <>
      <Row label={label}>
        <input
          value={text}
          aria-label={label}
          aria-invalid={why ? true : undefined}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.stopPropagation();
              commit();
            }
            if (e.key === "Escape") {
              e.stopPropagation();
              setText(String(round(value)));
              setWhy(null);
            }
          }}
          style={input}
        />
      </Row>
      {why && (
        <div role="alert" style={{ ...reason, color: "var(--danger)", padding: "0 10px 4px" }}>
          {why}
        </div>
      )}
    </>
  );
}

/** Display only — the stored value is never rounded. */
const round = (v: number) => Math.round(v * 1e6) / 1e6;

/** The editor's sections, by the key `collapsedMaterialSections` stores. */
type SectionId = "colors" | "surface" | "pbr" | "textures";

/**
 * One editor section, its heading a DISCLOSURE button (fix/069): in a 160 px
 * strip a drafter folds away what they are not editing. The heading and the
 * fold are `foldSection.tsx`'s, shared with the Sheet panel (fix/070).
 */
function Section({ id, name, children }: { id: SectionId; name: string; children: React.ReactNode }) {
  const { open, toggle } = useFold("collapsedMaterialSections", id);
  return (
    <div data-section={id}>
      <FoldButton open={open} name={name} onToggle={toggle} style={sectionName} />
      {open && children}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={row}>
      <span style={{ color: "var(--text-dim)" }}>{label}</span>
      <span style={{ justifySelf: "stretch" }}>{children}</span>
    </div>
  );
}

const th: React.CSSProperties = {
  padding: "4px 6px",
  borderBottom: "1px solid var(--border)",
  fontWeight: 500,
};
const td: React.CSSProperties = { padding: "2px 6px", verticalAlign: "middle" };
/**
 * ⛔ The NAME column gives way by wrapping (DRIVE 10-19, the Sheet panel's
 * `layerCell`): a material name may be one unbroken word, and
 * `Glass_Existing_Curtainwall_Long` stood the list 365 px wide in a 270 px dock.
 * `anywhere`, unlike `break-word`, lowers the cell's min-content, which is what a
 * table column is sized from. `materialsPanelOverflow.test.tsx` pins it.
 */
const nameTd: React.CSSProperties = { ...td, overflowWrap: "anywhere" };
/** ⚠ `nowrap`: "Not recorded" broke onto two lines at 360 px and doubled the row. */
const sourceTd: React.CSSProperties = { ...td, color: "var(--text-dim)", whiteSpace: "nowrap" };
const footer: React.CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: 6,
  padding: "4px 6px",
  borderTop: "1px solid var(--border)",
};
const toolBtn: React.CSSProperties = {
  font: "inherit",
  // ⚠ Seen in a real Chromium render at 360 px: "Assign to selection" broke
  // over two lines inside its border. A button label is one line; the footer
  // wraps whole buttons instead.
  whiteSpace: "nowrap",
  background: "none",
  color: "inherit",
  border: "1px solid var(--border)",
  borderRadius: 2,
  padding: "1px 6px",
  cursor: "pointer",
};
const reason: React.CSSProperties = {
  color: "var(--text-dim)",
  fontSize: 11,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};
const emptyNote: React.CSSProperties = { ...reason, padding: "2px 10px" };
/** A section's heading — now a button, so it sheds the button chrome to read as a heading. */
const sectionName: React.CSSProperties = {
  display: "block",
  width: "100%",
  textAlign: "left",
  background: "none",
  border: "none",
  cursor: "pointer",
  padding: "6px 10px 2px 4px",
  color: "var(--text-dim)",
  font: "inherit",
  fontSize: 11,
  textTransform: "uppercase",
  letterSpacing: 0.4,
};
/** The view's top row — the list's toolbar or the editor's header — which never scrolls. */
const pinned: React.CSSProperties = {
  ...footer,
  flex: "none",
  borderTop: "none",
  borderBottom: "1px solid var(--border)",
};
/** The view's body: the one part that scrolls. */
const body: React.CSSProperties = { flex: 1, minHeight: 0, overflow: "auto" };
const notDrawnNote: React.CSSProperties = { ...reason, padding: "6px 8px", whiteSpace: "normal" };
const row: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "120px 1fr",
  alignItems: "center",
  gap: 8,
  padding: "2px 10px",
};
const input: React.CSSProperties = {
  width: "100%",
  background: "var(--bg-panel)",
  color: "var(--text)",
  border: "1px solid var(--border)",
  borderRadius: 3,
  padding: "2px 6px",
  font: "inherit",
};
