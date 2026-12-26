import { lazy, Suspense, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { historyFor } from "../../engine/commands/historyFor";
import { activeWorkspaceMode, documentKindOf, subscribeWorkspaceMode } from "../../state/documents";
import { workspaceMode } from "../../engine/workspaceModes";
import { MODEL_SPACE } from "../../engine/scene/layout";
import type { StringKey } from "../../i18n/catalog";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import type { Drawing } from "../../engine/scene/drawing";
import type { DimensionEntity } from "../../engine/scene/entity";
import type { Entity } from "../../engine/scene/entity";
import { BY_LAYER } from "../../engine/scene/entity";
import { STANDARD_LINETYPES, STANDARD_LINEWEIGHTS } from "../../engine/scene/linetype";
import { ColorField, type ColorFieldText } from "../common/ColorField";
import { Select } from "../common/Select";
import { Toggle } from "../common/Toggle";
import { bus } from "../../ipc/bus";
import { t, tPlural } from "../../i18n/t";
import { entityTypeName } from "../../i18n/entityTypeName";
import { useLanguage } from "../../i18n/useLanguage";
import { useSettingsStore } from "../../state/settingsStore";
import { assignMaterial, canCarryMaterial, materialChoices } from "../../engine/scene/materialEdit";
import { whyNotEditable } from "../../engine/scene/blockEdit";
import { preselectBlockToEdit } from "../../commands/block/blockEditCommands";
import { resetBlockRefParams } from "../blockContextActions";
import {
  componentParamFields,
  displayFields,
  type ChoiceField,
  type NumberField,
  dimOverrideFields,
  type TextField,
  type ToggleField,
  type ReadingField,
} from "../../engine/scene/properties";
import { registry } from "../../commands/registry";
import { runGesture } from "../../commands/gesture";
import { nodeSetCommand } from "../../commands/graph/nodeCommands";
import { nodeTypeOf } from "../../engine/graph/nodeTypes";
import {
  NEW_PICK_NODE,
  NO_PICK_NODE,
  pickNodeHolding,
  pickNodes,
  preselectPickTarget,
} from "../../commands/graph/nodePickCommands";
import type { CommandSession } from "../../commands/session";
import { namedTables } from "../../engine/scene/plotStyle";

/**
 * The Properties palette (spec.md §14 gap 8).
 *
 * **The most-referenced blocker in the spec** — six other sections defer to it,
 * because it is where §7's appearance overrides and §8's style overrides are
 * meant to be edited and there has been nowhere to do it. Everything it changes
 * was already expressible on an entity; what was missing was a surface.
 *
 * Reads the Drawing directly and re-renders on its notification, as the Layers
 * panel does: the selection is small, and a mirrored copy would be a second thing
 * to keep in sync with the one that matters.
 *
 * **Every edit is one undoable step**, through the same history the commands use.
 * A palette that mutated entities directly would be the one place in the app
 * where Ctrl+Z did not work.
 */
export function PropertiesPanel({
  drawing,
  session,
}: {
  drawing: Drawing;
  /** ⚠ Only for RUNNING commands — see the pick row. Nothing here mutates through it. */
  session: CommandSession;
}) {
  const [, bump] = useState(0);
  useEffect(() => drawing.subscribe(() => bump((n) => n + 1)), [drawing]);
  // ⚠ dockview mounts this panel in its own React root, so `App.tsx`
  // re-rendering on a language change never reaches it — the Layers panel
  // stayed French under an English menu bar for exactly this reason.
  const language = useLanguage();

  /**
   * ⚠ Draft's words for the portable colour swatch. `ColorField` may import
   * nothing outside `ui/common`, so the catalogue reaches it as a VALUE — the
   * same way `ChooserText` reaches `FileChooser` from `FileDialog`.
   *
   * ⚠ Memoised on the LANGUAGE, not on `[]`. A frozen object would leave the
   * swatch in the previous language after a switch, which is the trap
   * `useLanguage` exists for one level up.
   */
  const colorText: ColorFieldText = useMemo(
    () => ({
      none: t("colorField.none"),
      custom: t("colorField.custom"),
      customAria: (label) => t("colorField.customAria", { label }),
    }),
    [language],
  );

  const modeId = useSyncExternalStore(
    subscribeWorkspaceMode,
    activeWorkspaceMode,
    activeWorkspaceMode,
  );
  const units = useSettingsStore((s) => s.units);

  const selected = [...drawing.selected]
    .map((id) => drawing.get(id))
    .filter((e): e is Entity => e !== undefined);

  if (!selected.length) {
    const modeDef = workspaceMode(modeId);
    const activeLayer = drawing.layer(drawing.activeLayer);
    const activeLayout =
      drawing.activeSpace === MODEL_SPACE
        ? null
        : drawing.layouts().find((l) => l.id === drawing.activeSpace);
    const spaceLabel = activeLayout ? activeLayout.name : t("propPanel.overview.modelSpace");
    const entityCount = [...drawing.all()].length;
    return (
      <div style={{ display: "flex", flexDirection: "column" }} data-testid="properties-overview">
        <div style={groupName}>{t("propPanel.overview.heading")}</div>
        <Row label={t("propPanel.overview.workspace")}>
          <span>{t(modeDef.labelKey as StringKey)}</span>
        </Row>
        <Row label={t("propPanel.overview.space")}>
          <span>{spaceLabel}</span>
        </Row>
        <Row label={t("propPanel.layer")}>
          <span>{activeLayer?.name ?? drawing.activeLayer}</span>
        </Row>
        <Row label={t("propPanel.overview.units")}>
          <span>
            {units.baseUnit} ({units.lengthType})
          </span>
        </Row>
        <Row label={t("propPanel.overview.objects")}>
          <span>{entityCount}</span>
        </Row>
        <div style={empty}>{t("propPanel.empty")}</div>
      </div>
    );
  }

  /** Apply a change to every selected entity as ONE undoable step. */
  const apply = (change: (e: Entity) => Entity, label: string) => {
    const after = selected.map(change);
    historyFor(drawing).execute(new ModifyEntitiesCommand(drawing, selected, after, label));
    // The canvas resolves appearance itself and cannot see React state, so it
    // has to be told an appearance change happened — the same signal the Layers
    // panel sends.
    bus.emit("theme:changed", undefined);
  };

  // Every plot style name the drawing carries, across its tables (§13.1b). An
  // entity assigned "Faint" plots as Faint on any sheet whose table has one,
  // which is how the name-keyed lookup already works for a layer's assignment.
  const plotStyleNames = [
    ...new Set(namedTables(drawing.plotStyleTables()).flatMap((tbl) => tbl.styles.map((st) => st.name))),
  ].sort();

  // `docs/internal/MATERIALS_SCOPE.md` §9's row, worked out once for the render below.
  const materials = drawing.materials();
  const materialRowShown =
    materials.length > 0 && selected.some((e) => canCarryMaterial(e) || e.material !== undefined);
  const materialValue = shared(selected, (e) => e.material ?? NO_MATERIAL);
  /**
   * ⚠ "No material of its own" is ByLAYER (`Layer.material`, 0.6.6): the
   * option says what the object then takes — its layer's material by name,
   * "None" when no layer of the selection has one, and "varies" when the
   * selection's layers disagree. It still CLEARS the object's own either way.
   */
  const ownless = selected.filter((e) => e.material === undefined);
  const layerMaterials = new Set((ownless.length ? ownless : selected).map((e) => drawing.layer(e.layerId)?.material));
  const [onlyLayerMaterial] = [...layerMaterials];
  const byLayerLabel =
    layerMaterials.size > 1
      ? t("propPanel.material.byLayerVaries")
      : onlyLayerMaterial === undefined
        ? t("propPanel.material.none")
        : t("propPanel.material.byLayer", {
            name: drawing.material(onlyLayerMaterial)?.name ?? t("propPanel.material.missing"),
          });
  const materialOptions = [
    { value: NO_MATERIAL, label: byLayerLabel },
    ...materialChoices(materials),
    // An object naming a material the table no longer holds — said, not hidden.
    ...(materialValue && materialValue !== NO_MATERIAL && !drawing.material(materialValue)
      ? [{ value: materialValue, label: t("propPanel.material.missing") }]
      : []),
  ];

  const kinds = [...new Set(selected.map((e) => e.type))];
  // ⚠ Through `tPlural`, so ZERO and ONE follow the LANGUAGE — and the entity
  // type is a PARENTHETICAL, never a grammatical constituent: French needs
  // *un solide* but *une polyligne*, and no article fits both (decided 2026-08-22).
  const heading =
    selected.length === 1
      ? entityTypeName(selected[0].type)
      : kinds.length === 1
        ? tPlural("propPanel.selection.typed", selected.length, {
            type: entityTypeName(kinds[0]),
          })
        : tPlural("propPanel.selection.plain", selected.length);

  // §7.7's group, NAMED here and not editable here. Saying what the selection IS
  // is this panel's job, and a group is the largest thing it can be — but a
  // rename needs a text `Field`, which the union does not have, so `GROUPEDIT
  // REName` is the surface (§7.7 records the gap).
  //
  // Only when EVERY selected object is in the same group: "group Stair" over a
  // selection that is half a stair and half something else would be a claim
  // about the selection that is not true of it.
  const group = shared(selected, (e) => e.group ?? "");

  // §17's pick row, read once for the render below.
  const graph = drawing.nodeGraph();
  const pickedBy = pickNodeHolding(graph, selected.map((e) => e.id));
  /**
   * The node that DREW this selection, when every one of it was generated —
   * §17.3's `node:` stamp read back, shortened to the node id a drafter sees in
   * the editor.
   */
  const madeBy = shared(selected, (e) => e.generatedBy ?? "");
  const madeByNode = madeBy?.startsWith("node:") ? madeBy.slice("node:".length) : null;

  return (
    <div style={{ height: "100%", overflow: "auto", font: "12px/1.6 system-ui, sans-serif" }}>
      <div style={title}>
        {heading}
        {group ? (
          // Not `.hint`: that sets a COLOUR and nothing else, so as a span it
          // would sit on this line reading "3 objects (line)group Stair".
          <span style={{ marginLeft: "0.6em", opacity: 0.7, textTransform: "none" }}>
            {t("propPanel.group", { name: group })}
          </span>
        ) : null}
      </div>

      <Group name={t("propPanel.general")}>
        <Row label={t("propPanel.layer")}>
          <Select
            value={shared(selected, (e) => e.layerId) ?? ""}
            options={drawing.layers().map((l) => ({ value: l.id, label: l.name }))}
            placeholder={varies()}
            ariaLabel={t("propPanel.layer")}
            onChange={(id) => apply((e) => ({ ...e, layerId: id }), "Change layer")}
          />
        </Row>
        <Row label={t("propPanel.color")}>
          <ColorField
            value={colourOf(shared(selected, (e) => e.color))}
            ariaLabel={t("propPanel.color")}
            text={colorText}
            onChange={(v) =>
              apply((e) => ({ ...e, color: v ?? BY_LAYER }), "Change color")
            }
          />
        </Row>
        <Row label={t("propPanel.linetype")}>
          <Select
            value={shared(selected, (e) => e.linetype) ?? ""}
            options={[
              { value: BY_LAYER, label: "ByLayer" },
              ...STANDARD_LINETYPES.map((l) => ({ value: l.name, label: l.name })),
            ]}
            placeholder={varies()}
            ariaLabel={t("propPanel.linetype")}
            onChange={(v) => apply((e) => ({ ...e, linetype: v }), "Change linetype")}
          />
        </Row>
        <Row label={t("propPanel.lineweight")}>
          <Select
            value={String(shared(selected, (e) => String(e.lineweight)) ?? "")}
            options={[
              { value: BY_LAYER, label: "ByLayer" },
              ...STANDARD_LINEWEIGHTS.map((w) => ({
                value: String(w),
                label: `${w.toFixed(2)} mm`,
              })),
            ]}
            placeholder={varies()}
            ariaLabel={t("propPanel.lineweight")}
            onChange={(v) =>
              apply(
                (e) => ({ ...e, lineweight: v === BY_LAYER ? BY_LAYER : Number(v) }),
                "Change lineweight",
              )
            }
          />
        </Row>
        {/*
          §17's `pick`, from the DRAWING end (requested 2026-09-02: *assigning
          an object to a node through its properties*).

          ⚠⚠ **A DOOR onto `NODEPICK`, never a second way of doing what it
          does** — `GraphRail`'s rule and §11.1's. Writing the id into the node
          from here would skip the generated-entity refusal, the recompute and
          the undo step, and would look identical until the day it did not.

          ⚠ Shown only when the drawing HAS a graph, or when this selection is
          already read by one. That is the `plotStyle` row's rule directly above,
          for its reason: a chooser whose only option is "none" is a control that
          looks broken, and its absence is the truth — there are no nodes to
          assign to. `NODEPICK` still starts the first one from the prompt.
        */}
        {(graph.nodes.length > 0 || pickedBy !== null) && (
          <Row label={t("propPanel.pickNode")}>
            {madeByNode ? (
              /* ⚠ TEXT, not a chooser. §17.3 replaces generated geometry with
                 fresh ids every pass, so a pick node holding one would read it
                 once and never again — `pick` refuses it and so does `NODEPICK`.
                 Offering the choice here and refusing it after the click would
                 be a control that exists to say no. */
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={{ opacity: 0.7 }}>
                  {t("propPanel.pickNode.generated", { node: madeByNode })}
                </span>
                {(() => {
                  const gNode = graph.nodes.find((n) => n.id === madeByNode);
                  const nDef = gNode ? nodeTypeOf(gNode.type) : undefined;
                  const mergedParams: Record<string, number | string | boolean> = {
                    ...(nDef?.params ?? {}),
                    ...(gNode?.params ?? {}),
                  };
                  const numEntries = Object.entries(mergedParams).filter(
                    (entry): entry is [string, number] => typeof entry[1] === "number",
                  );
                  return (
                    <>
                      {numEntries.slice(0, 6).map(([k, v]) => (
                        <div key={k} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11 }}>
                          <span style={{ width: 64, overflow: "hidden", textOverflow: "ellipsis", color: "var(--text-dim)" }}>
                            {k}
                          </span>
                          <input
                            type="number"
                            aria-label={k}
                            defaultValue={v}
                            key={k + ":" + String(v)}
                            style={{ width: 72, fontSize: 11, padding: "2px 4px" }}
                            onBlur={(ev) => {
                              const n = Number(ev.target.value);
                              if (!Number.isFinite(n) || n === v) return;
                              void runGesture(session, nodeSetCommand, [madeByNode, k, String(n)]).catch(() => {});
                            }}
                            onKeyDown={(ev) => {
                              if (ev.key === "Enter") (ev.target as HTMLInputElement).blur();
                            }}
                          />
                        </div>
                      ))}
                      <button
                        type="button"
                        data-testid="prop-open-nodegraph"
                        style={{
                          marginTop: 2,
                          padding: "3px 8px",
                          fontSize: 11,
                          borderRadius: 4,
                          border: "1px solid var(--border)",
                          background: "var(--bg-elev)",
                          color: "var(--text)",
                          cursor: "pointer",
                          alignSelf: "flex-start",
                        }}
                        onClick={() => bus.emit("pane:mode", { documentId: drawing.id, mode: "graph" })}
                      >
                        {t("propPanel.openNodeGraph")}
                      </button>
                    </>
                  );
                })()}
              </div>
            ) : (
              <Select
                value={pickedBy?.id ?? NO_PICK_NODE}
                options={[
                  { value: NO_PICK_NODE, label: t("propPanel.pickNode.none") },
                  ...pickNodes(graph).map((n) => ({ value: n.id, label: n.id })),
                  { value: NEW_PICK_NODE, label: t("propPanel.pickNode.new") },
                ]}
                ariaLabel={t("propPanel.pickNode")}
                onChange={(v) => {
                  const def = registry.get("graph.nodePick");
                  if (!def) return;
                  preselectPickTarget(v);
                  void session.run(def); // void-safe: session.run — see sessionRunNeverRejects.test.ts
                }}
              />
            )}
          </Row>
        )}
        {plotStyleNames.length > 0 && (
          // §13.1b's per-entity plot style. A GENERAL row, not a geometry one —
          // it works "exactly as §7.1 does for color", so it applies to every
          // selected object and shows VARIES when they disagree.
          //
          // ⚠ Shown only when the drawing HAS tables. A dropdown offering
          // nothing but ByLayer is a control that looks broken; its absence is
          // the truth, which is that there are no styles to assign.
          <Row label={t("propPanel.plotStyle")}>
            <Select
              value={shared(selected, (e) => e.plotStyle ?? BY_LAYER) ?? ""}
              options={[
                { value: BY_LAYER, label: "ByLayer" },
                ...plotStyleNames.map((n) => ({ value: n, label: n })),
              ]}
              placeholder={varies()}
              ariaLabel={t("propPanel.plotStyle")}
              onChange={(v) =>
                apply(
                  // ByLayer REMOVES the field — absence is what means ByLayer.
                  (e) =>
                    ({
                      ...e,
                      plotStyle: v === BY_LAYER ? undefined : v,
                    }) as typeof e,
                  "Change plot style",
                )
              }
            />
          </Row>
        )}
        {materialRowShown && (
          // `docs/internal/MATERIALS_SCOPE.md` §9. Shown only when the drawing HAS materials —
          // the plot-style row's rule above — and when the selection holds
          // something that can carry one or already names one.
          //
          // ⚠ Unassigned is BYLAYER since 0.6.6 — layers carry a material
          // (`Layer.material`) — and the option names what that resolves to.
          <Row label={t("propPanel.material")}>
            <Select
              value={materialValue ?? ""}
              options={materialOptions}
              placeholder={varies()}
              ariaLabel={t("propPanel.material")}
              onChange={(v) => {
                const { before, after } = assignMaterial(selected, v === NO_MATERIAL ? undefined : v);
                if (!before.length) return;
                historyFor(drawing).execute(
                  new ModifyEntitiesCommand(
                    drawing,
                    before,
                    after,
                    v === NO_MATERIAL ? "Clear material" : "Assign material",
                  ),
                );
              }}
            />
          </Row>
        )}
      </Group>

      {selected.length === 1 && (
        <Geometry entity={selected[0]} onChange={(next) => apply(() => next, "Edit geometry")} />
      )}
      {/* §17.6's PARAMETERS, for one component reference at a time — `.amsys`
          §3.3's panel, first slice. Its OWN group for `DimOverrides`' reason:
          these are not the reference's geometry, they are the definition's
          declared numbers as this instance holds them. */}
      {selected.length === 1 && selected[0].type === "blockref" && (
        <BlockInstanceActions
          entity={selected[0]}
          drawing={drawing}
          session={session}
        />
      )}
      {selected.length === 1 && selected[0].type === "blockref" && (
        <ComponentParams
          entity={selected[0]}
          drawing={drawing}
          onChange={(next) => apply(() => next, "Component parameters")}
        />
      )}
      {/* §8.3's entity overrides, for one dimension at a time. Its OWN group,
          because these are not the dimension's geometry — they are the style it
          has detached from, and a row of them under "Geometry" would say the
          dimension owns values it is only borrowing. */}
      {selected.length === 1 && selected[0].type === "dimension" && (
        <DimOverrides
          entity={selected[0]}
          drawing={drawing}
          onChange={(next) => apply(() => next, "Dimension override")}
        />
      )}
      {selected.length > 1 && (
        <div style={note}>{t("propPanel.multiNote", { count: selected.length })}</div>
      )}
      {documentKindOf(drawing) === "ambd" && modeId !== "bim" && (
        <Suspense fallback={null}>
          <LazyBimInspector drawing={drawing} session={session} />
        </Suspense>
      )}
    </div>
  );
}

/**
 * §8.3's entity overrides — the style properties this dimension has detached.
 *
 * ⚠ **Every row reads the RESOLVED value and writes through `withOverride`**, so
 * setting one back to what the style says REMOVES the override rather than
 * freezing the field. `DIMOVERRIDE` uses the same helper; the panel is a second
 * surface onto one rule, not a second rule.
 */
function DimOverrides({
  entity,
  drawing,
  onChange,
}: {
  entity: Entity;
  drawing: Drawing;
  onChange: (next: Entity) => void;
}) {
  const dim = entity as DimensionEntity;
  // The RAW style, not `dimStyleFor` — that one folds in the overrides and the
  // annotation scale, and a row must compare against what the style itself says
  // or "equal to the style" could never be true.
  const style = drawing.dimStyle(dim.styleId);
  // ⚠ The units as a HOOK, so a drawing switched to feet and inches grows the
  // fix/098 row at once — and loses it when switched back.
  const lengthType = useSettingsStore((s) => s.units.lengthType);
  const baseUnit = useSettingsStore((s) => s.units.baseUnit);
  const fields = dimOverrideFields(style, drawing.textStyles(), { lengthType, baseUnit });
  const overridden = Object.keys(dim.overrides ?? {}).length;
  return (
    <Group name={t("propPanel.dimStyle")}>
      <div style={note}>
        {overridden === 0
          ? t("propPanel.following")
          : tPlural("propPanel.overridden", overridden)}
      </div>
      {fields.map((f) =>
        f.kind === "number" ? (
          <NumberRow key={f.label} field={f} entity={entity} onChange={onChange} />
        ) : f.kind === "choice" ? (
          <ChoiceRow key={f.label} field={f} entity={entity} onChange={onChange} />
        ) : f.kind === "text" ? (
          <TextRow key={f.label} field={f} entity={entity} onChange={onChange} />
        ) : f.kind === "reading" ? (
          <ReadingRow key={f.label} field={f} entity={entity} />
        ) : (
          <ToggleRow key={f.label} field={f} entity={entity} onChange={onChange} />
        ),
      )}
    </Group>
  );
}

/**
 * A component reference's EXPOSED parameters, as rows that edit this instance.
 *
 * ⚠ Nothing at all for an ordinary block, or for a component whose parameters
 * are all hidden. An empty "Parameters" heading over a block would claim it
 * had some; `COMPPARAM` is how a hidden one is shown, and the command line is
 * where that is said.
 */
function BlockInstanceActions({
  entity,
  drawing,
  session,
}: {
  entity: Entity;
  drawing: Drawing;
  session: CommandSession;
}) {
  if (entity.type !== "blockref") return null;
  const def = drawing.block(entity.definitionId);
  if (!def) return null;
  const used = drawing.blockUsage().get(def.id) ?? 0;
  const refusal = whyNotEditable(def);
  const hasOverrides = Boolean(entity.params && Object.keys(entity.params).length > 0);
  const refLabel = used === 0 ? t("blocks.use.unused") : tPlural("blocks.use.refs", used);
  return (
    <Group name={t("propPanel.block.group")}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, fontSize: 11 }}>
        <strong style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {def.name}
        </strong>
        <span style={{ color: "var(--text-dim)", whiteSpace: "nowrap" }}>{refLabel}</span>
      </div>
      <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
        <button
          type="button"
          data-testid="prop-block-edit-btn"
          disabled={refusal !== null}
          title={refusal ?? t("blocksPanel.tip.edit", { name: def.name })}
          onClick={() => {
            const cmd = registry.get("block.edit");
            if (!cmd) return;
            preselectBlockToEdit(def.name);
            void session.run(cmd).catch(() => {});
          }}
          style={{
            flex: 1,
            padding: "4px 6px",
            borderRadius: 4,
            border: "1px solid var(--accent)",
            background: "var(--bg-panel)",
            color: refusal ? "var(--text-dim)" : "var(--accent)",
            fontSize: 11,
            fontWeight: 600,
            cursor: refusal ? "default" : "pointer",
          }}
        >
          {t("propPanel.block.editDef")}
        </button>
        {hasOverrides && (
          <button
            type="button"
            data-testid="prop-component-reset-btn"
            onClick={() => resetBlockRefParams(drawing, entity.id)}
            style={{
              padding: "4px 6px",
              borderRadius: 4,
              border: "1px solid var(--border)",
              background: "var(--bg-panel)",
              color: "var(--text)",
              fontSize: 11,
              cursor: "pointer",
            }}
          >
            {t("propPanel.block.resetParams")}
          </button>
        )}
      </div>
    </Group>
  );
}

function ComponentParams({
  entity,
  drawing,
  onChange,
}: {
  entity: Entity;
  drawing: Drawing;
  onChange: (next: Entity) => void;
}) {
  // ⚠ Read as a HOOK, above the early return, so a units change re-renders a
  // length row in the new format and the hook order never varies.
  const units = useSettingsStore((s) => s.units);
  if (entity.type !== "blockref") return null;
  const def = drawing.block(entity.definitionId);
  const rows = def ? componentParamFields(def, units) : [];
  if (!rows.length) return null;
  return (
    <Group name={t("propPanel.parameters")}>
      {rows.map(({ name, field: f, refusal }) =>
        // ⚠ `key={f.label}` — the parameter's ID, which a rename does not
        // change, so a half-typed box survives the author renaming its row.
        // ⚠ `refusal` is what a row SAYS when it will not take a value — out
        // of range, or not whole — rather than clamping it silently (D4).
        f.kind === "number" ? (
          <NumberRow key={f.label} field={f} entity={entity} onChange={onChange} name={name} refusal={refusal} />
        ) : f.kind === "toggle" ? (
          // A SWITCH, never a checkbox — the owner's standing rule, and the
          // one this panel's ToggleRow already keeps.
          <ToggleRow key={f.label} field={f} entity={entity} onChange={onChange} name={name} />
        ) : f.kind === "reading" ? (
          // ⚠ A parameter a FORMULA sets (`.amsys` §3.2): shown with the
          // formula, never a box — see `componentParamFields`.
          <ReadingRow key={f.label} field={f} entity={entity} name={name} />
        ) : (
          <TextRow key={f.label} field={f} entity={entity} onChange={onChange} name={name} refusal={refusal} />
        ),
      )}
    </Group>
  );
}

/** The numeric fields of whichever entity this is. */
function Geometry({
  entity,
  onChange,
}: {
  entity: Entity;
  onChange: (next: Entity) => void;
}) {
  // ⚠⚠ `displayFields`, NOT `editableFields`. The panel SHOWS more than it lets
  // a drafter change: `editableFields` now excludes readings by type so the
  // PROPERTIES command cannot offer a keyword for a row with no `set`, and
  // calling it here would have made the spline identity rows exist, typecheck
  // and never appear. **Built, gated, and invisible** — which is the failure this
  // repository has shipped three times.
  //
  // ⚠ **And it cannot silently go back.** Wiring this to `editableFields` again
  // makes the `reading` branch below unreachable — *"'"number" | "text" |
  // "toggle" | "choice"' and '"reading"' have no overlap"* — so the compiler
  // objects rather than the rows quietly vanishing. **Measured: the mutation
  // produces three type errors and passes every test**, which is the right way
  // round for a wiring mistake no assertion can see.
  const fields = displayFields(entity);
  // ⚠ A hatch's rows are its PATTERN, not its geometry — its geometry belongs to
  // its boundary, which is why `editableFields` offers none of it. Calling the
  // group "Geometry" over a Pattern scale row would be the code contradicting
  // itself in the one place a drafter can read it.
  const group = entity.type === "hatch" ? t("propPanel.pattern") : t("propPanel.geometry");
  if (!fields.length) {
    return (
      <Group name={group}>
        <div style={note}>
          {t("propPanel.noGeometry", { type: entityTypeName(entity.type) })}
        </div>
      </Group>
    );
  }
  return (
    <Group name={group}>
      {fields.map((f) =>
        // ⚠ `key={f.label}` is the CANONICAL label and must stay so: a React key
        // built from `t(f.labelKey)` would change on a language switch, so every
        // row would unmount and remount and a half-typed box would lose focus
        // and its text. The key is identity, like everything else `label` feeds.
        //
        // ⚠ A `switch` over `kind`, not a chain of "does it have options?"
        // guesses. `Field` is a union so that a fourth control type cannot be
        // added without TypeScript demanding this render it — the same
        // exhaustiveness the entity union gives bounds and hit-testing.
        f.kind === "number" ? (
          <NumberRow key={f.label} field={f} entity={entity} onChange={onChange} />
        ) : f.kind === "choice" ? (
          <ChoiceRow key={f.label} field={f} entity={entity} onChange={onChange} />
        ) : f.kind === "text" ? (
          <TextRow key={f.label} field={f} entity={entity} onChange={onChange} />
        ) : f.kind === "reading" ? (
          <ReadingRow key={f.label} field={f} entity={entity} />
        ) : (
          <ToggleRow key={f.label} field={f} entity={entity} onChange={onChange} />
        ),
      )}
    </Group>
  );
}

/**
 * One property whose values are a named set — a hatch's pattern, its island mode.
 *
 * Committed on CHANGE rather than on blur, unlike the number box beside it, and
 * the difference is not an inconsistency: picking from a list is one gesture
 * that cannot pass through a half-typed value, which is the whole reason the
 * number box waits.
 */
function ChoiceRow({
  field,
  entity,
  onChange,
}: {
  field: ChoiceField;
  entity: Entity;
  onChange: (next: Entity) => void;
}) {
  return (
    <Row label={t(field.labelKey)}>
      <Select
        value={field.get(entity)}
        // ⚠ `ariaLabel`, NOT `aria-label`. A JSX attribute containing a HYPHEN
        // is exempt from excess-property checking on a custom component, so
        // `aria-label` compiled, did nothing, and left two dropdowns that a
        // screen reader announces only as "combobox". Reading the accessibility
        // tree found it; `npx tsc` never would.
        ariaLabel={t(field.labelKey)}
        onChange={(v) => {
          const next = field.set(entity, v);
          if (next) onChange(next);
        }}
        // ⚠ `o.labelKey ? … : o.label` — the fallback is not laziness. A hatch
        // pattern name and a text style name come from the DRAWING, so they
        // have no key and must never get one. Only authored options do.
        options={field.options.map((o) => ({
          value: o.value,
          label: o.labelKey ? t(o.labelKey) : o.label,
        }))}
      />
    </Row>
  );
}

/**
 * One on/off property — §8.2's background mask is the first.
 *
 * A SWITCH rather than a checkbox: a checkbox says "include this in what I am
 * about to do" and a switch says "this is on", and every one of these is the
 * second. `Toggle.tsx` was copied from the editor for this. ⛔ This used to add
 * "which closes one of the two one-sided files SHARED_UI.md §1 records" — an
 * unfounded citation to a section of a document that had no §1 and did not exist
 * until 2026-08-29. See `theme/tokens.css`'s Toggle block.
 */
function ToggleRow({
  field,
  entity,
  onChange,
  name,
}: {
  field: ToggleField;
  entity: Entity;
  onChange: (next: Entity) => void;
  /** Drawing data shown in place of `labelKey` — see `ComponentParamRow.name`. */
  name?: string;
}) {
  const shown = name ?? t(field.labelKey);
  return (
    <Row label={shown}>
      <Toggle
        // The visible name is the row's own left column, so the switch carries
        // no label of its own — and therefore needs an accessible name, or it
        // announces as "switch" and nothing else.
        label=""
        ariaLabel={shown}
        checked={field.get(entity)}
        onChange={(v) => {
          const next = field.set(entity, v);
          if (next) onChange(next);
        }}
      />
    </Row>
  );
}

/**
 * One numeric field.
 *
 * Committed on BLUR or Enter rather than on every keystroke: typing `12` into a
 * radius passes through `1`, and committing that would put an undo step and a
 * regenerated solid between the two digits.
 */
/**
 * One free-text field — §8.7's prefix and suffix, §8.3's colours and lineweight.
 *
 * Committed on BLUR or Enter, exactly as the number row beside it and for the
 * same reason: a half-typed `#ff00` is not a colour, and a row that committed
 * per keystroke would refuse it three times on the way to a value that is fine.
 *
 * ⚠ **It renders a plain box and knows NOTHING about what the string means.**
 * A colour row and a lineweight row are the same control here; the field's own
 * `set` parses and refuses, and on a refusal the box goes back to what it was —
 * the number row's contract, unchanged.
 */
/**
 * A row that is SHOWN and cannot be typed into.
 *
 * ⚠ No `onChange`, and that is the API saying so — a `ReadingField` has no
 * `set`, so there is nothing this could call even by mistake. §7.5b's underlay
 * rows and this one are the two places the panel reports rather than edits.
 */
function ReadingRow({
  field,
  entity,
  name,
}: {
  field: ReadingField;
  entity: Entity;
  /** Drawing data shown in place of `labelKey` — see `ComponentParamRow.name`. */
  name?: string;
}) {
  // ⚠ `Row`, like every other kind. The first version wrote its own
  // `prop-row`/`prop-label` divs — class names that exist in NO stylesheet in
  // this repository, so the row would have rendered unstyled beside four that
  // are not. Found by reading a sibling rather than by looking at it.
  return (
    <Row label={name ?? t(field.labelKey)}>
      {/*
        ⚠ Dimmed, so it reads as a READING rather than as a control a drafter
        has failed to click. An editable row's value sits in an input; this one
        must not look like an input that stopped working.
      */}
      <span style={{ color: "var(--text-dim)" }}>{field.get(entity)}</span>
    </Row>
  );
}

function TextRow({
  field,
  entity,
  onChange,
  name,
  refusal,
}: {
  field: TextField;
  entity: Entity;
  onChange: (next: Entity) => void;
  /** Drawing data shown in place of `labelKey` — see `ComponentParamRow.name`. */
  name?: string;
  /** Why a refused value was refused, when the row can say — `ComponentParamRow.refusal`. */
  refusal?: (typed: string) => string | null;
}) {
  const shown = name ?? t(field.labelKey);
  const current = field.get(entity);
  const [text, setText] = useState(current);
  const [why, setWhy] = useState<string | null>(null);
  // Re-seeded when the entity changes under us — an undo or a command edit has
  // to show, and a box the drafter is not typing in must never be stale.
  useEffect(() => setText(field.get(entity)), [entity, field]);

  const commit = () => {
    const v = text.trim();
    if (v === current) {
      setText(current);
      setWhy(null);
      return;
    }
    const next = field.set(entity, v);
    if (!next) {
      setText(current);
      setWhy(refusal?.(v) ?? null);
      return;
    }
    setWhy(null);
    onChange(next);
  };

  return (
    <>
      <Row label={shown}>
        <input
          value={text}
          aria-label={shown}
          aria-invalid={why ? true : undefined}
          placeholder={field.placeholderKey ? t(field.placeholderKey) : field.placeholder}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") {
              setText(current);
              setWhy(null);
            }
          }}
          style={input}
        />
      </Row>
      <RefusedNote why={why} />
    </>
  );
}

/**
 * What a row says when it REFUSED a value, under the row it was typed into.
 *
 * ⚠⚠ **Said, because the alternative was silence** (0.6.4 drive test, D4): a
 * component parameter's box used to clamp 5000 to 1200 and say nothing, while
 * INSERT refused the same value aloud. The words are the prompt's own
 * (`rangeProblem`), so the two places cannot word one rule differently.
 */
function RefusedNote({ why }: { why: string | null }) {
  if (!why) return null;
  return (
    <div role="alert" style={refusedNote}>
      {why}
    </div>
  );
}

function NumberRow({
  field,
  entity,
  onChange,
  name,
  refusal,
}: {
  field: NumberField;
  entity: Entity;
  onChange: (next: Entity) => void;
  /** Drawing data shown in place of `labelKey` — see `ComponentParamRow.name`. */
  name?: string;
  /** Why a refused value was refused, when the row can say — `ComponentParamRow.refusal`. */
  refusal?: (typed: string) => string | null;
}) {
  const shown = name ?? t(field.labelKey);
  const current = field.get(entity);
  const [text, setText] = useState(String(round(current)));
  const [why, setWhy] = useState<string | null>(null);
  // Re-seeded when the entity changes under us — a grip drag or an undo has to
  // show in the box, and a box the user is not typing in should never be stale.
  useEffect(() => setText(String(round(field.get(entity)))), [entity, field]);

  const commit = () => {
    const v = Number(text);
    if (!Number.isFinite(v) || v === current) {
      setText(String(round(current)));
      setWhy(null);
      return;
    }
    const next = field.set(entity, v);
    if (!next) {
      setText(String(round(current)));
      setWhy(refusal?.(text) ?? null);
      return;
    }
    setWhy(null);
    onChange(next);
  };

  return (
    <>
      <Row label={shown}>
        <input
          value={text}
          aria-label={shown}
          aria-invalid={why ? true : undefined}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") {
              setText(String(round(current)));
              setWhy(null);
            }
          }}
          style={input}
        />
      </Row>
      <RefusedNote why={why} />
    </>
  );
}

/** The Material row's "none" value — a NUL can never be a material id. */
const NO_MATERIAL = "\0none";

const LazyBimInspector = lazy(() =>
  import("../../bim/ui/BimElementInspector").then((m) => ({ default: m.BimElementInspector })),
);

/** What every selected entity agrees on, or null when they differ. */
function shared<T>(entities: readonly Entity[], read: (e: Entity) => T): T | null {
  const first = read(entities[0]);
  return entities.every((e) => read(e) === first) ? first : null;
}

/** ByLayer and a mixed selection both mean "no single color to show". */
const colourOf = (v: string | null): string | null => (v && v !== BY_LAYER ? v : null);

const round = (v: number) => Math.round(v * 1e6) / 1e6;

/**
 * ⚠ A FUNCTION, not a constant. `const VARIES = t(…)` would resolve at MODULE
 * LOAD and freeze in the boot language — the shape `t.ts` warns about and the
 * one `LayersPanel`'s `STATES` table was written in first.
 */
const varies = () => t("propPanel.varies");

function Group({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div style={{ borderTop: "1px solid var(--border)" }}>
      <div style={groupName}>{name}</div>
      {children}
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

const title: React.CSSProperties = {
  padding: "8px 10px",
  fontWeight: 600,
  textTransform: "capitalize",
};
const groupName: React.CSSProperties = {
  padding: "6px 10px 2px",
  color: "var(--text-dim)",
  fontSize: 11,
  textTransform: "uppercase",
  letterSpacing: 0.4,
};
const row: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "90px 1fr",
  alignItems: "center",
  gap: 8,
  padding: "3px 10px",
};
const input: React.CSSProperties = {
  width: "100%",
  background: "var(--bg-panel)",
  color: "var(--text)",
  border: "1px solid var(--border)",
  borderRadius: 3,
  padding: "3px 6px",
  font: "inherit",
};
const empty: React.CSSProperties = {
  padding: 12,
  color: "var(--text-dim)",
  font: "12px/1.6 system-ui, sans-serif",
};
const note: React.CSSProperties = { ...empty, padding: "4px 10px 8px" };
const refusedNote: React.CSSProperties = { ...note, color: "var(--danger)" };
