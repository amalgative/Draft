/**
 * Lightweight dialog-first pickers for `bim.sheet`/`bim.place`, `bim.tagAll`,
 * and `bim.specAssign`/`bim.keynote` so ribbon/menu clicks open interactive UI
 * instead of dumping straight to CLI string prompts.
 */

import { useEffect, useRef, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import { useModalFocus } from "../../ui/common/modalFocus";
import { ModalPortal } from "../../ui/common/ModalPortal";
import { Select } from "../../ui/common/Select";
import { bus } from "../../ipc/bus";
import { alreadyPlaced, makeSheet, TITLEBLOCK_FIELDS, type SheetSize } from "../views/sheet";
import { autoArrangeSheetViewports, nextViewportPlacement } from "../views/sheetComposer";
import { tagAllInView } from "../views/dimTools";
import { assignSpecToType, SPEC_ITEM_PARAMETER } from "../element/specLink";
import { elementOfEmitted } from "../element/solve";
import { syncEmitted } from "../element/sync";
import { getBimState, notifyBimState } from "../state/bimDocumentStore";
import type { Category } from "../element/category";

const TAG_CATEGORIES: readonly Category[] = ["wall", "door", "window", "room", "column", "beam"];
const SHEET_SIZE_OPTIONS: readonly SheetSize[] = ["A0", "A1", "A2", "A3", "A4"];

export function BimSheetCreateModal({
  open,
  drawing,
  initialMode = "new",
  onClose,
}: {
  open: boolean;
  drawing: Drawing;
  initialMode?: "new" | "place";
  onClose: () => void;
}) {
  useLanguage();
  const modalRef = useRef<HTMLDivElement>(null);
  useModalFocus(modalRef, { open });
  const [mode, setMode] = useState<"new" | "place">(initialMode);
  const [number, setNumber] = useState("A101");
  const [name, setName] = useState("");
  const [paperSize, setPaperSize] = useState<SheetSize>("A1");
  const [placeViewId, setPlaceViewId] = useState("");
  const [targetSheetId, setTargetSheetId] = useState("");
  const [openStudio, setOpenStudio] = useState(true);

  useEffect(() => {
    if (!open) return;
    const st = getBimState(drawing);
    const sheets = st?.model.sheets() ?? [];
    const existingNums = new Set(sheets.map((s) => s.number.toLowerCase()));
    let n = sheets.length + 1;
    while (existingNums.has("a10" + n)) n += 1;
    setNumber("A10" + n);
    setName([t("bim.sheets.defaultTitle"), String(n)].join(" "));
    setPaperSize(st?.model.titleblocks()[0]?.size ?? "A1");
    const nextMode = initialMode === "place" && sheets.length > 0 ? "place" : "new";
    setMode(nextMode);
    setTargetSheetId(sheets[0]?.id ?? "");
    const allViews = st?.model.views() ?? [];
    const unplaced = st ? allViews.filter((v) => !alreadyPlaced(st.model.sheets(), v.id)) : allViews;
    const activeV = st?.model.activeView();
    if (nextMode === "place") {
      const pick =
        (activeV && unplaced.some((v) => v.id === activeV.id) ? activeV.id : unplaced[0]?.id) ?? "";
      setPlaceViewId(pick);
    } else {
      setPlaceViewId(activeV?.id ?? allViews[0]?.id ?? "");
    }
  }, [open, drawing, initialMode]);

  if (!open) return null;
  const state = getBimState(drawing);
  if (!state) return null;
  const views = state.model.views();
  const sheets = state.model.sheets();
  const trimmedNum = number.trim();
  const isDuplicate =
    trimmedNum.length > 0 &&
    sheets.some((s) => s.number.toLowerCase() === trimmedNum.toLowerCase());
  const effectiveMode: "new" | "place" = mode === "place" && sheets.length > 0 ? "place" : "new";
  const resolvedTargetSheet = sheets.find((s) => s.id === targetSheetId) ?? sheets[0];
  const unplacedViews = views.filter((v) => !alreadyPlaced(sheets, v.id));

  const handleConfirm = () => {
    const model = state.model;
    if (effectiveMode === "place") {
      if (!resolvedTargetSheet || !placeViewId) return;
      if (alreadyPlaced(sheets, placeViewId)) return;
      const slot = nextViewportPlacement(model, resolvedTargetSheet);
      resolvedTargetSheet.viewports.push({
        id: model.mint(),
        viewId: placeViewId,
        at: slot.at,
        widthMm: slot.widthMm,
        heightMm: slot.heightMm,
        showTitle: true,
      });
      autoArrangeSheetViewports(model, resolvedTargetSheet);
      syncEmitted(drawing, model, "Place View");
      notifyBimState(drawing);
      if (openStudio && bus.hasListeners("pane:mode")) {
        bus.emit("pane:mode", { documentId: drawing.id, mode: "sheets" });
      }
      onClose();
      return;
    }
    if (!trimmedNum || isDuplicate) return;
    let tb = model.titleblocks().find((item) => item.size === paperSize);
    if (!tb) {
      tb = {
        id: model.mint(),
        name: paperSize,
        size: paperSize,
        fields: [...TITLEBLOCK_FIELDS],
      };
      model.addTitleblock(tb);
    }
    const sheet = makeSheet(model.mint(), trimmedNum, name.trim() || trimmedNum);
    sheet.titleblockId = tb.id;
    if (placeViewId) {
      sheet.viewports.push({
        id: model.mint(),
        viewId: placeViewId,
        at: { x: 420, y: 297 },
        showTitle: true,
      });
    }
    model.addSheet(sheet);
    syncEmitted(drawing, model, "BIM Sheet");
    notifyBimState(drawing);
    if (openStudio && bus.hasListeners("pane:mode")) {
      bus.emit("pane:mode", { documentId: drawing.id, mode: "sheets" });
    }
    onClose();
  };

  const confirmDisabled =
    effectiveMode === "place"
      ? !resolvedTargetSheet || !placeViewId || Boolean(alreadyPlaced(sheets, placeViewId))
      : !trimmedNum || isDuplicate;

  return (
    <ModalPortal onEscape={onClose}>
      <div ref={modalRef} data-testid="bim-sheet-create-modal" role="dialog" aria-modal="true" onClick={onClose} style={backdropStyle}>
        <div onClick={(e) => e.stopPropagation()} style={cardStyle}>
          <div style={headerStyle}>
            <strong style={{ fontSize: 13 }}>
              {effectiveMode === "place" ? t("cmd.bim.place.title") : t("bim.quickDialogs.newSheetTitle")}
            </strong>
            <button type="button" onClick={onClose} style={ghostBtn}>×</button>
          </div>
          <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 8, fontSize: 12 }}>
            {sheets.length > 0 && (
              <div style={{ display: "flex", gap: 4 }}>
                <button
                  type="button"
                  data-testid="bim-sheet-tab-new"
                  aria-pressed={effectiveMode === "new"}
                  onClick={() => setMode("new")}
                  style={effectiveMode === "new" ? primaryBtn : ghostBtn}
                >
                  {t("bim.sheets.newSheet")}
                </button>
                <button
                  type="button"
                  data-testid="bim-sheet-tab-place"
                  aria-pressed={effectiveMode === "place"}
                  onClick={() => {
                    setMode("place");
                    if (!targetSheetId && sheets[0]) setTargetSheetId(sheets[0].id);
                    if (!unplacedViews.some((v) => v.id === placeViewId)) {
                      setPlaceViewId(unplacedViews[0]?.id ?? "");
                    }
                  }}
                  style={effectiveMode === "place" ? primaryBtn : ghostBtn}
                >
                  {t("cmd.bim.place.title")}
                </button>
              </div>
            )}
            {effectiveMode === "place" ? (
              <>
                <div style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11, color: "var(--text-dim)" }}>
                  <span>{t("bim.sheets.heading")}</span>
                  <span data-testid="bim-sheet-place-target">
                    <Select
                      ariaLabel={t("bim.sheets.heading")}
                      value={resolvedTargetSheet?.id ?? ""}
                      options={sheets.map((s) => ({ value: s.id, label: s.number + " — " + s.name }))}
                      onChange={(v) => setTargetSheetId(v)}
                    />
                  </span>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11, color: "var(--text-dim)" }}>
                  <span>{t("bim.sheetComposer.unplacedViews", { count: String(unplacedViews.length) })}</span>
                  <span data-testid="bim-sheet-place-view">
                    <Select
                      ariaLabel={t("cmd.bim.place.title")}
                      value={placeViewId}
                      options={views.map((v) => {
                        const used = alreadyPlaced(sheets, v.id);
                        return {
                          value: v.id,
                          label: used
                            ? v.name + " (" + used.number + ")"
                            : v.name + " (1:" + v.scale + ")",
                          disabled: Boolean(used),
                        };
                      })}
                      onChange={(v) => setPlaceViewId(v)}
                    />
                  </span>
                </div>
              </>
            ) : (
              <>
                <input type="text" data-testid="bim-sheet-create-num" value={number} onChange={(e) => setNumber(e.target.value)} placeholder={t("bim.prompt.sheetNumber")} style={{ ...inputStyle, borderColor: isDuplicate ? "var(--danger, #e06c75)" : "var(--border)" }} />
                <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder={t("bim.sheetComposer.sheetName")} style={inputStyle} />
                <div style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11, color: "var(--text-dim)" }}>
                  <span>{t("bim.sheetComposer.paperSize")}</span>
                  <span data-testid="bim-sheet-create-size">
                    <Select
                      ariaLabel={t("bim.sheetComposer.paperSize")}
                      value={paperSize}
                      options={SHEET_SIZE_OPTIONS.map((sz) => ({ value: sz, label: sz }))}
                      onChange={(v) => setPaperSize(v as SheetSize)}
                    />
                  </span>
                </div>
                {views.length > 0 && (
                  <Select
                    ariaLabel={t("bim.quickDialogs.newSheetTitle")}
                    value={placeViewId}
                    options={[
                      { value: "", label: t("bim.quickDialogs.noView") },
                      ...views.map((v) => ({ value: v.id, label: v.name + " (1:" + v.scale + ")" })),
                    ]}
                    onChange={(v) => setPlaceViewId(v)}
                  />
                )}
              </>
            )}
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11, color: "var(--text-dim)", cursor: "pointer" }}>
              <input
                type="checkbox"
                data-testid="bim-sheet-create-open-studio"
                checked={openStudio}
                onChange={(e) => setOpenStudio(e.target.checked)}
              />
              {t("bim.exportModal.openSheetStudio")}
            </label>
          </div>
          <div style={footerStyle}>
            <button type="button" onClick={onClose} style={ghostBtn}>{t("bim.assembly.close")}</button>
            <button type="button" data-testid="bim-sheet-create-confirm" disabled={confirmDisabled} onClick={handleConfirm} style={primaryBtn}>
              {effectiveMode === "place" ? t("bim.sheetComposer.placeBtn") : t("bim.createViewModal.createBtn")}
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}

export function BimTagAllModal({
  open,
  drawing,
  onClose,
}: {
  open: boolean;
  drawing: Drawing;
  onClose: () => void;
}) {
  useLanguage();
  const modalRef = useRef<HTMLDivElement>(null);
  useModalFocus(modalRef, { open });
  const [cats, setCats] = useState<Set<Category>>(() => new Set(["door", "window", "room"]));

  if (!open) return null;
  const state = getBimState(drawing);
  if (!state) return null;
  const activeView = state.model.activeView();

  const toggle = (c: Category) => {
    setCats((prev) => {
      const next = new Set(prev);
      if (next.has(c)) next.delete(c);
      else next.add(c);
      return next;
    });
  };

  const handleApply = () => {
    if (!activeView) {
      onClose();
      return;
    }
    tagAllInView(state.model, activeView, [...cats]);
    syncEmitted(drawing, state.model, "Tag All");
    notifyBimState(drawing);
    onClose();
  };

  return (
    <ModalPortal onEscape={onClose}>
      <div ref={modalRef} data-testid="bim-tag-all-modal" role="dialog" aria-modal="true" onClick={onClose} style={backdropStyle}>
        <div onClick={(e) => e.stopPropagation()} style={cardStyle}>
          <div style={headerStyle}>
            <strong style={{ fontSize: 13 }}>{t("bim.quickDialogs.tagAllTitle")}</strong>
            <button type="button" onClick={onClose} style={ghostBtn}>×</button>
          </div>
          <div style={{ padding: 14, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, fontSize: 12 }}>
            {TAG_CATEGORIES.map((c) => (
              <label key={c} style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer", textTransform: "capitalize" }}>
                <input type="checkbox" checked={cats.has(c)} onChange={() => toggle(c)} />
                {c}
              </label>
            ))}
          </div>
          <div style={footerStyle}>
            <button type="button" onClick={onClose} style={ghostBtn}>{t("bim.assembly.close")}</button>
            <button type="button" data-testid="bim-tag-all-confirm" disabled={cats.size === 0} onClick={handleApply} style={primaryBtn}>
              {t("bim.quickDialogs.applyTags")}
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}

export function BimSpecAssignModal({
  open,
  drawing,
  onClose,
}: {
  open: boolean;
  drawing: Drawing;
  onClose: () => void;
}) {
  useLanguage();
  const modalRef = useRef<HTMLDivElement>(null);
  useModalFocus(modalRef, { open });
  const [search, setSearch] = useState("");
  const [mode, setMode] = useState<"selection" | "category">("selection");
  const [targetCat, setTargetCat] = useState<Category>("wall");
  const [onlyUnassignedCats, setOnlyUnassignedCats] = useState(false);

  if (!open) return null;
  const state = getBimState(drawing);
  if (!state) return null;
  const specDoc = state.model.spec();
  const q = search.trim().toLowerCase();
  const items = (specDoc?.items ?? []).filter(
    (it) => !q || it.code.toLowerCase().includes(q) || it.title.toLowerCase().includes(q),
  );
  const allCategories = [...new Set(state.model.types().map((ty) => ty.category))];
  const unassignedCategories = allCategories.filter((c) =>
    state.model.types().some((ty) => ty.category === c && !ty.values[SPEC_ITEM_PARAMETER]),
  );
  const categories = onlyUnassignedCats && unassignedCategories.length > 0 ? unassignedCategories : allCategories;
  const resolvedCat = categories.includes(targetCat) ? targetCat : (categories[0] ?? "wall");
  const catTypeCount = state.model.types().filter((ty) => ty.category === resolvedCat).length;

  const assignSpec = (specId: string) => {
    if (mode === "category") {
      for (const ty of state.model.types()) {
        if (ty.category === resolvedCat) assignSpecToType(state.model, ty.id, specId);
      }
    } else {
      const seen = new Set<string>();
      for (const eid of drawing.selected) {
        const ent = drawing.get(eid);
        const bimId = ent ? elementOfEmitted(ent) : null;
        const el = bimId ? state.model.element(bimId) : undefined;
        if (el && !seen.has(el.typeId)) {
          seen.add(el.typeId);
          assignSpecToType(state.model, el.typeId, specId);
        }
      }
    }
    syncEmitted(drawing, state.model, "AssignSpec");
    notifyBimState(drawing);
    onClose();
  };

  return (
    <ModalPortal onEscape={onClose}>
      <div ref={modalRef} data-testid="bim-spec-assign-modal" role="dialog" aria-modal="true" onClick={onClose} style={backdropStyle}>
        <div onClick={(e) => e.stopPropagation()} style={cardStyle}>
          <div style={headerStyle}>
            <strong style={{ fontSize: 13 }}>{t("bim.quickDialogs.specAssignTitle")}</strong>
            <button type="button" onClick={onClose} style={ghostBtn}>×</button>
          </div>
          <div style={{ padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", gap: 4 }}>
              <button
                type="button"
                data-testid="bim-spec-assign-tab-selection"
                aria-pressed={mode === "selection"}
                onClick={() => setMode("selection")}
                style={mode === "selection" ? primaryBtn : ghostBtn}
              >
                {t("bim.specAssign.selectionTab")}
              </button>
              <button
                type="button"
                data-testid="bim-spec-assign-tab-category"
                aria-pressed={mode === "category"}
                onClick={() => setMode("category")}
                style={mode === "category" ? primaryBtn : ghostBtn}
              >
                {t("bim.specAssign.categoryTab")}
              </button>
              <button
                type="button"
                data-testid="bim-spec-assign-open-studio"
                onClick={() => {
                  bus.emit("pane:mode", { documentId: drawing.id, mode: "specs" });
                  onClose();
                }}
                style={{ ...ghostBtn, marginLeft: "auto" }}
              >
                {t("workspace.mode.specs.short")}
              </button>
            </div>
            {mode === "category" && allCategories.length > 0 && (
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <div style={{ flex: 1 }}>
                  <Select
                    ariaLabel={t("bim.specAssign.categoryTab")}
                    value={resolvedCat}
                    options={categories.map((c) => ({ value: c, label: c }))}
                    onChange={(v) => setTargetCat(v as Category)}
                  />
                </div>
                <button
                  type="button"
                  data-testid="bim-spec-assign-filter-unassigned"
                  aria-pressed={onlyUnassignedCats}
                  onClick={() => setOnlyUnassignedCats((v) => !v)}
                  style={onlyUnassignedCats ? primaryBtn : ghostBtn}
                >
                  {t("bim.spec.audit.unassigned")} ({unassignedCategories.length})
                </button>
                <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                  {t("bim.specAssign.applyCategory", { category: resolvedCat, count: String(catTypeCount) })}
                </span>
              </div>
            )}
            <input type="text" placeholder={t("specsPanel.filterPlaceholder")} value={search} onChange={(e) => setSearch(e.target.value)} style={inputStyle} />
            <div style={{ maxHeight: 260, overflowY: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
              {items.map((it) => (
                <button
                  key={it.id}
                  type="button"
                  data-testid={"bim-spec-assign-item-" + it.code.replace(/\s+/g, "-")}
                  onClick={() => assignSpec(it.id)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "6px 8px",
                    borderRadius: 4,
                    border: "1px solid var(--border)",
                    background: "var(--bg)",
                    color: "var(--text)",
                    textAlign: "left",
                    cursor: "pointer",
                    fontSize: 11.5,
                  }}
                >
                  <span style={{ fontFamily: "ui-monospace, monospace", fontWeight: 700, color: "var(--accent)" }}>{it.code}</span>
                  <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.title}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}

const backdropStyle: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  background: "rgba(0,0,0,0.55)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 16,
  zIndex: 1000,
};
const cardStyle: React.CSSProperties = {
  width: 400,
  maxWidth: "94vw",
  background: "var(--bg-panel)",
  border: "1px solid var(--border)",
  borderRadius: 8,
  overflow: "hidden",
  color: "var(--text)",
  boxShadow: "0 18px 48px rgba(0,0,0,0.38)",
};
const headerStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  padding: "10px 14px",
  borderBottom: "1px solid var(--border)",
};
const footerStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "flex-end",
  gap: 8,
  padding: "10px 14px",
  borderTop: "1px solid var(--border)",
  background: "var(--bg-elev)",
};
const inputStyle: React.CSSProperties = {
  padding: "5px 8px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 12,
};
const ghostBtn: React.CSSProperties = {
  padding: "4px 10px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  fontSize: 11,
  cursor: "pointer",
};
const primaryBtn: React.CSSProperties = {
  padding: "5px 12px",
  borderRadius: 4,
  border: "none",
  background: "var(--accent)",
  color: "#fff",
  fontSize: 11,
  fontWeight: 600,
  cursor: "pointer",
};
