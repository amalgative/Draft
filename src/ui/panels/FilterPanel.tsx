import { t, tPlural } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import { useEffect, useState } from "react";
import type { Drawing } from "../../engine/scene/drawing";
import { layerVisible } from "../../engine/scene/layer";
import type { CommandSession } from "../../commands/session";
import { registry } from "../../commands/registry";
import { Toggle } from "../common/Toggle";
import { PanelMenu, usePanelMenu } from "./panelMenu";
import { panelLevelItems } from "./panelLevelMenu";
import {
  EMPTY_FILTER,
  filterIsEmpty,
  passesFilter,
  presentValues,
  type SelectionFilter,
} from "../../engine/scene/selectionFilter";

/**
 * The Selection filter panel (spec.md §3.3, §11.4).
 *
 * §11.4's inventory promised "§3.3's exclusions, made visible and adjustable"
 * before §3.3 had anything adjustable in it. §3.3 now specifies the criteria and
 * `FILTER` sets them; this is the half that makes the state VISIBLE, which §3.3
 * asks for in as many words: *a restriction a drafter cannot see is a bug report
 * waiting to be filed.*
 *
 * **It reads and writes `drawing.selectionFilter` — the same state the command
 * sets.** There is no panel-side model, so the two cannot drift about what a
 * filter is, and `passesFilter` decides the counts here exactly as it decides
 * what a click admits.
 *
 * **The three EXCLUSIONS are shown too, and are not switches.** §3.3's rules —
 * locked layers, invisible layers, consumed solid sources — are absolute, and a
 * panel that rendered them as toggles beside the criteria would say they were
 * negotiable. They are stated, with the count each is currently withholding,
 * which is the "made visible" half of §11.4's promise for the part that was
 * never adjustable.
 */
export function FilterPanel({
  drawing,
  session,
}: {
  drawing: Drawing;
  session: CommandSession;
}) {
  /**
   * ⚠ Subscribes this panel to the language — dockview mounts it outside App's
   * React tree, so it would keep its last render after a switch.
   */
  useLanguage();
  // §3.3's rules, and the two commands that set the criteria this panel shows.
  const menu = usePanelMenu();
  const [, bump] = useState(0);
  useEffect(() => drawing.subscribe(() => bump((n) => n + 1)), [drawing]);

  const filter = drawing.selectionFilter;
  // What a selection could reach — §3.3's rules already applied. The criteria
  // narrow THIS, which is why the counts below are out of it rather than out of
  // everything in the drawing.
  const reachable = [...drawing.all()].filter((e) => drawing.selectable(e) && drawing.visible(e));
  const present = presentValues(reachable);
  const admitted = reachable.filter((e) => passesFilter(e, filter)).length;

  const set = (next: SelectionFilter) => drawing.setSelectionFilter(next);
  const toggleValue = (key: keyof SelectionFilter, value: string) => {
    const have = filter[key].includes(value);
    set({
      ...filter,
      [key]: have ? filter[key].filter((v) => v !== value) : [...filter[key], value],
    });
  };

  if (!reachable.length) {
    return (
      <div className="palette-empty">
        {/*
          ⚠ Split around the `<code>` the same way `newFile.hint.template*` is:
          `FILTER` is a TYPED command name and stays canonical in every
          language, so it cannot sit inside either half.
        */}
        {t("filter.empty.before")} <code>FILTER</code> {t("filter.empty.after")}
      </div>
    );
  }

  const section = (label: string, key: keyof SelectionFilter, values: readonly string[]) => (
    <div key={key}>
      <div className="menu-header">{label}</div>
      {values.map((v) => (
        <Toggle
          key={v}
          label={v}
          /*
            ⚠⚠ The SEPARATOR belongs to the language, not to this line. A
            hardcoded ": " is the fault that nearly broke 516 French prompts:
            French sets a space before a colon and English does not.
          */
          ariaLabel={t("filterPanel.section.item", { section: label, value: v })}
          checked={filter[key].includes(v)}
          // The COUNT beside each value is the thing a list of names cannot say:
          // which of these is worth narrowing to, and which would leave nothing.
          note={String(reachable.filter((e) => passesFilter(e, { ...EMPTY_FILTER, [key]: [v] })).length)}
          onChange={() => toggleValue(key, v)}
        />
      ))}
    </div>
  );

  return (
    <div className="views-panel" onContextMenu={menu.open}>
      <PanelMenu anchor={menu.anchor} onClose={menu.close} items={panelLevelItems(session, "filter")} />
      <div className="palette-empty" style={{ paddingBottom: 4 }}>
        {filterIsEmpty(filter) ? (
          /*
            ⚠⚠ `tPlural`, not `t`: at ONE object this read "all 1 selectable
            objects" in English too. A count in a sentence is a plural, and
            English's own second form was already wrong here.
          */
          <>{tPlural("filterPanel.noCriteria", reachable.length)}</>
        ) : (
          <>
            <strong>
              {t("filterPanel.admittedOf", { admitted, total: reachable.length })}
            </strong>{" "}
            {/*
              ⚠ TRIM and FILLET are SUBSTITUTED rather than written into the
              sentence: a typed command name stays canonical in every language,
              and passing it lets a translation put it where its grammar wants.
            */}
            {t("filterPanel.narrowed", { trim: "TRIM", fillet: "FILLET" })}
          </>
        )}
      </div>

      {!filterIsEmpty(filter) && (
        <button
          type="button"
          className="views-restore"
          title={t("filter.tip.clearAll")}
          onClick={() => {
            set(EMPTY_FILTER);
            session.echo(t("filter.echo.off"));
          }}
        >
          <span className="views-name">{t("filterPanel.clear")}</span>
        </button>
      )}

      {section(t("filterPanel.section.type"), "types", present.types)}
      {section(t("filterPanel.section.layer"), "layers", present.layers)}
      {section(t("filterPanel.section.color"), "colors", present.colors)}

      <div className="menu-header">{t("filterPanel.alwaysExcluded")}</div>
      <div className="palette-empty">
        {describeExclusions(drawing)}{" "}
        <button
          type="button"
          className="views-delete"
          title={t("filter.btn.open")}
          aria-label={t("filter.tip.open")}
          onClick={() => {
            const def = registry.get("modify.filter");
            if (def) void session.run(def);
          }}
        >
          ⋯
        </button>
      </div>
    </div>
  );
}

/**
 * §3.3's three RULES, and how much each is currently withholding.
 *
 * Stated rather than offered. A drafter whose click does nothing wants to know
 * which of the four reasons it was, and three of them are not this panel's to
 * change — the fix for a locked layer is LAYER, not a switch here.
 */
export function describeExclusions(drawing: Drawing): string {
  let locked = 0;
  let hidden = 0;
  let consumed = 0;
  for (const e of drawing.all()) {
    // ⚠ CONSUMED is tested FIRST, and the order is load-bearing: a consumed
    // source is also unselectable, so asking `selectable` first would report
    // every solid's profile as "on a locked layer" — a sentence that sends a
    // drafter to LAYER to fix something LAYER cannot fix.
    if (e.consumedBy) {
      consumed++;
      continue;
    }
    // ⚠ And the LAYER is asked directly rather than through `selectable`.
    // `layerSelectable` is `layerVisible(l) && !l.locked`, so an entity on a
    // layer that is off is ALSO unselectable — routing both through one
    // predicate reported every hidden object as locked, which is the wrong fix
    // in the wrong dialog. §3.3 names the two reasons separately because they
    // ARE separate.
    const l = drawing.layer(e.layerId);
    if (!l) continue;
    if (l.locked) locked++;
    else if (!layerVisible(l)) hidden++;
  }
  const parts: string[] = [];
  // ⚠ Plain `t` with a {count}, not `tPlural`: no word in these three inflects
  // in English OR French — "1 sur des calques verrouillés" is as correct as
  // "4 sur des calques verrouillés". `tPlural` where nothing changes would ask a
  // translator for two identical strings and invite them to differ.
  if (locked) parts.push(t("filter.excluded.locked", { count: locked }));
  if (hidden) parts.push(t("filter.excluded.hidden", { count: hidden }));
  if (consumed) parts.push(t("filter.excluded.consumed", { count: consumed }));
  // ⚠ TWO KEYS for the two cases, not one with an optional tail — rule 3.
  return parts.length
    ? t("filter.excluded.some", { parts: parts.join(", ") })
    : t("filter.excluded.none");
}
