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
import { bus } from "../../ipc/bus";
import { makeSheet, TITLEBLOCK_FIELDS, type SheetSize } from "../views/sheet";
import { tagAllInView } from "../views/dimTools";
import { assignSpecToType } from "../element/specLink";
import { elementOfEmitted } from "../element/solve";
import { syncEmitted } from "../element/sync";
import { getBimState, notifyBimState } from "../state/bimDocumentStore";
import type { Category } from "../element/category";

const TAG_CATEGORIES: readonly Category[] = ["wall", "door", "window", "room", "column", "beam"];
const SHEET_SIZE_OPTIONS: readonly SheetSize[] = ["A0", "A1", "A2", "A3", "A4"];

export function BimSheetCreateModal({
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
  const [number, setNumber] = useState("A101");
  const [name, setName] = useState("");
  const [paperSize, setPaperSize] = useState<SheetSize>("A1");
  const [placeViewId, setPlaceViewId] = useState("");
  const [openStudio, setOpenStudio] = useState(true);

  useEffect(() => {
    if (!open) return;
    const st = getBimState(drawing);
    const existingNums = new Set((st?.model.sheets() ?? []).map((s) => s.number.toLowerCase()));
    let n = (st?.model.sheets().length ?? 0) + 1;
    while (existingNums.has(`a10${n}`)) n += 1;
    setNumber(`A10${n}`);
    setName(`${t("bim.sheets.defaultTitle")} ${n}`);
    setPaperSize(st?.model.titleblocks()[0]?.size ?? "A1");
    setPlaceViewId(st?.model.activeView()?.id ?? st?.model.views()[0]?.id ?? "");
  }, [open, drawing]);

  if (!open) return null;
  const state = getBimState(drawing);
  if (!state) return null;
  const views = state.model.views();
  const trimmedNum = number.trim();
  const isDuplicate =
    trimmedNum.length > 0 &&
    state.model.sheets().some((s) => s.number.toLowerCase() === trimmedNum.toLowerCase());

  const handleCreate = () => {
    if (!trimmedNum || isDuplicate) return;
    const model = state.model;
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

  return (
    <ModalPortal onEscape={onClose}>
      <div ref={modalRef} data-testid="bim-sheet-create-modal" role="dialog" aria-modal="true" onClick={onClose} style={backdropStyle}>
        <div onClick={(e) => e.stopPropagation()} style={cardStyle}>
          <div style={headerStyle}>
            <strong style={{ fontSize: 13 }}>{t("bim.quickDialogs.newSheetTitle")}</strong>
            <button type="button" onClick={onClose} style={ghostBtn}>×</button>
          </div>
          <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 8, fontSize: 12 }}>
            <input type="text" data-testid="bim-sheet-create-num" value={number} onChange={(e) => setNumber(e.target.value)} placeholder={t("bim.prompt.sheetNumber")} style={{ ...inputStyle, borderColor: isDuplicate ? "var(--danger, #e06c75)" : "var(--border)" }} />
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder={t("bim.sheetComposer.sheetName")} style={inputStyle} />
            <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11, color: "var(--text-dim)" }}>
              {t("bim.sheetComposer.paperSize")}
              <select
                data-testid="bim-sheet-create-size"
                value={paperSize}
                onChange={(e) => setPaperSize(e.target.value as SheetSize)}
                style={inputStyle}
              >
                {SHEET_SIZE_OPTIONS.map((sz) => (
                  <option key={sz} value={sz}>{sz}</option>
                ))}
              </select>
            </label>
            {views.length > 0 && (
              <select value={placeViewId} onChange={(e) => setPlaceViewId(e.target.value)} style={inputStyle}>
                <option value="">{t("bim.quickDialogs.noView")}</option>
                {views.map((v) => (
                  <option key={v.id} value={v.id}>{`${v.name} (1:${v.scale})`}</option>
                ))}
              </select>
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
            <button type="button" data-testid="bim-sheet-create-confirm" disabled={!trimmedNum || isDuplicate} onClick={handleCreate} style={primaryBtn}>
              {t("bim.createViewModal.createBtn")}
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

  if (!open) return null;
  const state = getBimState(drawing);
  if (!state) return null;
  const specDoc = state.model.spec();
  const q = search.trim().toLowerCase();
  const items = (specDoc?.items ?? []).filter(
    (it) => !q || it.code.toLowerCase().includes(q) || it.title.toLowerCase().includes(q),
  );

  const assignToSelection = (specId: string) => {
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
            <input type="text" placeholder={t("specsPanel.filterPlaceholder")} value={search} onChange={(e) => setSearch(e.target.value)} style={inputStyle} />
            <div style={{ maxHeight: 260, overflowY: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
              {items.map((it) => (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => assignToSelection(it.id)}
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
