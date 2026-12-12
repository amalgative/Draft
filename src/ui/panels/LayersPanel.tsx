import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { StringKey } from "../../i18n/catalog";
import { useEffect, useRef, useState } from "react";
import {
  layerChain,
  layerDeleteRefusal,
  layerState,
  newLayer,
  newLayerRefusal,
  nextLayerName,
} from "../../engine/scene/layer";
import { historyFor } from "../../engine/commands/historyFor";
import {
  AddLayerCommand,
  DeleteLayerCommand,
  SetActiveLayerCommand,
  UpdateLayerCommand,
} from "../../engine/commands/layerCommands";
import { RenameLayerCommand, RESERVED, renameRefusal } from "../../engine/commands/renameCommands";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import type { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import type { Layer } from "../../engine/scene/layer";
import { MODEL_SPACE } from "../../engine/scene/layout";
import { vpFreezeState, withOverride } from "../../engine/scene/vpOverride";
import { bus } from "../../ipc/bus";
import { type ContextMenuItem } from "../common/ContextMenu";
import { ContextMenu } from "../SurfaceMenu";
import { LayerStateIcon, type LayerStateIconId } from "../icons";
import { panelLevelItems } from "./panelLevelMenu";
import { BY_BACKGROUND } from "../../engine/scene/entity";
import { materialChoices } from "../../engine/scene/materialEdit";
import { Select } from "../common/Select";
import {
  STANDARD_LINETYPES,
  STANDARD_LINEWEIGHTS,
  dashArrayFor,
  linetypeByName,
} from "../../engine/scene/linetype";

/**
 * ⚠⚠ **A PICTURE OF THE PATTERN, NOT A TO-SCALE PREVIEW.** `dashArrayFor` works
 * in drawing units × LTSCALE, and a 46 px swatch has no drawing scale at all, so
 * it passes its OWN pixels-per-unit — chosen so the longest standard pattern
 * (`Phantom`, 2.5 units) fits once across. **A drafter must not read dash
 * lengths off this**; the canvas is where scale means anything.
 *
 * ⛔ It CALLS `dashArrayFor` rather than converting here, because that helper
 * already handles three things this would have got wrong: gaps are stored
 * NEGATIVE, a DOT is stored as ZERO length and Canvas draws nothing for it, and
 * an odd-length pattern falls out of phase on every repeat. Its `minVisible`
 * argument exists because the plotter measured visibility in the wrong unit and
 * **plotted `Dashed`, `Hidden` and `Dot` solid** — two producers of one thing is
 * what that cost. `strokeLinecap: round` is what turns the zero-length dash into
 * the dot it represents.
 */
export const SWATCH_W = 46;
export const SWATCH_H = 10;
export const SWATCH_PX_PER_UNIT = 18;

/**
 * ⛔⛔ **THE SIZE IS INLINE BECAUSE A STYLESHEET WAS OVERRIDING THE ATTRIBUTES,
 * AND THIS SHIPPED WRONG.** `tokens.css`'s `.uisel-label svg` sizes every SVG in
 * a `Select` label to 15x15 — correct, because until this swatch every one of
 * them was an ICON. `width={46}` on the element is specificity 0,0,0 and lost:
 * **measured in the shipped build the dash was 15 px, not 46**, in which
 * `Phantom`'s 45 px of pattern is a solid smear. So the column built to stop
 * `Center` and `Phantom` being unreadable WORDS rendered them as unreadable
 * MARKS — the same defect it exists to prevent.
 *
 * ⚠⚠ **Inline rather than a CSS class, because the number is load-bearing in
 * THREE places**: the element's size, the line's `x2`, and the test that asserts
 * the longest standard pattern fits once across. A copy in `tokens.css` would be
 * a fourth place to keep in step, and the first to drift. **An inline style is
 * specificity 1,0,0,0 and wins**; the constant stays the single source.
 *
 * ⛔ **And the test that passed while this was broken could not have failed.** It
 * asserts the markup, `width={46}` is in the markup, and `renderToStaticMarkup`
 * has no CSS — **a markup test proves INTENT and is structurally incapable of
 * proving OUTCOME.** The real verification is the measured render; see
 * `linetypeSwatch.test.tsx` for what the tripwire below can and cannot do.
 */
export function LinetypeSwatch({ name }: { name: string }) {
  const pattern = linetypeByName(name)?.pattern ?? [];
  const dashes = dashArrayFor(pattern, 1, SWATCH_PX_PER_UNIT);
  return (
    <svg
      width={SWATCH_W}
      height={SWATCH_H}
      aria-hidden="true"
      style={{ display: "block", width: SWATCH_W, height: SWATCH_H }}
    >
      <line
        x1={0}
        y1={5}
        x2={SWATCH_W}
        y2={5}
        stroke="currentColor"
        strokeWidth={1}
        strokeLinecap="round"
        strokeDasharray={dashes.length ? dashes.join(" ") : undefined}
      />
    </svg>
  );
}

/**
 * The Layers panel (spec.md §7.1, §11.4).
 *
 * Reads the Drawing directly and re-renders on its change notification, rather
 * than mirroring layers into a store. Layers are small and change rarely, so a
 * duplicate copy would only be a second thing to keep in sync.
 *
 * Every mutation goes through the history engine, so a mis-click here is undoable
 * with the same key as everything else.
 *
 * ⚠⚠ **IT COULD DO EVERYTHING TO A LAYER EXCEPT MAKE ONE OR REMOVE ONE, and it
 * said so in a footer**: "Use the LAYER command to add or delete layers."
 * Reported in use. A panel that names the command a drafter should have typed is
 * the §9 sheet-tabs shape with a sentence over it — **the note is not a door, and
 * writing one is what makes the gap look handled.** Four states, a colour picker,
 * per-viewport freezing and the hierarchy were all here; the two operations every
 * layer list in every CAD has were not.
 *
 * ⚠ **Every action here calls the same function `LAYER` calls** (§11.4): the
 * lookup, the new-layer shape and the delete rules are `layer.ts`'s, and rename is
 * `RenameLayerCommand`'s migration. **The delete rules were ALREADY written
 * twice** and disagreed — see `layerDeleteRefusal`.
 */
/**
 * ⚠⚠ **KEYS, not text — this table is built at MODULE LOAD.**
 *
 * `title: [t("…"), t("…")]` here would resolve once, at import, in whatever
 * language the app happened to boot in, and the toggle would then silently do
 * nothing to these tooltips for the rest of the session. That is the freeze
 * `t.ts` warns about and `filletMessage` documents from the other side; it
 * compiles, it renders, and it is only visible by switching language and
 * looking. The row below resolves `titleKey` at RENDER.
 */
const STATES: {
  key: keyof Pick<Layer, "on" | "frozen" | "locked" | "plot">;
  icon: [on: LayerStateIconId, off: LayerStateIconId];
  titleKey: [on: StringKey, off: StringKey];
}[] = [
  { key: "on", icon: ["on", "off"], titleKey: ["layer.tip.on.off", "layer.tip.on.on"] },
  { key: "frozen", icon: ["frozen", "thawed"], titleKey: ["layer.tip.frozen.off", "layer.tip.frozen.on"] },
  { key: "locked", icon: ["locked", "unlocked"], titleKey: ["layer.tip.locked.off", "layer.tip.locked.on"] },
  { key: "plot", icon: ["plots", "noPlot"], titleKey: ["layer.tip.plot.off", "layer.tip.plot.on"] },
];

/**
 * The `target` of the name editor when the row being named does not exist yet.
 *
 * A sentinel rather than a second piece of state, because "which row has the
 * text box" has exactly one answer and two booleans could disagree about it. It
 * starts with a NUL so no layer name can ever collide with it — names come from
 * a text box and `\0` cannot be typed into one.
 */
const NEW_ROW = "\0new";

/** The Material column's "none" value — a NUL can never be a material id. */
const NO_LAYER_MATERIAL = "\0none";

export function LayersPanel({
  drawing,
  session,
}: {
  drawing: Drawing;
  /**
   * ⚠ For the PANEL-LEVEL menu only — the row menu runs its commands straight
   * through `historyFor(drawing)` and never needed one. Optional for the same
   * reason `HistoryPanel`'s is: the shell can mount a panel before a document
   * exists, and the menu is simply not offered then.
   */
  session?: CommandSession;
}) {
  /**
   * ⚠ Subscribes this panel to the language. Without it the panel keeps its
   * last render after a switch — dockview mounts it outside App's tree, so
   * App re-rendering does not reach it. Proven by driving; see the hook.
   */
  useLanguage();
  // A counter is enough to force a re-read; the Drawing itself is the source.
  const [, bump] = useState(0);
  useEffect(() => drawing.subscribe(() => bump((n) => n + 1)), [drawing]);

  const layers = drawing.layers();
  const active = drawing.activeLayer;
  const usage = drawing.layerUsage();

  const [menu, setMenu] = useState<{ x: number; y: number; layer?: Layer } | null>(null);
  /**
   * The row the footer's buttons act on — SELECTION, which is not the same thing
   * as the current layer.
   *
   * ⚠⚠ **Found by driving, and it was a dead control.** The footer's Delete first
   * acted on the CURRENT layer, which reads sensibly and can never work: "it is
   * the current layer" is one of the delete refusals, so the button was disabled
   * in every state a drawing can be in. **A control that cannot be enabled is
   * worse than an absent one** — it advertises an operation and then refuses it,
   * and a drafter blames themselves for not finding the trick.
   *
   * Null until a row is clicked, and a deleted or renamed row leaves it dangling,
   * which the `selected` lookup below resolves back to null rather than to a
   * stale name — the id is what is held, and the layer is looked up each render.
   */
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = selectedId ? (drawing.layer(selectedId) ?? null) : null;
  /** The row whose name is being typed — an existing layer's id, or `NEW_ROW`. */
  const [editing, setEditing] = useState<{ target: string; text: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => inputRef.current?.select(), [editing?.target]);

  /**
   * Why the typed name cannot be used, or null — the SAME rule each command uses.
   *
   * A new layer and a rename refuse for overlapping but different reasons: both
   * reject a duplicate, only a rename has a `from` to be unchanged from, and only
   * a rename is a migration. Asking the two owners rather than writing a third
   * rule is the whole point of `layer.ts` and `renameCommands.ts` exporting them.
   */
  const nameRefusal = (e: { target: string; text: string }): string | null =>
    e.target === NEW_ROW
      ? newLayerRefusal(layers, e.text)
      : renameRefusal(drawing, "layer", e.target, e.text);

  const commitName = () => {
    if (!editing) return;
    if (nameRefusal(editing)) return; // Stay in the box; the reason is on screen.
    const name = editing.text.trim();
    if (editing.target === NEW_ROW) {
      historyFor(drawing).execute(new AddLayerCommand(drawing, newLayer(name)));
    } else {
      const from = drawing.layer(editing.target);
      // A rename to the same name is not a no-op through the migration — it is a
      // whole undo step that changes nothing, which is worse than doing nothing.
      if (from && from.name !== name) {
        historyFor(drawing).execute(new RenameLayerCommand(drawing, editing.target, name));
      }
    }
    setEditing(null);
  };

  const addLayer = () => setEditing({ target: NEW_ROW, text: nextLayerName(layers) });

  /** Why the SELECTED layer cannot be deleted, or null. Drives the footer. */
  const deleteRefusal = selected ? layerDeleteRefusal(drawing, selected.id) : null;

  const deleteLayer = (l: Layer) => {
    // Asked again at the moment of the click rather than trusted from the render
    // that drew the menu: the drawing can have changed under an open menu, and
    // `DeleteLayerCommand` discards what `deleteLayer` returns, so a refused
    // delete would be a silent no-op with an undo step attached.
    if (layerDeleteRefusal(drawing, l.id)) return;
    historyFor(drawing).execute(new DeleteLayerCommand(drawing, l.id));
  };

  /**
   * §9's VPOVERRIDES, as the column that section asked for.
   *
   * Shown only on a SHEET, because a per-viewport override has no meaning in
   * model space — and it edits the ACTIVATED viewport, because that is what
   * names "this window" (§9's space activation). Other CAD programs grey their own
   * VP columns for exactly that reason; here the header says how to get one.
   */
  const onSheet = drawing.activeSpace !== MODEL_SPACE;
  const window = drawing.activeViewportEntity();

  const freezeHere = (l: Layer, frozen: boolean) => {
    if (!window) return;
    const next = withOverride(window.layerOverrides, l.id, { frozen: frozen || undefined });
    // Sparse: a window whose last override is removed carries no field, so it is
    // byte-identical to one that never had any.
    const { layerOverrides: _drop, ...rest } = window;
    historyFor(drawing).execute(
      new ModifyEntitiesCommand(
        drawing,
        [window],
        [next ? { ...rest, layerOverrides: next } : { ...rest }],
        frozen ? t("layer.menu.freezeInViewport") : t("layer.menu.thawInViewport"),
      ),
    );
    bus.emit("theme:changed", undefined);
  };

  const patch = (l: Layer, p: Partial<Omit<Layer, "id">>, label: string) => {
    historyFor(drawing).execute(new UpdateLayerCommand(drawing, l.id, p, label));
    // The canvas cannot read CSS or the layer table directly, so tell views to
    // repaint after an appearance change.
    bus.emit("theme:changed", undefined);
  };

  /**
   * The MATERIAL column (`Layer.material`, 0.6.6) — what objects on the layer
   * that name none of their own are made of.
   *
   * ⚠ Shown only when the drawing HAS materials, or a layer names one — the
   * Properties row's rule: a column of "None" in every drawing without a
   * material table is width a docked panel does not have. A layer naming one
   * the table no longer holds keeps the column, so it can be seen and cleared.
   */
  const materials = drawing.materials();
  const showMaterial = materials.length > 0 || layers.some((l) => l.material !== undefined);
  const materialOptions = [
    { value: NO_LAYER_MATERIAL, label: t("layer.material.none") },
    ...materialChoices(materials),
  ];
  const materialCell = (l: Layer) => {
    const missing = l.material !== undefined && !drawing.material(l.material);
    return (
      <Select
        ariaLabel={t("layer.aria.materialOf", { name: l.name })}
        value={l.material ?? NO_LAYER_MATERIAL}
        options={
          missing ? [...materialOptions, { value: l.material!, label: t("layer.material.missing") }] : materialOptions
        }
        onChange={(v) =>
          // ⚠ `undefined`, not a sentinel: the field is sparse and absent means
          // `Global` — `updateLayer` removes the key, so a cleared layer is the
          // layer that never had one.
          patch(l, { material: v === NO_LAYER_MATERIAL ? undefined : v }, "Layer material")
        }
      />
    );
  };

  /**
   * One layer's VP cell. Four states, and only one of them is a live toggle —
   * see `vpFreezeState`, which is where the deciding lives and where it is
   * tested.
   */
  const vpFreezeCell = (l: Layer) => {
    const state = vpFreezeState(window, l);
    if (state === "unavailable") {
      return <span style={{ opacity: 0.35 }} title={t("layer.vp.noViewport")}>—</span>;
    }
    if (state === "global") {
      // Disabled rather than absent: the column has a cell for every layer, and
      // a blank one would read as "this layer cannot be overridden" rather than
      // "the drawing already hides it".
      return (
        <span
          style={{ display: "inline-flex", alignItems: "center", opacity: 0.3 }}
          title={t("layer.vp.frozenInDrawing")}
        >
          <LayerStateIcon id="frozen" />
        </span>
      );
    }
    const frozen = state === "frozen";
    return (
      <button
        type="button"
        title={
          frozen
            ? t("layer.vp.frozenHere")
            : t("layer.vp.visibleHere")
        }
        onClick={() => freezeHere(l, !frozen)}
        style={{
          display: "inline-flex",
          alignItems: "center",
          font: "inherit",
          background: "none",
          border: "none",
          padding: "0 3px",
          cursor: "pointer",
          opacity: frozen ? 1 : 0.45,
          color: frozen ? "var(--accent)" : "inherit",
        }}
      >
        <LayerStateIcon id={frozen ? "frozen" : "thawed"} />
      </button>
    );
  };

  /**
   * §11.3's rule, one level over: **every right-click menu carries the way BACK.**
   *
   * A refused action is DISABLED and says why, rather than being absent. An item
   * that vanishes teaches a drafter that the menu is unreliable; one that is
   * greyed and reads "it still holds 3 objects" teaches them the rule — the same
   * argument §11.5's availability predicates make for a greyed menu command.
   */
  const menuItems = (l: Layer): ContextMenuItem[] => {
    const state = layerState(l, (id) => drawing.layer(id));
    const cannotDelete = layerDeleteRefusal(drawing, l.id);
    const isActive = l.id === active;
    const toggle = (
      key: keyof Pick<Layer, "on" | "frozen" | "locked" | "plot">,
      label: string,
    ): ContextMenuItem => ({
      label,
      onClick: () => patch(l, { [key]: !l[key] } as Partial<Omit<Layer, "id">>, `Layer ${key}`),
      // The one state a layer cannot be put into: the current layer must stay
      // visible, or the next thing drawn lands somewhere nobody can see.
      disabled: key === "frozen" && !l.frozen && isActive,
    });
    return [
      {
        label: isActive ? t("layer.menu.isCurrent", { name: l.name }) : t("layer.menu.makeCurrent", { name: l.name }),
        onClick: () => historyFor(drawing).execute(new SetActiveLayerCommand(drawing, l.id)),
        disabled: isActive || state.frozen,
      },
      {
        // ⚠ RENAME is a MIGRATION — the name is the id, so every entity, every
        // viewport override and every block definition moves with it. It is
        // `RenameLayerCommand`'s job, not this panel's, and one undo step.
        label: l.id === RESERVED.layer ? t("layer.menu.renameRefused") : t("layer.menu.rename", { name: l.name }),
        onClick: () => setEditing({ target: l.id, text: l.name }),
        disabled: l.id === RESERVED.layer,
      },
      { label: t("layer.menu.newLayer"), onClick: addLayer, separatorBefore: true },
      {
        label: cannotDelete ? t("layer.menu.deleteRefused", { name: l.name, reason: cannotDelete }) : t("layer.menu.delete", { name: l.name }),
        onClick: () => deleteLayer(l),
        disabled: cannotDelete !== null,
      },
      {
        /**
         * ⚠ **The way BACK from the colour picker**, and §11.3's rule says it has
         * to exist: "a setting that can be turned off in passing and on by
         * nothing is a trap." `<input type="color">` has only hex, so one click
         * on the swatch replaces `ByBackground` with a literal and there is no
         * gesture in the picker that can put it back — the drafter would have
         * silently traded a colour that plots black for one that may not.
         */
        label:
          l.color === BY_BACKGROUND
            ? t("layer.menu.colorIsDefault")
            : t("layer.menu.useDefaultColor"),
        onClick: () => patch(l, { color: BY_BACKGROUND }, "Layer color"),
        disabled: l.color === BY_BACKGROUND,
        separatorBefore: true,
      },
      { ...toggle("on", l.on ? t("layer.menu.turnOff") : t("layer.menu.turnOn")), separatorBefore: true },
      toggle("frozen", l.frozen ? "Thaw" : "Freeze"),
      toggle("locked", l.locked ? "Unlock" : "Lock"),
      toggle("plot", l.plot ? t("layer.menu.doNotPlot") : t("layer.menu.plot")),
    ];
  };

  /** The name cell's text box, shared by New and Rename. */
  const nameEditor = (e: { target: string; text: string }, indent = 0) => {
    const refusal = nameRefusal(e);
    return (
      <input
        ref={inputRef}
        autoFocus
        aria-label={e.target === NEW_ROW ? t("layer.aria.newName") : t("layer.aria.renameLayer")}
        value={e.text}
        title={refusal ?? ""}
        onChange={(ev) => setEditing({ ...e, text: ev.target.value })}
        onKeyDown={(ev) => {
          // ⚠ Stopped from PROPAGATING, both of them. Escape is routed at the
          // window in this app (§10.2's double-cancel) and would reach the
          // command line; Enter in a panel must not become a command-line Enter.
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
        // ⚠ Blur COMMITS rather than cancelling. A drafter who types a name and
        // clicks back onto the drawing means the name; throwing it away because
        // they did not press Enter is the behaviour every rename box is hated
        // for. An invalid name keeps the box, which is why this cannot lose work.
        onBlur={commitName}
        style={{
          font: "inherit",
          width: `calc(100% - ${indent}px)`,
          marginLeft: indent,
          // ⚠⚠ **NO `background` HERE ON PURPOSE.** It used to say
          // `var(--bg)`, and there is no such token — the theme defines
          // `--bg-app`, `--bg-panel` and `--bg-elev`. An unresolved `var()` is
          // invalid at computed-value time, so `background-color` fell back to
          // its INITIAL value, `transparent`, **and the inline declaration still
          // outranked `input:not([type])`, discarding the themed background as
          // well.** Measured in the running app 2026-08-19: `rgba(0, 0, 0, 0)`
          // against `rgb(15, 16, 19)` for every other untyped input.
          // Left to the stylesheet so the colour has ONE home.
          color: "var(--text)",
          border: `1px solid ${refusal ? "var(--danger, #d05)" : "var(--accent)"}`,
          padding: "0 2px",
        }}
      />
    );
  };

  return (
    <div
      /**
       * ⚠ The panel BACKGROUND answers too, not only a row. Layers was the one
       * panel whose right-click was wired at row level ONLY — and
       * `panelMenu.test.ts` counted it as answered, because it matches
       * `onContextMenu` anywhere in the file. Clicking the empty space below
       * the table gave nothing.
       */
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
      style={{
        height: "100%",
        overflow: "auto",
        font: "12px/1.5 system-ui, sans-serif",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr style={{ color: "var(--text-dim)", textAlign: "left" }}>
            <th style={th}>{t("layersPanel.col.name")}</th>
            <th style={{ ...th, width: 30 }}>{t("layersPanel.col.color")}</th>
            <th style={{ ...th, width: 58 }}>{t("layersPanel.col.linetype")}</th>
            <th style={{ ...th, width: 56 }}>{t("layersPanel.col.lineweight")}</th>
            <th style={{ ...th, width: 96 }}>{t("layersPanel.col.state")}</th>
            {onSheet && (
              <th
                style={{ ...th, width: 30 }}
                title={
                  window
                    ? t("layer.vp.frozenHereOnly")
                    : t("layer.vp.chooseViewport")
                }
              >
                {t("layersPanel.col.vp")}
              </th>
            )}
            {showMaterial && (
              <th style={{ ...th, width: 72 }} title={t("layer.tip.material")}>
                {t("layersPanel.col.material")}
              </th>
            )}
            <th style={{ ...th, width: 44, textAlign: "right" }}>{t("layersPanel.col.objects")}</th>
          </tr>
        </thead>
        <tbody>
          {layers.map((l) => {
            const isActive = l.id === active;
            const isSelected = l.id === selectedId;
            // §7.1's NESTED LAYERS. The row is INDENTED by its depth and dimmed
            // by its EFFECTIVE state — a child of a frozen parent has `frozen:
            // false` of its own, and a panel reading the layer's own switches
            // would show it as live while nothing on it drew. That is the
            // "arithmetic right, picture wrong" shape §9's window grid gave.
            const depth = layerChain(l, (id) => drawing.layer(id)).length - 1;
            const state = layerState(l, (id) => drawing.layer(id));
            return (
              <tr
                key={l.id}
                // Clicking anywhere on the row selects it; the NAME button inside
                // still makes it current. Two gestures, because they are two
                // different things — "the one I am acting on" and "the one I am
                // drawing on" — and a layer manager that conflated them could
                // never offer an action the current layer refuses.
                onPointerDown={() => setSelectedId(l.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  // ⚠ The root now answers too, so a row right-click would
                  // otherwise bubble up and replace this menu with the
                  // panel-level one — the row's items would flash and vanish.
                  e.stopPropagation();
                  setSelectedId(l.id);
                  setMenu({ x: e.clientX, y: e.clientY, layer: l });
                }}
                style={{
                  background: isSelected
                    ? "var(--bg-elev)"
                    : isActive
                      ? "var(--bg-elev)"
                      : "transparent",
                  outline: isSelected ? "1px solid var(--accent)" : undefined,
                  outlineOffset: -1,
                  color: state.on && !state.frozen ? "var(--text)" : "var(--text-dim)",
                }}
              >
                <td style={td}>
                  {editing?.target === l.id ? (
                    nameEditor(editing, depth * 12)
                  ) : (
                  <button
                    type="button"
                    title={
                      l.frozen
                        ? t("layer.tip.frozenNotCurrent")
                        : t("layer.tip.clickMakeCurrent")
                    }
                    disabled={l.frozen}
                    onClick={() => historyFor(drawing).execute(new SetActiveLayerCommand(drawing, l.id))}
                    style={{
                      font: "inherit",
                      background: "none",
                      border: "none",
                      padding: 0,
                      color: "inherit",
                      cursor: l.frozen ? "not-allowed" : "pointer",
                      fontWeight: isActive ? 600 : 400,
                      textAlign: "left",
                      // One indent per level of §7.1's hierarchy.
                      paddingLeft: depth * 12,
                    }}
                  >
                    {isActive ? "▸ " : ""}
                    {l.name}
                  </button>
                  )}
                </td>
                <td style={td}>
                  <input
                    type="color"
                    aria-label={t("layer.aria.colorOf", { name: l.name })}
                    // ⚠ `<input type="color">` cannot HOLD `ByBackground` — it
                    // has only hex — so the swatch shows what the colour resolves
                    // to on this screen, and the title says what it is. Without
                    // the title a drafter reads a white swatch as a chosen white.
                    title={
                      l.color === BY_BACKGROUND
                        ? t("layer.tip.backgroundDefault")
                        : l.color
                    }
                    value={toHex(l.color)}
                    onChange={(e) => patch(l, { color: e.target.value }, "Layer color")}
                    style={{
                      width: 20,
                      height: 14,
                      padding: 0,
                      border: "1px solid var(--border)",
                      background: "none",
                      cursor: "pointer",
                    }}
                  />
                </td>
                {/*
                  ⚠ COMPACT IN THE COLUMN, FULL IN THE POPUP. `buttonLabel`
                  overrides only the collapsed trigger, so the column carries the
                  drawn dash a drafter scans by while the list keeps readable
                  names. **The names have to stay the `label`**: `optionText`
                  extracts type-ahead and the accessible name from STRING labels
                  only, so putting the swatch there would silently kill both.
                */}
                <td style={td}>
                  <Select
                    ariaLabel={t("layer.aria.linetypeOf", { name: l.name })}
                    value={l.linetype}
                    buttonLabel={<LinetypeSwatch name={l.linetype} />}
                    options={STANDARD_LINETYPES.map((lt) => ({ value: lt.name, label: lt.name }))}
                    onChange={(v) => patch(l, { linetype: v }, "Layer linetype")}
                  />
                </td>
                {/*
                  ⚠ A NUMBER, NOT A DRAWN THICKNESS. At this width a drawn sample
                  cannot separate 0.05 from 0.09, and the column would be
                  asserting a distinction its own pixels cannot carry.
                  ⚠ `0.00` for a zero weight rather than a "Default" label,
                  matching `PropertiesBar.tsx`'s existing lineweight list — the
                  product already spells it that way and a second spelling here
                  would be a second vocabulary.
                */}
                <td style={td}>
                  <Select
                    ariaLabel={t("layer.aria.lineweightOf", { name: l.name })}
                    value={String(l.lineweight)}
                    buttonLabel={l.lineweight.toFixed(2)}
                    options={STANDARD_LINEWEIGHTS.map((w) => ({
                      value: String(w),
                      label: `${w.toFixed(2)} mm`,
                    }))}
                    onChange={(v) => patch(l, { lineweight: Number(v) }, "Layer lineweight")}
                  />
                </td>
                <td style={stateTd}>
                  {STATES.map((s) => {
                    // icon[0] is the "field is true" state for every row: lit,
                    // frozen, locked, plots. Frozen is deliberately the
                    // prominent one because it hides geometry AND drops it from
                    // extents (spec.md §7.1).
                    const isSet = Boolean(l[s.key]);
                    const cannotFreeze = s.key === "frozen" && !isSet && isActive;
                    return (
                      <button
                        key={s.key}
                        type="button"
                        title={
                          cannotFreeze
                            ? t("layer.tip.currentNotFrozen")
                            : t(s.titleKey[isSet ? 0 : 1])
                        }
                        disabled={cannotFreeze}
                        onClick={() =>
                          patch(
                            l,
                            { [s.key]: !isSet } as Partial<Omit<Layer, "id">>,
                            `Layer ${s.key}`,
                          )
                        }
                        style={{
                          // ⚠ `inline-flex` and not the default: the child is an
                          // SVG now, and an inline replaced element sits on the
                          // TEXT BASELINE, which drops it a few px below the
                          // row's centre. The four buttons looked hand-placed.
                          display: "inline-flex",
                          alignItems: "center",
                          font: "inherit",
                          background: "none",
                          border: "none",
                          // ⚠ 2 px, not 3: four toggles at 16 px plus padding
                          // is the column's whole width, and the two px saved
                          // per side is 8 px of it.
                          padding: "0 2px",
                          cursor: cannotFreeze ? "not-allowed" : "pointer",
                          opacity: cannotFreeze ? 0.3 : isSet ? 1 : 0.45,
                          color: "inherit",
                        }}
                      >
                        <LayerStateIcon id={s.icon[isSet ? 0 : 1]} />
                      </button>
                    );
                  })}
                </td>
                {onSheet && <td style={td}>{vpFreezeCell(l)}</td>}
                {showMaterial && <td style={td}>{materialCell(l)}</td>}
                <td style={{ ...td, textAlign: "right", color: "var(--text-dim)" }}>
                  {usage.get(l.id) ?? 0}
                </td>
              </tr>
            );
          })}
          {/* The row being added, at the end of the list where it will land. */}
          {editing?.target === NEW_ROW && (
            <tr>
              {/*
                ⛔⛔ **THIS NUMBER MUST AGREE WITH THE `<th>` LIST ABOVE**, and
                nothing enforces it: no type checks it and no test can see it,
                because this row only exists while `editing?.target === NEW_ROW`
                and a static render never reaches that state. **The failure is
                silent** — the add-a-layer row quietly stops spanning the table,
                and nobody attributes it to the column they just added.
                ⚠ It was `5 : 4` and the linetype and lineweight columns were
                added without it. **If you add or remove a `<th>`, change this.**
                ⚠ Two columns are conditional now — VP on a sheet, Material
                when the drawing has materials — so the span counts both.
              */}
              <td style={td} colSpan={6 + (onSheet ? 1 : 0) + (showMaterial ? 1 : 0)}>
                {nameEditor(editing)}
              </td>
            </tr>
          )}
        </tbody>
      </table>

      {/* ⚠ This strip replaces "Use the LAYER command to add or delete layers."
          A note naming the command a drafter should have typed is not a door —
          and having written one is what made the gap look attended to. */}
      <div
        style={{
          marginTop: "auto",
          display: "flex",
          alignItems: "center",
          gap: 6,
          padding: "4px 6px",
          borderTop: "1px solid var(--border)",
        }}
      >
        <button type="button" title={t("layer.tip.addLayer")} onClick={addLayer} style={toolBtn}>
          + {t("layersPanel.btn.new")}
        </button>
        <button
          type="button"
          title={
            !selected
              ? t("layer.tip.selectToDelete")
              : (deleteRefusal ?? t("layer.tip.deleteSelected", { name: selected.name }))
          }
          disabled={!selected || deleteRefusal !== null}
          onClick={() => selected && deleteLayer(selected)}
          style={toolBtn}
        >
          − {t("layersPanel.btn.delete")}
        </button>
        {/* The refusal READ OUT, not only in a tooltip a drafter must hunt for.
            A greyed button beside a reason is a rule being taught; a greyed
            button alone is the application declining to say why. */}
        <span
          style={{
            color: "var(--text-dim)",
            fontSize: 11,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {selected && deleteRefusal
            ? t("layer.tip.deleteRefusal", { name: selected.name, reason: deleteRefusal })
            : t("layer.tip.rightClick")}
        </span>
      </div>

      {onSheet && !window && (
        <div style={{ padding: "0 8px 6px", color: "var(--text-dim)" }}>
          {/* ⚠ MSPACE and VP are canonical — a typed command and a column
              header keyed above. Only the sentence around them translates. */}
          <code>MSPACE</code> {t("layersPanel.vp.chooseBefore")}{" "}
          <b>{t("layersPanel.col.vp")}</b> {t("layersPanel.vp.chooseAfter")}
        </div>
      )}

      {menu && (menu.layer || session) && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menu.layer ? menuItems(menu.layer) : session ? panelLevelItems(session, "layers") : []}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}

const toolBtn: React.CSSProperties = {
  font: "inherit",
  background: "none",
  color: "inherit",
  border: "1px solid var(--border)",
  borderRadius: 2,
  padding: "1px 6px",
  cursor: "pointer",
};

const th: React.CSSProperties = {
  padding: "4px 6px",
  borderBottom: "1px solid var(--border)",
  fontWeight: 500,
};
const td: React.CSSProperties = { padding: "2px 6px", verticalAlign: "middle" };

/**
 * The State cell, and the ONE property that matters here is `white-space`.
 *
 * ⚠⚠ **The four toggles were WRAPPING onto a second line** (reported 2026-08-31,
 * with a screenshot). Each button is an `inline-flex` about 20 px wide, so the
 * row needs ~80 px; in a docked panel the column is narrower than that and the
 * printer fell underneath the other three. `nowrap` makes the column claim its
 * natural width instead, and the panel scrolls sideways — which it already
 * does, and which is the right trade: a state row that reads left to right is
 * the whole point of putting four toggles in one cell.
 *
 * ⚠ I saw this stacking BEFORE it was reported and cleared it as the preview's
 * cramped pane, because the A/B control stacked identically. That was true and
 * not the same question: the control proved my change had not CAUSED it, and
 * said nothing about whether it was right. **"Not a regression" is not "not a
 * defect."**
 */
const stateTd: React.CSSProperties = { ...td, whiteSpace: "nowrap" };

/**
 * `<input type="color">` accepts only `#rrggbb`, so a named or short-form colour
 * has to be normalised or the swatch silently shows black.
 */
export function toHex(colour: string): string {
  if (/^#[0-9a-f]{6}$/i.test(colour)) return colour;
  // ⚠ `ByBackground` is not a CSS colour, so the probe below would fail it to
  // black — a swatch reading "this layer is black" for the one layer whose whole
  // point is that it is neither. Shown as what it resolves to HERE, on screen.
  if (colour === BY_BACKGROUND) {
    if (typeof document === "undefined") return "#e6e8ec";
    return toHex(
      getComputedStyle(document.documentElement).getPropertyValue("--text").trim() || "#e6e8ec",
    );
  }
  if (typeof document === "undefined") return "#000000";
  const probe = document.createElement("span");
  probe.style.color = colour;
  document.body.appendChild(probe);
  const rgb = getComputedStyle(probe).color;
  probe.remove();
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(rgb);
  if (!m) return "#000000";
  const hex = (n: string) => Number(n).toString(16).padStart(2, "0");
  return `#${hex(m[1])}${hex(m[2])}${hex(m[3])}`;
}
