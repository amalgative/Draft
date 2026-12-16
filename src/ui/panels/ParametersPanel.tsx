import { useEffect, useRef, useState } from "react";
import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import type { CommandSession } from "../../commands/session";
import type { ParamValue } from "../../engine/scene/block";
import type { DeclaredParameter } from "../../engine/scene/component";
import { historyFor } from "../../engine/commands/historyFor";
import { formatAngle, formatLength, parseAngle, parseLength, type UnitSettings } from "../../engine/units/units";
import {
  bindingProblem,
  currentValues,
  isDerivedParameter,
  resolvedValues,
  shownFormula,
} from "../../engine/system/systemParameters";
import {
  activeRefPlaneId,
  onActiveRefPlaneChange,
  resolveReferencePlanes,
  setActiveRefPlaneId,
} from "../../engine/system/referencePlanes";
import { WORLD_UCS } from "../../engine/scene/ucs";
import { ucsFromReferencePlane } from "../../engine/render3d/refPlaneVisuals";
import type { SystemParameter } from "../../engine/system/systemDefinition";
import {
  bindingMessage,
  declaredFor,
  flexTo,
  nameOf,
  scopeText,
} from "../../commands/system/flexCommands";
import { parseScaledUnitNumber } from "../../commands/block/componentCommands";
import { kindText, rangeText } from "../../commands/block/componentParamCommand";
import { useSettingsStore } from "../../state/settingsStore";
import { Select } from "../common/Select";
import { Toggle } from "../common/Toggle";
import { ContextMenu } from "../SurfaceMenu";
import { panelLevelItems } from "./panelLevelMenu";
import type { Constraint2D, DimensionalConstraint } from "../../engine/constraints/types";
import { applyConstraintEdit, ConstraintEditCommand } from "../../engine/commands/constraintCommands";

/**
 * **The Parameters panel — *System Definition Spec* §3.3's live flex.**
 *
 * > *"Draft gains a panel listing parameters, their kinds, scopes, defaults and
 * > current values, with a value field per row. Editing a value regenerates the
 * > geometry immediately."*
 *
 * ⚠⚠ **A door to `flexTo`, which is `FLEX`'s body.** §3.3: *"Nothing here is
 * reachable only by clicking."* A value typed here and one typed after `FLEX`
 * are checked by the same function, refused in the same words, and make the
 * same ONE undo step — so there is nothing this panel can do that a script
 * cannot, which is what §6's headless harness depends on.
 *
 * ⚠⚠ **A refused value puts the box BACK and SAYS why, under its row** — the
 * Properties palette's rule since the 0.6.4 drive test (D4): a box that quietly
 * clamped 5000 to 1200 was a number the drafter did not type.
 *
 * ⚠ **A derived parameter is a READING, not a box** (§3.2: *"Shown, exported,
 * not typeable"*): its value and the formula that sets it.
 *
 * ⚠ It follows the ACTIVE document, like every docked panel. On a drawing that
 * is not a system it says so and names `NEWSYSTEM`.
 */

/** A value as the row shows it — a length in the drawing's format, an angle in its angle format. */
function shown(d: DeclaredParameter, v: ParamValue, units: UnitSettings): string {
  if (typeof v !== "number") return String(v);
  if (d.kind === "length") return formatLength(v, units);
  if (d.kind === "angle") return formatAngle((v * Math.PI) / 180, units);
  if (d.kind === "area") return `${Number(v.toFixed(6))}²`;
  if (d.kind === "volume") return `${Number(v.toFixed(6))}³`;
  return String(v);
}

/**
 * Text typed into a row, read the way its kind is typed at the command line —
 * `3'6"` for a length, `45d30'` for an angle. Null when it does not read.
 */
function read(d: DeclaredParameter, text: string, current: ParamValue): ParamValue | null {
  if (typeof current === "string") return text;
  const s = text.trim();
  if (!s) return null;
  let v: number | null;
  if (d.kind === "length") v = parseLength(s);
  else if (d.kind === "angle") {
    const r = parseAngle(s);
    v = r === null ? null : (r * 180) / Math.PI;
  } else if (d.kind === "area" || d.kind === "volume") {
    v = parseScaledUnitNumber(s);
  } else v = Number(s);
  return v !== null && Number.isFinite(v) ? v : null;
}

/**
 * A parameter's value in force, as something to compare — what a refusal was said
 * AGAINST, so it can tell when that value has moved on.
 */
const valueKey = (drawing: Drawing, id: string): string =>
  JSON.stringify(drawing.system ? currentValues(drawing.system)[id] : undefined);

const constraintKey = (drawing: Drawing, id: string): string =>
  JSON.stringify(drawing.constraints().find((c) => c.id === id));

function isDimensionalConstraint(c: Constraint2D): c is DimensionalConstraint {
  return (
    c.kind === "distance" ||
    c.kind === "dx" ||
    c.kind === "dy" ||
    c.kind === "angle" ||
    c.kind === "radius"
  );
}

function shownDimValue(c: DimensionalConstraint, units: UnitSettings): string {
  return c.kind === "angle" ? formatAngle(c.value, units) : formatLength(c.value, units);
}

const CONSTRAINT_KIND_KEYS: Record<Constraint2D["kind"], StringKey> = {
  coincident: "parametersPanel.constraints.kind.coincident",
  fix: "parametersPanel.constraints.kind.fix",
  horizontal: "parametersPanel.constraints.kind.horizontal",
  vertical: "parametersPanel.constraints.kind.vertical",
  parallel: "parametersPanel.constraints.kind.parallel",
  perpendicular: "parametersPanel.constraints.kind.perpendicular",
  collinear: "parametersPanel.constraints.kind.collinear",
  equal: "parametersPanel.constraints.kind.equal",
  concentric: "parametersPanel.constraints.kind.concentric",
  midpoint: "parametersPanel.constraints.kind.midpoint",
  tangent: "parametersPanel.constraints.kind.tangent",
  symmetric: "parametersPanel.constraints.kind.symmetric",
  distance: "parametersPanel.constraints.kind.distance",
  dx: "parametersPanel.constraints.kind.dx",
  dy: "parametersPanel.constraints.kind.dy",
  angle: "parametersPanel.constraints.kind.angle",
  radius: "parametersPanel.constraints.kind.radius",
};

function constraintKindKey(kind: Constraint2D["kind"]): StringKey {
  return CONSTRAINT_KIND_KEYS[kind];
}

export function ParametersPanel({ drawing, session }: { drawing: Drawing; session?: CommandSession }) {
  useLanguage();
  const [, bump] = useState(0);
  /**
   * The last refusal, by parameter id, with the value in force when it was said —
   * shown under that row until the next edit here, OR until that value changes.
   *
   * ⛔ **It used to wait for the next edit HERE** (DRIVE ND1): "abc" refused under a
   * row, then UNDO, REDO or `FLEX Radius 15` gave the row a good value and the red
   * line stayed under it, refusing a value nobody had typed. A refusal is about the
   * value it refused against, so a change from ANY door retires it.
   */
  const [refused, setRefused] = useState<{ id: string; text: string; was: string } | null>(null);
  const [refusedConstraint, setRefusedConstraint] = useState<{ id: string; text: string; was: string } | null>(null);
  useEffect(
    () =>
      drawing.subscribe(() => {
        bump((n) => n + 1);
        setRefused((r) => (r && valueKey(drawing, r.id) === r.was ? r : null));
        setRefusedConstraint((r) => (r && constraintKey(drawing, r.id) === r.was ? r : null));
      }),
    [drawing],
  );
  const units = useSettingsStore((s) => s.units);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);

  const system = drawing.system;
  const onMenu = (e: React.MouseEvent) => {
    if (!session) return;
    e.preventDefault();
    setMenu({ x: e.clientX, y: e.clientY });
  };

  const constraints = drawing.constraints();
  const hasEmptyBody = !system || !system.parameters.length;
  const compactNoticeStyle: React.CSSProperties | undefined =
    hasEmptyBody && constraints.length > 0
      ? { minHeight: "auto", padding: "8px 10px", borderTop: "1px solid var(--border)" }
      : undefined;

  let body: React.ReactNode;
  if (!system) {
    body = (
      <div className="palette-empty" style={compactNoticeStyle}>
        {t("parametersPanel.notASystem", { command: "NEWSYSTEM" })}
      </div>
    );
  } else if (!system.parameters.length) {
    body = (
      <div className="palette-empty" style={compactNoticeStyle}>
        {t("parametersPanel.empty", { command: "PARAM" })}
      </div>
    );
  } else {
    const now = resolvedValues(system);
    const current = currentValues(system);
    const graph = drawing.nodeGraph();
    /** Flex one parameter; false when refused, so the box goes back. */
    const commit = (p: SystemParameter, v: ParamValue): boolean => {
      const out = flexTo(drawing, historyFor(drawing), p.id, v);
      setRefused(
        out.ok ? null : { id: p.id, text: t(out.reason.key, out.reason.params), was: valueKey(drawing, p.id) },
      );
      return out.ok;
    };
    body = (
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr style={{ color: "var(--text-dim)", textAlign: "left" }}>
            <th style={th}>{t("parametersPanel.col.name")}</th>
            <th style={{ ...th, width: "45%" }}>{t("parametersPanel.col.value")}</th>
          </tr>
        </thead>
        <tbody>
          {system.parameters.map((p) => {
            const d = declaredFor(system, p.id);
            if (!d) return null;
            const derived = isDerivedParameter(system, p.id);
            const value = now[p.id] ?? p.default;
            const range = rangeText(d.range, (v) => shown(d, v, units));
            const broken = bindingProblem(graph, p);
            const note = refused?.id === p.id ? refused.text : broken ? bindingMessage(p, broken) : null;
            return [
              <tr key={p.id} data-parameter={p.id}>
                <td style={nameTd} title={p.id}>
                  {nameOf(p)}
                </td>
                <td style={td}>
                  {derived ? (
                    <span
                      data-derived
                      title={t("parametersPanel.derived", { formula: shownFormula(system, p.id)! })}
                    >
                      {shown(d, value, units)} = {shownFormula(system, p.id)}
                    </span>
                  ) : d.kind === "choice" && d.choices?.length ? (
                    <Select
                      ariaLabel={nameOf(p)}
                      value={String(current[p.id] ?? p.default)}
                      options={d.choices.map((opt) => ({ value: opt, label: opt }))}
                      onChange={(val) => commit(p, val)}
                    />
                  ) : d.kind === "material" && drawing.materials().length > 0 ? (
                    <Select
                      ariaLabel={nameOf(p)}
                      value={String(current[p.id] ?? p.default)}
                      options={[
                        ...(!drawing.materials().some((m) => m.id === String(current[p.id] ?? p.default))
                          ? [
                              {
                                value: String(current[p.id] ?? p.default),
                                label: String(current[p.id] ?? p.default),
                              },
                            ]
                          : []),
                        ...drawing.materials().map((m) => ({ value: m.id, label: m.name })),
                      ]}
                      onChange={(val) => commit(p, val)}
                    />
                  ) : d.kind === "yes/no" ? (
                    <Toggle
                      label=""
                      ariaLabel={nameOf(p)}
                      checked={current[p.id] === true}
                      onChange={(on) => {
                        commit(p, on);
                      }}
                    />
                  ) : (
                    <ValueBox
                      key={`${p.id}:${String(current[p.id])}`}
                      text={shown(d, current[p.id] ?? p.default, units)}
                      label={nameOf(p)}
                      onCommit={(text) => {
                        const v = read(d, text, p.default);
                        if (v === null) {
                          setRefused({
                            id: p.id,
                            text: t("parametersPanel.unreadable", { name: nameOf(p), text }),
                            was: valueKey(drawing, p.id),
                          });
                          return false;
                        }
                        return commit(p, v);
                      }}
                    />
                  )}
                </td>
              </tr>,
              <tr key={`${p.id}:detail`}>
                <td colSpan={2} style={detail}>
                  {range
                    ? t("parametersPanel.detailRanged", {
                        kind: kindText(d.kind),
                        scope: scopeText(p.scope),
                        fallback: shown(d, p.default, units),
                        range,
                      })
                    : t("parametersPanel.detail", {
                        kind: kindText(d.kind),
                        scope: scopeText(p.scope),
                        fallback: shown(d, p.default, units),
                      })}
                  {note && (
                    <div role="alert" style={{ color: "var(--danger, #d05)", whiteSpace: "normal" }}>
                      {note}
                    </div>
                  )}
                </td>
              </tr>,
            ];
          })}
        </tbody>
      </table>
    );
  }

  let constraintsSection: React.ReactNode = null;
  if (constraints.length > 0) {
    const solved = drawing.solveConstraintsNow();
    const diag = solved.diagnostics;
    const statusText =
      diag.conflictingIds.length > 0
        ? t("parametersPanel.constraints.conflicting")
        : diag.redundantIds.length > 0
          ? t("parametersPanel.constraints.redundant")
          : diag.dof === 0
            ? t("parametersPanel.constraints.fullyConstrained")
            : t("parametersPanel.constraints.dof", { n: diag.dof });
    const statusColor =
      diag.conflictingIds.length > 0
        ? "var(--danger, #d05)"
        : diag.redundantIds.length > 0
          ? "var(--lane-2, #d6a13a)"
          : "var(--text-dim)";

    constraintsSection = (
      <div
        className="param-constraints"
        style={hasEmptyBody ? undefined : { marginTop: 8, borderTop: "1px solid var(--border)" }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "6px 6px 4px",
            borderBottom: "1px solid var(--border)",
            fontWeight: 500,
          }}
        >
          <span>{t("parametersPanel.constraints.heading")}</span>
          <span data-constraint-status style={{ fontSize: 11, color: statusColor }}>
            {statusText}
          </span>
        </div>
        {constraints.map((c) => {
          const dim = isDimensionalConstraint(c);
          const param =
            dim && c.parameterId
              ? system?.parameters.find((x) => x.id === c.parameterId || x.name === c.parameterId)
              : undefined;
          const note = refusedConstraint?.id === c.id ? refusedConstraint.text : null;
          return (
            <div
              key={c.id}
              data-constraint={c.id}
              style={{ padding: "4px 6px", borderBottom: "1px solid var(--border)" }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ flex: "1 1 auto", minWidth: 0, overflowWrap: "anywhere", fontWeight: 500 }}>
                  {c.id}
                </span>
                <span style={{ color: "var(--text-dim)", fontSize: 11, whiteSpace: "nowrap" }}>
                  {t(constraintKindKey(c.kind))}
                </span>
                {dim && (
                  <div style={{ width: "38%", minWidth: 64 }}>
                    {c.parameterId ? (
                      <span
                        data-constraint-param
                        title={t("parametersPanel.constraints.paramLinked", {
                          param: param ? nameOf(param) : c.parameterId,
                        })}
                        style={{ color: "var(--text-dim)", fontSize: 11 }}
                      >
                        {param ? nameOf(param) : c.parameterId} ({shownDimValue(c, units)})
                      </span>
                    ) : (
                      <ValueBox
                        key={`${c.id}:${String(c.value)}`}
                        text={shownDimValue(c, units)}
                        label={c.id}
                        onCommit={(text) => {
                          const parsed = c.kind === "angle" ? parseAngle(text) : parseLength(text);
                          if (parsed === null || !Number.isFinite(parsed)) {
                            setRefusedConstraint({
                              id: c.id,
                              text: t("parametersPanel.constraints.unreadable", { id: c.id, text }),
                              was: constraintKey(drawing, c.id),
                            });
                            return false;
                          }
                          if ((c.kind === "distance" || c.kind === "radius") && parsed <= 0) {
                            setRefusedConstraint({
                              id: c.id,
                              text: t("parametersPanel.constraints.positive", { id: c.id }),
                              was: constraintKey(drawing, c.id),
                            });
                            return false;
                          }
                          const nextList = constraints.map((item) =>
                            item.id === c.id ? ({ ...item, value: parsed } as Constraint2D) : item,
                          );
                          const res = applyConstraintEdit(drawing, nextList, "DIMCONSTRAINT");
                          if (!res.ok) {
                            setRefusedConstraint({
                              id: c.id,
                              text: t(res.refusal.key, res.refusal.params),
                              was: constraintKey(drawing, c.id),
                            });
                            return false;
                          }
                          historyFor(drawing).execute(res.command);
                          setRefusedConstraint(null);
                          return true;
                        }}
                      />
                    )}
                  </div>
                )}
                <button
                  type="button"
                  aria-label={t("parametersPanel.constraints.delete")}
                  title={t("parametersPanel.constraints.delete")}
                  onClick={() => {
                    const nextList = constraints.filter((item) => item.id !== c.id);
                    const res = applyConstraintEdit(drawing, nextList, "DELCONSTRAINT");
                    const cmd = res.ok
                      ? res.command
                      : new ConstraintEditCommand(drawing, constraints, nextList, [], [], "DELCONSTRAINT");
                    historyFor(drawing).execute(cmd);
                    setRefusedConstraint(null);
                  }}
                  style={deleteBtn}
                >
                  ×
                </button>
              </div>
              {note && (
                <div role="alert" style={{ color: "var(--danger, #d05)", whiteSpace: "normal", fontSize: 11 }}>
                  {note}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  }

  const refPlanes = system ? resolveReferencePlanes(system) : [];
  const [, bumpActivePlane] = useState(0);
  useEffect(() => onActiveRefPlaneChange(() => bumpActivePlane((n) => n + 1)), []);
  const activePlane = activeRefPlaneId(drawing.id);
  let refPlanesSection: React.ReactNode = null;
  if (system && refPlanes.length > 0) {
    refPlanesSection = (
      <div className="param-refplanes" style={{ marginTop: 8, borderTop: "1px solid var(--border)" }}>
        <div
          style={{
            padding: "6px 8px 4px",
            fontWeight: 500,
            color: "var(--text-dim)",
            borderBottom: "1px solid var(--border)",
          }}
        >
          {t("parametersPanel.refPlanes.header", { n: refPlanes.length })}
        </div>
        {refPlanes.map((plane) => {
          const boundParam = plane.parameterId
            ? system.parameters.find((p) => p.id === plane.parameterId)
            : undefined;
          const isActive = activePlane === plane.id;
          return (
            <div
              key={plane.id}
              data-refplane={plane.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 6,
                padding: "4px 8px",
                borderBottom: "1px solid var(--border)",
              }}
            >
              <span style={{ fontWeight: 500 }} title={[plane.normal.x, plane.normal.y, plane.normal.z].join(", ")}>
                {plane.name}
              </span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <span style={{ color: "var(--text-dim)", fontSize: 11 }}>
                  {formatLength(plane.offset, units)}
                  {boundParam ? " " : ""}
                  {boundParam ? t("parametersPanel.refPlanes.bound", { param: nameOf(boundParam) }) : ""}
                </span>
                <button
                  type="button"
                  data-refplane-activate={plane.id}
                  aria-pressed={isActive}
                  onClick={() => {
                    if (isActive) {
                      setActiveRefPlaneId(drawing.id, null);
                      drawing.setUcs(WORLD_UCS);
                    } else {
                      setActiveRefPlaneId(drawing.id, plane.id);
                      drawing.setUcs(ucsFromReferencePlane(plane));
                    }
                  }}
                  style={{
                    ...deleteBtn,
                    fontSize: 10,
                    padding: "1px 5px",
                    ...(isActive
                      ? {
                          color: "var(--accent)",
                          borderColor: "var(--accent)",
                          fontWeight: 600,
                        }
                      : {}),
                  }}
                >
                  {isActive ? t("parametersPanel.refPlanes.active") : t("parametersPanel.refPlanes.activate")}
                </button>
              </span>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div
      className="parameters-panel"
      onContextMenu={onMenu}
      style={{ height: "100%", overflow: "auto", font: "12px/1.5 system-ui, sans-serif" }}
    >
      {hasEmptyBody && constraints.length > 0 ? (
        <>
          {constraintsSection}
          {body}
        </>
      ) : (
        <>
          {body}
          {constraintsSection}
        </>
      )}
      {refPlanesSection}
      {system && (
        <div style={{ ...detail, padding: "6px 8px", whiteSpace: "normal" }}>
          {t("parametersPanel.footer", { flex: "FLEX", test: "FLEXTEST" })}
        </div>
      )}
      {menu && session && (
        <ContextMenu x={menu.x} y={menu.y} items={panelLevelItems(session, "parameters")} onClose={() => setMenu(null)} />
      )}
    </div>
  );
}

/**
 * One value box: commits on Enter or on leaving it, and goes BACK to what it
 * showed when the commit is refused or Escape is pressed.
 *
 * ⚠⚠ **The text is read from a REF at commit**, `MaterialsPanel`'s measured
 * fix: a `focusout` then a `blur()` fire two commit handlers bound in one
 * render, and state alone let both see the typed text — one edit, two flexes.
 * The ref is emptied by the first, so the second has nothing to commit.
 *
 * ⚠⚠ **Measured EQUIVALENT here, and kept anyway.** A mutant that stops
 * emptying the ref survives the panel's tests, and reading why: a second
 * commit of the same value reaches `flexTo`, which makes NO step when the
 * value is already current, and a successful flex re-keys this box so the
 * old one is gone before its `blur`. Two layers absorb it. The ref stays
 * because the day `flexTo` records a no-op (or the key stops carrying the
 * value) is the day this becomes Materials' double step again.
 *
 * ⚠ Keyed by the parameter AND its current value, so an undo, a `FLEX` at the
 * command line or a refused edit re-mounts it showing the value in force.
 */
function ValueBox({
  text,
  label,
  onCommit,
}: {
  text: string;
  label: string;
  /** False when the value was refused — the box then shows `text` again. */
  onCommit: (typed: string) => boolean;
}) {
  const [value, setValue] = useState(text);
  const pending = useRef<string | null>(null);
  const commit = () => {
    const typed = pending.current;
    pending.current = null;
    if (typed === null || typed === text) return;
    if (!onCommit(typed)) setValue(text);
  };
  return (
    <input
      aria-label={label}
      value={value}
      onChange={(e) => {
        setValue(e.target.value);
        pending.current = e.target.value;
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") {
          pending.current = null;
          setValue(text);
        }
      }}
      onBlur={commit}
      // ⚠ The whole value, for when the box is too narrow to show it (below).
      title={value}
      style={{
        font: "inherit",
        width: "100%",
        boxSizing: "border-box",
        /**
         * ⛔ A value too long for its box ends in "…" rather than at a digit
         * (DRIVE ND1). An input clips its text silently, so `98765432.125` read
         * `98765432.12` — a believable number with digits hidden. WebKit draws
         * the ellipsis while the box is not focused; focused, the caret scrolls
         * the text as usual. The name column wrapping keeps this rare; it is the
         * floor for a value longer than any column a side panel can afford.
         */
        textOverflow: "ellipsis",
        color: "var(--text)",
        background: "transparent",
        border: "1px solid var(--border)",
        padding: "0 3px",
      }}
    />
  );
}

const th: React.CSSProperties = {
  padding: "4px 6px",
  borderBottom: "1px solid var(--border)",
  fontWeight: 500,
};
const td: React.CSSProperties = { padding: "4px 6px 0", verticalAlign: "middle" };
/**
 * ⛔ The NAME column gives way by wrapping (DRIVE ND1): a parameter name may be one
 * unbroken word, and at the 280 px floor `OverallFlangeWidthIncludingLips` held the
 * column at its whole width — the value boxes shrank to ~68 px and `98765432.125`
 * showed as `98765432.12`, a believable number with digits hidden. `anywhere`, unlike
 * `break-word`, lowers the cell's min-content, which is what a table column is sized
 * from (`MaterialsPanel`'s `nameTd`, measured in WebKitGTK).
 */
const nameTd: React.CSSProperties = { ...td, fontWeight: 500, overflowWrap: "anywhere" };
const deleteBtn: React.CSSProperties = {
  background: "transparent",
  border: "1px solid var(--border)",
  color: "var(--text-dim)",
  cursor: "pointer",
  font: "inherit",
  lineHeight: 1,
  padding: "1px 5px",
  borderRadius: 2,
};
const detail: React.CSSProperties = {
  padding: "0 6px 4px",
  color: "var(--text-dim)",
  fontSize: 11,
  borderBottom: "1px solid var(--border)",
};
