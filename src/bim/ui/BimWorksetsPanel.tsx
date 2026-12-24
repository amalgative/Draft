import { useEffect, useState } from "react";
import type { Drawing } from "../../engine/scene/drawing";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import { Select } from "../../ui/common/Select";
import { useSettingsStore } from "../../state/settingsStore";
import { getStoredServerSession, wsToHttpBase } from "../../net/serverAuth";
import { errorText } from "../../commands/errorText";
import {
  currentPeers,
  onPresenceChange,
  setLocalActiveWorkset,
} from "../../commands/version/shareCommands";
import { currentDraftSpace, onDraftSpaceChange } from "../../commands/version/draftSpaceCommand";
import {
  analyzeWorksetPresence,
  mergeWorksetLocksWithPeers,
  pullWorksetsFromDraftSpace,
  pushWorksetsToDraftSpace,
} from "../state/worksetSync";
import { elementOfEmitted } from "../element/solve";
import {
  DEFAULT_WORKSET_COLORS,
  WORKSET_DISCIPLINES,
  worksetElementIds,
  type BimWorkset,
  type WorksetDiscipline,
} from "../element/workset";
import { getBimState, notifyBimState, subscribeBimState } from "../state/bimDocumentStore";

const DISC_KEYS: Record<WorksetDiscipline, "bim.workset.disc.architecture" | "bim.workset.disc.structure" | "bim.workset.disc.mep" | "bim.workset.disc.interiors" | "bim.workset.disc.site" | "bim.workset.disc.sheets" | "bim.workset.disc.coordination"> = {
  architecture: "bim.workset.disc.architecture",
  structure: "bim.workset.disc.structure",
  mep: "bim.workset.disc.mep",
  interiors: "bim.workset.disc.interiors",
  site: "bim.workset.disc.site",
  sheets: "bim.workset.disc.sheets",
  coordination: "bim.workset.disc.coordination",
};

export function BimWorksetsPanel({ drawing }: { drawing: Drawing }) {
  useLanguage();
  const [, setTick] = useState(0);
  const collabServerUrl = useSettingsStore((s) => s.drafting.collabServerUrl);
  const collabDisplayName = useSettingsStore((s) => s.drafting.collabDisplayName);
  const storedSession = getStoredServerSession(wsToHttpBase(collabServerUrl.trim() || "http://localhost:8080"));
  const currentUser = storedSession?.identity || collabDisplayName.trim() || "local";

  const [name, setName] = useState("");
  const [discipline, setDiscipline] = useState<WorksetDiscipline>("architecture");
  const [owner, setOwner] = useState(currentUser);
  const [levelId, setLevelId] = useState("");
  const [minX, setMinX] = useState("");
  const [minY, setMinY] = useState("");
  const [maxX, setMaxX] = useState("");
  const [maxY, setMaxY] = useState("");
  const [syncBusy, setSyncBusy] = useState(false);
  const [autoSyncLocks, setAutoSyncLocks] = useState(true);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  useEffect(() => {
    const offBim = subscribeBimState(drawing, () => setTick((n) => n + 1));
    const offDrw = drawing.subscribe(() => setTick((n) => n + 1));
    const offPeer = onPresenceChange(() => setTick((n) => n + 1));
    const offSpace = onDraftSpaceChange(() => setTick((n) => n + 1));
    return () => {
      offBim();
      offDrw();
      offPeer();
      offSpace();
    };
  }, [drawing]);

  const state = getBimState(drawing);
  if (!state) {
    return (
      <div style={{ padding: 12, fontSize: 12, color: "var(--text-dim)" }}>
        {t("bim.workset.noModel")}
      </div>
    );
  }

  const model = state.model;
  const levels = model.levels();
  const elements = model.elements();
  const rawWorksets = model.worksets();
  const livePeers = currentPeers();
  const worksets = mergeWorksetLocksWithPeers(rawWorksets, livePeers);
  const activeSpace = currentDraftSpace();
  const presenceMap = analyzeWorksetPresence(worksets, livePeers, currentUser);

  const createArea = () => {
    const trimmed = name.trim() || t("bim.workset.defaultName");
    const hasZone = minX.trim() !== "" && minY.trim() !== "" && maxX.trim() !== "" && maxY.trim() !== "";
    const parsedZone = hasZone
      ? {
          minX: Number(minX),
          minY: Number(minY),
          maxX: Number(maxX),
          maxY: Number(maxY),
        }
      : undefined;
    const validZone =
      parsedZone &&
      Number.isFinite(parsedZone.minX) &&
      Number.isFinite(parsedZone.minY) &&
      Number.isFinite(parsedZone.maxX) &&
      Number.isFinite(parsedZone.maxY)
        ? parsedZone
        : undefined;

    const ws: BimWorkset = {
      id: model.mint(),
      name: trimmed,
      discipline,
      owner: owner.trim() || currentUser,
      color: DEFAULT_WORKSET_COLORS[discipline],
      levelIds: levelId ? [levelId] : [],
      ...(validZone ? { zone: validZone } : {}),
      elementIds: [],
    };
    model.addWorkset(ws);
    setName("");
    setMinX("");
    setMinY("");
    setMaxX("");
    setMaxY("");
    notifyBimState(drawing);
  };

  const assignSelected = (ws: BimWorkset) => {
    const picked = new Set(ws.elementIds);
    for (const id of drawing.selected) {
      const entity = drawing.get(id);
      if (!entity) continue;
      const elId = elementOfEmitted(entity);
      if (elId) picked.add(elId);
    }
    model.updateWorkset(ws.id, { elementIds: [...picked] });
    notifyBimState(drawing);
  };

  const selectArea = (ws: BimWorkset) => {
    const matched = new Set(worksetElementIds(ws, elements));
    const entityIds: string[] = [];
    for (const entity of drawing.all()) {
      const elId = elementOfEmitted(entity);
      if (elId && matched.has(elId)) entityIds.push(entity.id);
    }
    drawing.setSelection(entityIds);
  };

  const toggleLock = (ws: BimWorkset) => {
    if (ws.lockedBy) {
      model.releaseWorkset(ws.id);
      setLocalActiveWorkset(undefined);
    } else {
      model.checkoutWorkset(ws.id, currentUser);
      setLocalActiveWorkset(ws.id);
    }
    notifyBimState(drawing);
    if (autoSyncLocks && activeSpace) {
      void pushWorksetsToDraftSpace(model, activeSpace).catch(() => {});
    }
  };

  const syncPush = async () => {
    if (!activeSpace) return;
    setSyncBusy(true);
    setSyncNotice(null);
    try {
      await pushWorksetsToDraftSpace(model, activeSpace);
      setSyncNotice(t("bim.workset.syncPushed"));
    } catch (err) {
      setSyncNotice(t("collabPanel.error", { detail: errorText(err) }));
    } finally {
      setSyncBusy(false);
    }
  };

  const syncPull = async () => {
    if (!activeSpace) return;
    setSyncBusy(true);
    setSyncNotice(null);
    try {
      const count = await pullWorksetsFromDraftSpace(model, activeSpace, activeSpace.assets);
      if (count > 0) {
        notifyBimState(drawing);
        setSyncNotice(t("bim.workset.syncPulled", { count }));
      } else {
        setSyncNotice(t("bim.workset.syncNone"));
      }
    } catch (err) {
      setSyncNotice(t("collabPanel.error", { detail: errorText(err) }));
    } finally {
      setSyncBusy(false);
    }
  };

  const inputStyle: React.CSSProperties = {
    width: "100%",
    boxSizing: "border-box",
    padding: "3px 6px",
    borderRadius: 3,
    border: "1px solid var(--border)",
    background: "var(--bg-elev)",
    color: "var(--text)",
    fontSize: 11.5,
  };

  const smallBtn: React.CSSProperties = {
    padding: "2px 7px",
    borderRadius: 3,
    border: "1px solid var(--border)",
    background: "var(--bg-elev)",
    color: "var(--text)",
    fontSize: 10.5,
    cursor: "pointer",
  };

  return (
    <div style={{ padding: 10, display: "flex", flexDirection: "column", gap: 10 }} data-testid="bim-worksets-panel">
      <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: 8, borderRadius: 4, border: "1px solid var(--border)", background: "var(--bg-elev)" }}>
        <div style={{ fontSize: 10.5, fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.4, color: "var(--accent)" }}>
          {t("bim.workset.createHeading")}
        </div>
        <input
          type="text"
          style={inputStyle}
          value={name}
          placeholder={t("bim.workset.namePlaceholder")}
          onChange={(e) => setName(e.target.value)}
        />
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
          <Select
            ariaLabel={t("bim.workset.disciplineLabel")}
            value={discipline}
            options={WORKSET_DISCIPLINES.map((d) => ({ value: d, label: t(DISC_KEYS[d]) }))}
            onChange={(v) => setDiscipline(v as WorksetDiscipline)}
          />
          <input
            type="text"
            style={inputStyle}
            value={owner}
            placeholder={t("bim.workset.ownerPlaceholder")}
            onChange={(e) => setOwner(e.target.value)}
          />
        </div>
        <Select
          ariaLabel={t("bim.workset.levelLabel")}
          value={levelId}
          options={[
            { value: "", label: t("bim.workset.allLevels") },
            ...levels.map((lv) => ({ value: lv.id, label: lv.name })),
          ]}
          onChange={(v) => setLevelId(v)}
        />
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 4 }}>
          <input type="number" style={inputStyle} value={minX} placeholder="X1" onChange={(e) => setMinX(e.target.value)} />
          <input type="number" style={inputStyle} value={minY} placeholder="Y1" onChange={(e) => setMinY(e.target.value)} />
          <input type="number" style={inputStyle} value={maxX} placeholder="X2" onChange={(e) => setMaxX(e.target.value)} />
          <input type="number" style={inputStyle} value={maxY} placeholder="Y2" onChange={(e) => setMaxY(e.target.value)} />
        </div>
        <button
          type="button"
          className="btn-sm"
          data-testid="bim-workset-create"
          onClick={createArea}
        >
          {t("bim.workset.createButton")}
        </button>
      </div>

      {activeSpace && (
        <div
          data-testid="bim-workset-sync-bar"
          style={{ display: "flex", flexDirection: "column", gap: 4, padding: 6, borderRadius: 4, border: "1px solid var(--border)", background: "var(--bg-elev)" }}
        >
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            <button
              type="button"
              style={smallBtn}
              disabled={syncBusy}
              onClick={() => void syncPush().catch(() => {})}
            >
              {t("bim.workset.syncPush")}
            </button>
            <button
              type="button"
              style={smallBtn}
              disabled={syncBusy}
              onClick={() => void syncPull().catch(() => {})}
            >
              {t("bim.workset.syncPull")}
            </button>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 10.5, color: "var(--text-dim)", cursor: "pointer", marginLeft: 4 }}>
              <input
                type="checkbox"
                data-testid="bim-workset-autosync-toggle"
                checked={autoSyncLocks}
                onChange={(e) => setAutoSyncLocks(e.target.checked)}
              />
              {t("bim.workset.autoSyncLocks")}
            </label>
          </div>
          {syncNotice && (
            <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>{syncNotice}</div>
          )}
        </div>
      )}

      {worksets.length === 0 ? (
        <div style={{ fontSize: 11.5, color: "var(--text-dim)" }}>
          {t("bim.workset.empty")}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {worksets.map((ws) => {
            const count = worksetElementIds(ws, elements).length;
            const lockedByOther = Boolean(ws.lockedBy && ws.lockedBy.toLowerCase() !== currentUser.toLowerCase());
            const presence = presenceMap.get(ws.id);
            const activePeers = presence?.activePeers ?? [];
            const hasConflict = Boolean(presence?.conflict);
            return (
              <div
                key={ws.id}
                data-testid="bim-workset-card"
                style={{
                  padding: 8,
                  borderRadius: 4,
                  border: "1px solid var(--border)",
                  background: "var(--bg-elev)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 5,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ width: 9, height: 9, borderRadius: "50%", background: ws.color, flexShrink: 0 }} />
                  <span style={{ fontSize: 12, fontWeight: 600, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {ws.name}
                  </span>
                  <span style={{ fontSize: 10.5, color: ws.lockedBy ? (lockedByOther ? "var(--danger, #e06c75)" : "var(--accent)") : "var(--text-dim)" }}>
                    {ws.lockedBy ? t("bim.workset.lockedBy", { user: ws.lockedBy }) : t("bim.workset.available")}
                  </span>
                  {hasConflict && (
                    <span
                      data-testid={`bim-workset-conflict-${ws.id}`}
                      style={{
                        fontSize: 9.5,
                        padding: "1px 5px",
                        borderRadius: 9,
                        background: "var(--danger, #e06c75)",
                        color: "#fff",
                        fontWeight: 600,
                      }}
                    >
                      {t("bim.workset.conflictBadge")}
                    </span>
                  )}
                  {activePeers.map((peerName) => (
                    <span
                      key={peerName}
                      title={t("bim.workset.livePeer")}
                      style={{
                        fontSize: 9.5,
                        padding: "1px 5px",
                        borderRadius: 9,
                        background: "var(--accent)",
                        color: "#fff",
                        fontWeight: 600,
                      }}
                    >
                      {peerName}
                    </span>
                  ))}
                </div>
                <div style={{ fontSize: 10.5, color: "var(--text-dim)", display: "flex", flexWrap: "wrap", gap: "2px 10px" }}>
                  <span>{t(DISC_KEYS[ws.discipline])}</span>
                  <span>{ws.owner}</span>
                  <span>{t("bim.workset.elementCount", { count })}</span>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                  <button
                    type="button"
                    data-testid="bim-workset-lock-btn"
                    style={smallBtn}
                    disabled={lockedByOther}
                    onClick={() => toggleLock(ws)}
                  >
                    {ws.lockedBy ? t("bim.workset.release") : t("bim.workset.checkout")}
                  </button>
                  <button type="button" style={smallBtn} onClick={() => assignSelected(ws)}>
                    {t("bim.workset.assignSelected")}
                  </button>
                  <button type="button" style={smallBtn} onClick={() => selectArea(ws)}>
                    {t("bim.workset.selectArea")}
                  </button>
                  <button
                    type="button"
                    style={{ ...smallBtn, color: "var(--danger, #e06c75)" }}
                    onClick={() => {
                      model.removeWorkset(ws.id);
                      notifyBimState(drawing);
                    }}
                  >
                    {t("bim.workset.remove")}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
