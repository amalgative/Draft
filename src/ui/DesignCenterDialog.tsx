import { useEffect, useMemo, useRef, useState } from "react";
import { bus } from "../ipc/bus";
import { pickFileToRead } from "../ipc/commands";
import { Drawing } from "../engine/scene/drawing";
import {
  DESIGN_CENTER_KINDS,
  importDesignCenterItem,
  listDesignCenterItems,
  type DesignCenterKind,
} from "../io/designCenter";
import { loadDesignCenterDrawingFromFile } from "../commands/block/designCenterCommand";
import {
  activeDocument,
  documentLabel,
  documents,
  subscribeDocuments,
} from "../state/documents";
import { t } from "../i18n/t";
import type { StringKey } from "../i18n/catalog";
import { historyFor } from "../engine/commands/historyFor";
import { useModalFocus } from "./common/modalFocus";

interface SourceOption {
  readonly id: string;
  readonly displayName: string;
  readonly drawing: Drawing;
  readonly external: boolean;
}

const KIND_LABELS: Record<DesignCenterKind, StringKey> = {
  blocks: "dc.kind.blocks",
  layers: "dc.kind.layers",
  textStyles: "dc.kind.textStyles",
  dimStyles: "dc.kind.dimStyles",
  tableStyles: "dc.kind.tableStyles",
  materials: "dc.kind.materials",
  layouts: "dc.kind.layouts",
};

/**
 * DesignCenter modal dialog — browse open drawings or external `.amdr`/`.dxf`
 * files and import blocks, layers, styles, materials, and layouts.
 */
export function DesignCenterDialog() {
  const [open, setOpen] = useState(false);
  const [selectedSourceId, setSelectedSourceId] = useState<string>("");
  const [externalSources, setExternalSources] = useState<SourceOption[]>([]);
  const [kind, setKind] = useState<DesignCenterKind>("blocks");
  const [filter, setFilter] = useState("");
  const [statusMsg, setStatusMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const [docTick, setDocTick] = useState(0);

  const frameRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  useModalFocus(frameRef, { open, initial: closeBtnRef });

  useEffect(() => {
    const unsubDocs = subscribeDocuments(() => setDocTick((n) => n + 1));
    const unsubBus = bus.on("designcenter:open", () => {
      setStatusMsg(null);
      setFilter("");
      setOpen(true);
    });
    return () => {
      unsubDocs();
      unsubBus();
    };
  }, []);

  const targetDoc = useMemo(() => {
    void docTick;
    return activeDocument();
  }, [docTick]);

  const sources = useMemo<SourceOption[]>(() => {
    void docTick;
    const targetId = targetDoc?.drawing.id;
    const openOpts: SourceOption[] = documents()
      .filter((d) => d.drawing.id !== targetId)
      .map((d) => ({
        id: `open:${d.drawing.id}`,
        displayName: documentLabel(d.drawing),
        drawing: d.drawing,
        external: false,
      }));
    return [...openOpts, ...externalSources];
  }, [docTick, targetDoc?.drawing.id, externalSources]);

  const activeSource = useMemo(() => {
    if (sources.length === 0) return null;
    return sources.find((s) => s.id === selectedSourceId) ?? sources[0] ?? null;
  }, [sources, selectedSourceId]);

  const items = useMemo(() => {
    if (!activeSource) return [];
    const list = listDesignCenterItems(activeSource.drawing, kind);
    const q = filter.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (i) => i.name.toLowerCase().includes(q) || i.detail.toLowerCase().includes(q),
    );
  }, [activeSource, kind, filter, docTick]);

  const counts = useMemo(() => {
    const map = new Map<DesignCenterKind, number>();
    for (const k of DESIGN_CENTER_KINDS) {
      map.set(k, activeSource ? listDesignCenterItems(activeSource.drawing, k).length : 0);
    }
    return map;
  }, [activeSource, docTick]);

  if (!open) return null;

  const handleBrowseFile = async () => {
    const path = await pickFileToRead(t("dc.use.pickSource"), "Drawings", [
      "amdr",
      "amsys",
      "dxf",
    ]);
    if (!path) return;
    try {
      const loaded = await loadDesignCenterDrawingFromFile(path);
      if (!loaded) {
        setStatusMsg({ text: t("dc.refuse.unreadableFile", { path }), error: true });
        return;
      }
      const id = `file:${path}`;
      const displayName = path.split("/").pop() ?? path;
      setExternalSources((prev) => {
        const next = prev.filter((s) => s.id !== id);
        return [...next, { id, displayName, drawing: loaded, external: true }];
      });
      setSelectedSourceId(id);
      setStatusMsg(null);
    } catch {
      setStatusMsg({ text: t("dc.refuse.unreadableFile", { path }), error: true });
    }
  };

  const handleImportOne = (itemId: string) => {
    if (!targetDoc || !activeSource) return;
    const res = importDesignCenterItem(targetDoc.drawing, activeSource.drawing, kind, itemId, {
      history: historyFor(targetDoc.drawing),
    });
    const catLabel = t(KIND_LABELS[kind]);
    if (res.imported) {
      setStatusMsg({
        text: t("dc.echo.imported", { name: res.name, category: catLabel }),
      });
      targetDoc.session.echo(
        t("dc.echo.imported", { name: res.name, category: catLabel }),
        "info",
      );
    } else {
      const msg = t("dc.echo.skipped", {
        name: res.name,
        reason: res.reason ?? t("dc.reason.alreadyExists"),
      });
      setStatusMsg({ text: msg, error: false });
    }
  };

  const handleImportAll = () => {
    if (!targetDoc || !activeSource || items.length === 0) return;
    let importedCount = 0;
    for (const item of items) {
      const res = importDesignCenterItem(
        targetDoc.drawing,
        activeSource.drawing,
        kind,
        item.id,
        { history: historyFor(targetDoc.drawing) },
      );
      if (res.imported) importedCount++;
    }
    setStatusMsg({ text: t("dc.echo.importedBatch", { count: importedCount }) });
    targetDoc.session.echo(t("dc.echo.importedBatch", { count: importedCount }), "info");
  };

  return (
    <div className="modal-backdrop" onClick={() => setOpen(false)}>
      <div
        ref={frameRef}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={t("dc.title")}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            setOpen(false);
          }
        }}
        style={{
          width: "min(760px, 92vw)",
          height: "min(540px, 84vh)",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div
          className="modal-head"
          style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
        >
          <span>{t("dc.title")}</span>
          <div style={{ display: "flex", gap: "8px" }}>
            <button type="button" className="btn" onClick={handleBrowseFile}>
              {t("dc.button.openFile")}
            </button>
            <button
              ref={closeBtnRef}
              type="button"
              className="btn"
              onClick={() => setOpen(false)}
            >
              {t("dc.button.close")}
            </button>
          </div>
        </div>

        <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
          {/* Left pane: Sources & Categories */}
          <div
            style={{
              width: "220px",
              borderRight: "1px solid var(--border)",
              display: "flex",
              flexDirection: "column",
              background: "var(--bg-panel)",
              overflowY: "auto",
            }}
          >
            <div
              style={{
                padding: "8px 10px",
                fontSize: "11px",
                color: "var(--text-dim)",
                borderBottom: "1px solid var(--border)",
              }}
            >
              {t("dc.section.sources")}
            </div>
            {sources.length === 0 ? (
              <div style={{ padding: "10px", fontSize: "12px", color: "var(--text-dim)" }}>
                {t("dc.empty.noSources")}
              </div>
            ) : (
              sources.map((s) => {
                const selected = activeSource?.id === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSelectedSourceId(s.id)}
                    style={{
                      textAlign: "left",
                      padding: "7px 10px",
                      border: "none",
                      borderBottom: "1px solid var(--border)",
                      background: selected ? "var(--bg-elev)" : "transparent",
                      color: selected ? "var(--accent)" : "var(--text)",
                      cursor: "pointer",
                      fontSize: "12px",
                      fontWeight: selected ? 600 : 400,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {s.displayName}
                  </button>
                );
              })
            )}

            <div
              style={{
                padding: "8px 10px",
                fontSize: "11px",
                color: "var(--text-dim)",
                borderTop: "1px solid var(--border)",
                borderBottom: "1px solid var(--border)",
                marginTop: "6px",
              }}
            >
              {t("dc.section.categories")}
            </div>
            {DESIGN_CENTER_KINDS.map((k) => {
              const active = k === kind;
              const n = counts.get(k) ?? 0;
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKind(k)}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: "7px 10px",
                    border: "none",
                    borderBottom: "1px solid var(--border)",
                    background: active ? "var(--bg-elev)" : "transparent",
                    color: active ? "var(--accent)" : "var(--text)",
                    cursor: "pointer",
                    fontSize: "12px",
                  }}
                >
                  <span>{t(KIND_LABELS[k])}</span>
                  <span style={{ color: "var(--text-dim)", fontSize: "11px" }}>{n}</span>
                </button>
              );
            })}
          </div>

          {/* Right pane: Filter + Item list */}
          <div style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
            <div
              style={{
                padding: "8px 10px",
                display: "flex",
                gap: "8px",
                alignItems: "center",
                borderBottom: "1px solid var(--border)",
              }}
            >
              <input
                type="text"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder={t("dc.placeholder.filter")}
                style={{
                  flex: 1,
                  padding: "5px 8px",
                  border: "1px solid var(--border)",
                  background: "var(--bg-elev)",
                  color: "var(--text)",
                  borderRadius: "4px",
                  fontSize: "12px",
                }}
              />
              <button
                type="button"
                className="btn"
                disabled={!activeSource || !targetDoc || items.length === 0}
                onClick={handleImportAll}
              >
                {t("dc.button.importAll")}
              </button>
            </div>

            <div style={{ flex: 1, overflowY: "auto", padding: "6px 10px" }}>
              {items.length === 0 ? (
                <div style={{ padding: "16px", color: "var(--text-dim)", fontSize: "12px" }}>
                  {activeSource
                    ? t("dc.empty.noItems")
                    : t("dc.empty.pickFileHint")}
                </div>
              ) : (
                items.map((item) => (
                  <div
                    key={item.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "6px 8px",
                      borderBottom: "1px solid var(--border)",
                      gap: "12px",
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: "13px",
                          color: "var(--text)",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {item.name}
                      </div>
                      <div style={{ fontSize: "11px", color: "var(--text-dim)" }}>
                        {item.detail}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn"
                      disabled={!targetDoc}
                      onClick={() => handleImportOne(item.id)}
                    >
                      {t("dc.button.import")}
                    </button>
                  </div>
                ))
              )}
            </div>

            {statusMsg && (
              <div
                style={{
                  padding: "8px 12px",
                  borderTop: "1px solid var(--border)",
                  background: "var(--bg-elev)",
                  color: statusMsg.error ? "var(--danger)" : "var(--text)",
                  fontSize: "12px",
                }}
              >
                {statusMsg.text}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
