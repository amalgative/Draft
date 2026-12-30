import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import { PanelMenu, usePanelMenu } from "./panelMenu";
import { panelLevelItems } from "./panelLevelMenu";
import { Select } from "../common/Select";
import { commandEffect, commandEffectOf, isAiProposableEffect } from "../../commands/commandEffect";
import { registry } from "../../commands/registryCore";
import {
  ASSISTANT_PROVIDERS,
  providerById,
  type AskAttachment,
  type ProviderId,
} from "../../assistant/providers";
import { getChosenProvider, onChosenProviderChange, setChosenProvider } from "../../assistant/providerChoice";
import {
  CLOUD_MODEL_PRESETS,
  getCustomBaseUrl,
  getModelOverride,
  onProviderConfigChange,
  setCustomBaseUrl,
  setModelOverride,
  testProviderConnection,
} from "../../assistant/providerConfig";
import { hasKey, onKeysChanged } from "../../assistant/keyStore";
import { askIoFor } from "../../assistant/askIo";
import { detectLocalRunner, type LocalDetection } from "../../assistant/localRunner";
import { assistantReport, statusMessage } from "../../commands/settings/assistantCommand";
import { rasterizePdfFileToAttachment } from "../../assistant/pdfAttach";
import { captureLargestViewportAttachment } from "../../assistant/viewportCapture";
import {
  ACCEPT_KEYWORD,
  REJECT_KEYWORD,
  answerAccept,
  answerConfirm,
  isAwaitingAccept,
  isAwaitingConfirm,
  isAwaitingDecision,
} from "../../assistant/proposalSession";
import { askTheAssistant } from "../../commands/askTheAssistant";
import { ASK_PREFIX } from "../../commands/askPrefix";
import {
  MAX_ASK_ATTACHMENTS,
  addAttachment,
  askThread,
  onAskThreadChange,
  removeAttachment,
  setAskDraft,
  takeAskFocus,
} from "../../assistant/askThread";
import {
  deleteCustomSkill,
  exportSkillsJson,
  getProjectBrief,
  importSkillsJson,
  listSkills,
  saveCustomSkill,
  setProjectBrief,
  type AssistantSkill,
} from "../../assistant/skills";
import type { AssistantStatus } from "../../assistant/panelState";
import type { CommandSession } from "../../commands/session";

type DrawerTab = "skills" | "brief" | "config" | null;

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<{ 0?: { transcript?: string } }> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
};

type SpeechWindow = Window & {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
};

function getSpeechCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const w = window as SpeechWindow;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function readImageFile(file: File): Promise<AskAttachment | null> {
  return new Promise((resolve) => {
    const allowed = new Set(["image/png", "image/jpeg", "image/webp"]);
    if (!allowed.has(file.type)) {
      resolve(null);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const idx = result.indexOf(",");
      if (idx < 0) {
        resolve(null);
        return;
      }
      resolve({
        id: `img.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 6)}`,
        name: file.name || "image",
        mimeType: file.type as AskAttachment["mimeType"],
        base64: result.slice(idx + 1),
      });
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

function effectChipColor(commandId: string): { border: string; text: string; bg: string } {
  const eff = commandEffectOf(commandId);
  if (eff === "read") return { border: "#38bdf8", text: "#7dd3fc", bg: "rgba(56,189,248,0.12)" };
  if (eff === "view") return { border: "#94a3b8", text: "#cbd5e1", bg: "rgba(148,163,184,0.12)" };
  if (eff === "confirm") return { border: "#f59e0b", text: "#fcd34d", bg: "rgba(245,158,11,0.12)" };
  return { border: "#a78bfa", text: "#c4b5fd", bg: "rgba(167,139,250,0.12)" };
}

const subInputStyle = {
  width: "100%",
  boxSizing: "border-box" as const,
  padding: "3px 6px",
  fontSize: 11,
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
};

const iconBtnStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: 3,
  fontSize: 10.5,
  padding: "2px 6px",
};

/**
 * Compact, IDE-grade Assistant panel (`plan.md` Phase 7.3, spec.md §11.4).
 *
 * NOTE: The main Ask composer `<input>` is intentionally the ONLY `<input className="field">`
 * in this component (`askPrefix.test.tsx`).
 */
export function AssistantPanel({
  session,
  promptSeq,
}: {
  session: CommandSession;
  promptSeq: number;
}) {
  useLanguage();
  void promptSeq;
  const menu = usePanelMenu();
  const [statuses, setStatuses] = useState<
    readonly { readonly provider: ProviderId; readonly status: AssistantStatus }[] | null
  >(null);
  const [localModels, setLocalModels] = useState<readonly string[]>([]);
  const [chosen, setChosen] = useState<ProviderId>(() => getChosenProvider());
  const [, threadChanged] = useReducer((n: number) => n + 1, 0);
  const [, cfgChanged] = useReducer((n: number) => n + 1, 0);
  useEffect(() => onAskThreadChange(threadChanged), []);
  useEffect(() => onChosenProviderChange(() => setChosen(getChosenProvider())), []);
  useEffect(() => onProviderConfigChange(cfgChanged), []);
  const drawing = session.currentDrawing();
  const [, drawingChanged] = useReducer((n: number) => n + 1, 0);
  useEffect(() => drawing.subscribe(drawingChanged), [drawing]);
  const [keyVersion, bumpKeys] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    onKeysChanged(() => bumpKeys());
    return () => onKeysChanged(null);
  }, []);

  const thread = askThread(drawing);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const skillImportRef = useRef<HTMLInputElement | null>(null);
  const speechRef = useRef<SpeechRecognitionLike | null>(null);
  const consented = drawing.aiCloudConsent;

  const [drawerTab, setDrawerTab] = useState<DrawerTab>(null);
  const [brief, setBrief] = useState(() => getProjectBrief(drawing.id));
  const [newSkillName, setNewSkillName] = useState("");
  const [skillsVersion, bumpSkills] = useReducer((n: number) => n + 1, 0);
  const [listening, setListening] = useState(false);
  const [panelNotice, setPanelNotice] = useState<string | null>(null);
  const [testingConn, setTestingConn] = useState(false);
  const [connResult, setConnResult] = useState<string | null>(null);
  const [historyIdx, setHistoryIdx] = useState<number>(-1);

  const chosenDef = providerById(chosen);
  const isLocalProvider = Boolean(chosenDef && !chosenDef.leavesTheMachine);
  const supportsBaseUrl = isLocalProvider || chosen === "openai";
  const baseUrlKey: "local" | "openai" = isLocalProvider ? "local" : "openai";
  const modelOverride = getModelOverride(chosen);
  const baseUrlOverride = supportsBaseUrl ? getCustomBaseUrl(baseUrlKey) : null;

  const [modelDraft, setModelDraft] = useState(modelOverride ?? "");
  const [baseUrlDraft, setBaseUrlDraft] = useState(baseUrlOverride ?? "");

  useEffect(() => {
    setBrief(getProjectBrief(drawing.id));
  }, [drawing.id]);

  useEffect(() => {
    setModelDraft(getModelOverride(chosen) ?? "");
    setBaseUrlDraft(supportsBaseUrl ? (getCustomBaseUrl(baseUrlKey) ?? "") : "");
    setConnResult(null);
  }, [chosen, supportsBaseUrl, baseUrlKey]);

  useEffect(() => {
    return () => {
      speechRef.current?.stop();
      speechRef.current = null;
    };
  }, []);

  const skills: readonly AssistantSkill[] = useMemo(() => {
    void skillsVersion;
    return listSkills();
  }, [skillsVersion]);

  const proposableCount = useMemo(
    () => registry.all().filter((c) => isAiProposableEffect(commandEffect(c))).length,
    [],
  );

  useEffect(() => {
    let live = true;
    const drawingId = drawing.id;
    const localUrl = getCustomBaseUrl("local");
    void (async () => {
      const local: LocalDetection = await detectLocalRunner(
        (url, init) =>
          fetch(url, init) as unknown as Promise<{ ok: boolean; json(): Promise<unknown> }>,
        localUrl,
      );
      if (live) setLocalModels(local?.models ?? []);
      const rows = await Promise.all(
        ASSISTANT_PROVIDERS.map(async (p) => ({
          provider: p.id,
          status: await assistantReport(p.id, drawingId, async () => local, consented),
        })),
      );
      if (live) setStatuses(rows);
    })();
    return () => {
      live = false;
    };
  }, [session, drawing.id, consented, chosen, keyVersion, baseUrlOverride]);

  const askPrompt = (text: string): void => {
    const asked = text.trim();
    if (!asked) return;
    setAskDraft(drawing, "");
    setPanelNotice(null);
    askTheAssistant(session, asked, `${ASK_PREFIX}${asked}`, false).catch(() => {});
  };

  const ask = (): void => askPrompt(thread.draft);

  const activeStatus = statuses?.find((r) => r.provider === chosen)?.status ?? null;
  const ready = activeStatus?.kind === "ready";
  const pending = session.pendingPrompt;
  const awaitingAccept = isAwaitingAccept(pending);
  const awaitingConfirm = isAwaitingConfirm(pending);
  const awaitingDecision = isAwaitingDecision(pending);
  const speechAvailable = getSpeechCtor() !== null;

  const modelOptions = useMemo(() => {
    const list = isLocalProvider
      ? localModels
      : CLOUD_MODEL_PRESETS[chosen as Exclude<ProviderId, "local">] ?? [];
    const seen = new Set<string>(list);
    const items = [
      { value: "", label: t("assistant.label.modelAuto") },
      ...list.map((m) => ({ value: m, label: m })),
    ];
    if (modelOverride && !seen.has(modelOverride)) {
      items.push({ value: modelOverride, label: modelOverride });
    }
    return items;
  }, [isLocalProvider, localModels, chosen, modelOverride]);

  useEffect(() => {
    if (statuses === null) return;
    if (takeAskFocus(drawing) && ready && !isAwaitingDecision(session.pendingPrompt)) {
      inputRef.current?.focus();
    }
  });

  const answer = (keyword: string): void => {
    answerAccept(session, keyword);
  };

  const answerPreFlight = (keyword: string): void => {
    answerConfirm(session, keyword);
  };

  const lastSentQuestion = (): string => {
    for (let i = thread.lines.length - 1; i >= 0; i--) {
      if (thread.lines[i]?.sent) return thread.lines[i]!.question;
    }
    return "";
  };

  const attachFiles = async (files: FileList | readonly File[]): Promise<void> => {
    setPanelNotice(null);
    for (const file of Array.from(files)) {
      const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
      const att = isPdf ? await rasterizePdfFileToAttachment(file, 1) : await readImageFile(file);
      if (!att) {
        if (isPdf) setPanelNotice(t("assistant.attach.pdfFailed"));
        continue;
      }
      if (!addAttachment(drawing, att)) {
        setPanelNotice(t("assistant.attach.limit", { max: String(MAX_ASK_ATTACHMENTS) }));
        break;
      }
    }
  };

  const handleCaptureViewport = (): void => {
    setPanelNotice(null);
    const att = captureLargestViewportAttachment();
    if (!att) {
      setPanelNotice(t("assistant.attach.failed"));
      return;
    }
    if (!addAttachment(drawing, att)) {
      setPanelNotice(t("assistant.attach.limit", { max: String(MAX_ASK_ATTACHMENTS) }));
    }
  };

  const toggleVoice = (): void => {
    if (listening && speechRef.current) {
      speechRef.current.stop();
      setListening(false);
      return;
    }
    const Ctor = getSpeechCtor();
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = typeof navigator !== "undefined" ? navigator.language : "en-US";
    rec.interimResults = false;
    rec.continuous = false;
    rec.onresult = (ev) => {
      const chunks: string[] = [];
      for (let i = 0; i < ev.results.length; i++) {
        const piece = ev.results[i]?.[0]?.transcript;
        if (piece) chunks.push(piece);
      }
      const text = chunks.join(" ").trim();
      if (text) {
        const cur = askThread(drawing).draft;
        setAskDraft(drawing, cur ? `${cur} ${text}` : text);
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => {
      setListening(false);
      speechRef.current = null;
    };
    speechRef.current = rec;
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
      speechRef.current = null;
    }
  };

  const handleTestConnection = async (): Promise<void> => {
    setTestingConn(true);
    setConnResult(null);
    try {
      const io = askIoFor(chosen, {
        runner: null,
        model: getModelOverride(chosen),
        fetch: (url, init) =>
          fetch(url, init) as unknown as Promise<{
            ok: boolean;
            status?: number;
            json(): Promise<unknown>;
          }>,
        modelOverride: getModelOverride(chosen),
        customBaseUrl: supportsBaseUrl ? getCustomBaseUrl(baseUrlKey) : null,
      });
      const res = await testProviderConnection(chosen, {
        key: io.key,
        fetch: io.fetch,
        customBaseUrl: io.customBaseUrl,
        modelOverride: io.modelOverride,
      });
      if (res.ok) {
        setConnResult(
          t("assistant.connection.ok", { ms: String(res.latencyMs), detail: res.detail }),
        );
      } else {
        setConnResult(t("assistant.connection.failed", { reason: res.reason }));
      }
    } finally {
      setTestingConn(false);
    }
  };

  const handleSaveSkill = (): void => {
    const saved = saveCustomSkill({
      name: newSkillName,
      description: "",
      prompt: thread.draft,
    });
    if (saved) {
      setNewSkillName("");
      bumpSkills();
    }
  };

  const handleExportSkills = (): void => {
    const json = exportSkillsJson();
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "draft-skills.amskill.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportSkills = async (file: File): Promise<void> => {
    const text = await file.text();
    const res = importSkillsJson(text);
    if (res.ok) {
      bumpSkills();
      setPanelNotice(t("assistant.skills.imported", { count: String(res.imported) }));
    } else {
      setPanelNotice(t("assistant.skills.importFailed", { reason: res.error ?? "error" }));
    }
  };

  const dotColor =
    ready
      ? "#22c55e"
      : activeStatus?.kind === "not-built"
        ? "var(--text-dim)"
        : "#f59e0b";
  const dotTitle =
    ready
      ? t("assistant.status.dotReady")
      : activeStatus?.kind === "not-built"
        ? t("assistant.status.dotOffline")
        : t("assistant.status.dotAction");

  return (
    <div className="palette" onContextMenu={menu.open}>
      <PanelMenu
        anchor={menu.anchor}
        onClose={menu.close}
        items={panelLevelItems(session, "assistant")}
      />

      {/* Compact IDE Header: Provider + Model + Status dot + Segmented tabs */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 6,
          padding: 6,
          borderBottom: "1px solid var(--border)",
          background: "var(--bg-panel)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <span
            title={dotTitle}
            aria-label={dotTitle}
            style={{
              width: 7,
              height: 7,
              borderRadius: "50%",
              flex: "0 0 auto",
              background: dotColor,
            }}
          />
          <div style={{ flex: "0 0 84px", minWidth: 0 }}>
            <Select<ProviderId>
              value={chosen}
              ariaLabel={t("assistant.label.provider")}
              options={ASSISTANT_PROVIDERS.map((p) => ({ value: p.id, label: p.id }))}
              onChange={(next) => setChosenProvider(next)}
            />
          </div>
          <div style={{ flex: "1 1 auto", minWidth: 0 }}>
            <Select<string>
              value={modelOverride ?? ""}
              ariaLabel={t("assistant.label.model")}
              options={modelOptions}
              onChange={(next) => setModelOverride(chosen, next || null)}
            />
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 4,
          }}
        >
          <span
            data-testid="assistant-command-count"
            title={t("assistant.badge.commands", { count: String(proposableCount) })}
            style={{
              fontSize: 10,
              padding: "1px 5px",
              borderRadius: 3,
              border: "1px solid var(--border)",
              color: "var(--text-dim)",
              whiteSpace: "nowrap",
            }}
          >
            {t("assistant.badge.commandsShort", { count: String(proposableCount) })}
          </span>
          <div style={{ display: "flex", gap: 2 }} role="tablist" aria-label={t("assistant.skills.toggle")}>
            {(
              [
                { id: "skills", labelKey: "assistant.skills.heading" as const },
                { id: "brief", labelKey: "assistant.tab.brief" as const },
                { id: "config", labelKey: "assistant.tab.config" as const },
              ] as const
            ).map((tab) => {
              const active = drawerTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  className="btn"
                  data-testid={`assistant-tab-${tab.id}`}
                  aria-pressed={active}
                  onClick={() => setDrawerTab((cur) => (cur === tab.id ? null : tab.id))}
                  style={{
                    fontSize: 10,
                    padding: "2px 6px",
                    ...(active
                      ? {
                          borderColor: "var(--accent)",
                          color: "var(--accent)",
                          background: "color-mix(in srgb, var(--accent) 14%, transparent)",
                        }
                      : {}),
                  }}
                >
                  {t(tab.labelKey)}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Expandable Segmented Drawer: Skills | Brief | Config */}
      {drawerTab === "skills" && (
        <div
          data-testid="assistant-drawer-skills"
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 6,
            padding: 6,
            borderBottom: "1px solid var(--border)",
            background: "var(--bg)",
          }}
        >
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
            {skills.map((skill) => (
              <div
                key={skill.id}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  border: "1px solid var(--border)",
                  borderRadius: 3,
                  overflow: "hidden",
                }}
              >
                <button
                  type="button"
                  title={skill.description || skill.prompt}
                  data-testid={`assistant-skill-${skill.id}`}
                  onClick={() => {
                    setAskDraft(drawing, skill.prompt);
                    inputRef.current?.focus();
                  }}
                  style={{
                    border: "none",
                    background: "var(--bg-panel)",
                    color: "var(--text)",
                    fontSize: 10.5,
                    padding: "2px 6px",
                    cursor: "pointer",
                  }}
                >
                  {skill.name}
                </button>
                <button
                  type="button"
                  title={t("assistant.skill.run")}
                  aria-label={t("assistant.skill.run")}
                  disabled={!ready || awaitingDecision}
                  onClick={() => askPrompt(skill.prompt)}
                  style={{
                    border: "none",
                    borderLeft: "1px solid var(--border)",
                    background: "var(--bg-panel)",
                    color: ready ? "var(--accent)" : "var(--text-dim)",
                    fontSize: 9.5,
                    padding: "2px 5px",
                    cursor: ready ? "pointer" : "default",
                  }}
                >
                  ▶
                </button>
                {!skill.builtIn && (
                  <button
                    type="button"
                    aria-label={t("assistant.skills.delete")}
                    onClick={() => {
                      if (deleteCustomSkill(skill.id)) bumpSkills();
                    }}
                    style={{
                      border: "none",
                      borderLeft: "1px solid var(--border)",
                      background: "var(--bg-panel)",
                      color: "var(--text-dim)",
                      fontSize: 10,
                      padding: "2px 4px",
                      cursor: "pointer",
                    }}
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
          </div>
          <div style={{ display: "flex", gap: 4 }}>
            <input
              type="text"
              value={newSkillName}
              placeholder={t("assistant.skills.saveNamePlaceholder")}
              onChange={(e) => setNewSkillName(e.target.value)}
              style={{ ...subInputStyle, flex: 1 }}
            />
            <button
              type="button"
              className="btn"
              style={{ fontSize: 10, padding: "2px 6px", whiteSpace: "nowrap" }}
              disabled={!newSkillName.trim() || !thread.draft.trim()}
              onClick={handleSaveSkill}
            >
              {t("assistant.skills.save")}
            </button>
          </div>
          <div style={{ display: "flex", gap: 4 }}>
            <button
              type="button"
              className="btn"
              style={{ fontSize: 10, padding: "2px 6px" }}
              onClick={handleExportSkills}
            >
              {t("assistant.skills.export")}
            </button>
            <button
              type="button"
              className="btn"
              style={{ fontSize: 10, padding: "2px 6px" }}
              onClick={() => skillImportRef.current?.click()}
            >
              {t("assistant.skills.import")}
            </button>
            <input
              ref={skillImportRef}
              type="file"
              accept=".json,.amskill.json,application/json"
              style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleImportSkills(f).catch(() => {});
                e.target.value = "";
              }}
            />
          </div>
        </div>
      )}

      {drawerTab === "brief" && (
        <div
          data-testid="assistant-drawer-brief"
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 4,
            padding: 6,
            borderBottom: "1px solid var(--border)",
            background: "var(--bg)",
          }}
        >
          <div style={{ fontSize: 10.5, fontWeight: 600, color: "var(--text-dim)" }}>
            {t("assistant.brief.heading")}
          </div>
          <textarea
            data-testid="assistant-project-brief"
            rows={4}
            value={brief}
            placeholder={t("assistant.brief.placeholder")}
            onChange={(e) => {
              setBrief(e.target.value);
              setProjectBrief(drawing.id, e.target.value);
            }}
            style={{ ...subInputStyle, resize: "vertical" }}
          />
        </div>
      )}

      {drawerTab === "config" && (
        <div
          data-testid="assistant-drawer-config"
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 6,
            padding: 6,
            borderBottom: "1px solid var(--border)",
            background: "var(--bg)",
          }}
        >
          <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 10.5, color: "var(--text-dim)" }}>
            <span>{t("assistant.label.modelOverride")}</span>
            <input
              type="text"
              value={modelDraft}
              placeholder={t("assistant.label.modelOverridePlaceholder")}
              onChange={(e) => {
                setModelDraft(e.target.value);
                setModelOverride(chosen, e.target.value || null);
              }}
              style={subInputStyle}
            />
          </label>
          {supportsBaseUrl && (
            <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 10.5, color: "var(--text-dim)" }}>
              <span>{t("assistant.label.baseUrl")}</span>
              <input
                type="text"
                value={baseUrlDraft}
                placeholder={t("assistant.label.baseUrlPlaceholder")}
                onChange={(e) => {
                  const val = e.target.value;
                  setBaseUrlDraft(val);
                  if (!val.trim()) {
                    setCustomBaseUrl(baseUrlKey, null);
                    setPanelNotice(null);
                  } else if (setCustomBaseUrl(baseUrlKey, val)) {
                    setPanelNotice(null);
                  } else {
                    setPanelNotice(t("assistant.label.baseUrlInvalid"));
                  }
                }}
                style={subInputStyle}
              />
            </label>
          )}
          {chosenDef?.leavesTheMachine && (
            <label
              className="palette-row"
              title={t("assistant.hint.cloudConsent")}
              style={{ fontSize: 11, gap: 6 }}
            >
              <input
                type="checkbox"
                checked={consented}
                onChange={(e) => drawing.setAiCloudConsent(e.target.checked)}
              />
              <span>{t("assistant.label.cloudConsent")}</span>
            </label>
          )}
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <button
              type="button"
              className="btn"
              data-testid="assistant-test-connection"
              disabled={testingConn}
              onClick={() => void handleTestConnection().catch(() => {})}
              style={{ fontSize: 10.5, padding: "2px 8px" }}
            >
              {testingConn ? t("assistant.button.testing") : t("assistant.button.testConnection")}
            </button>
            {connResult && (
              <span style={{ fontSize: 10, color: "var(--text-dim)", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>
                {connResult}
              </span>
            )}
          </div>
          {!isLocalProvider && hasKey(chosen) === false && (
            <div style={{ fontSize: 10, color: "#f59e0b" }}>
              {t("assistant.status.needsKey", { provider: chosen })}
            </div>
          )}
        </div>
      )}

      {/* Compact single active-provider status callout */}
      {activeStatus && !ready && (
        <div
          style={{
            margin: 6,
            marginBottom: 2,
            padding: "5px 7px",
            borderRadius: 4,
            border: "1px solid color-mix(in srgb, #f59e0b 45%, var(--border))",
            background: "rgba(245, 158, 11, 0.08)",
            fontSize: 10.5,
            lineHeight: 1.35,
            color: "var(--text)",
          }}
        >
          {statusMessage(activeStatus)}
          {statuses && statuses.length > 1 && (
            <details style={{ marginTop: 4 }}>
              <summary style={{ cursor: "pointer", fontSize: 10, color: "var(--text-dim)" }}>
                {t("assistant.status.allProviders", { count: String(statuses.length) })}
              </summary>
              <ul style={{ margin: "4px 0 0", paddingLeft: 14, fontSize: 10, color: "var(--text-dim)" }}>
                {statuses.map((row, i) => (
                  <li key={i} className={row.status.kind === "not-built" ? "is-muted" : undefined}>
                    {statusMessage(row.status)}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      {panelNotice && (
        <div
          style={{
            margin: "2px 6px",
            padding: "3px 6px",
            borderRadius: 3,
            fontSize: 10.5,
            color: "var(--accent)",
            background: "color-mix(in srgb, var(--accent) 10%, transparent)",
          }}
        >
          {panelNotice}
        </div>
      )}

      {/* Conversation thread */}
      <ul
        className="palette-list"
        style={{
          flex: "1 1 auto",
          minHeight: 0,
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: 6,
          padding: 6,
          margin: 0,
          listStyle: "none",
        }}
      >
        {thread.lines.map((l, i) => {
          const resp = thread.responses[i];
          return (
            <li
              key={i}
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 4,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  justifyContent: "space-between",
                  gap: 6,
                  padding: "4px 7px",
                  borderRadius: 4,
                  borderLeft: `2px solid ${l.sent ? "var(--accent)" : "#f59e0b"}`,
                  background: "var(--bg-panel)",
                  fontSize: 11,
                  lineHeight: 1.35,
                }}
              >
                <span style={{ minWidth: 0, overflowWrap: "anywhere", flex: 1 }}>
                  {l.sent
                    ? t("assistant.thread.asked", { question: l.question })
                    : t("assistant.thread.notSent", { question: l.question })}
                </span>
                <span style={{ display: "inline-flex", gap: 2, flexShrink: 0 }}>
                  <button
                    type="button"
                    aria-label={t("assistant.button.copyPrompt")}
                    title={t("assistant.button.copyPrompt")}
                    onClick={() => {
                      setAskDraft(drawing, l.question);
                      inputRef.current?.focus();
                    }}
                    style={{
                      border: "none",
                      background: "transparent",
                      color: "var(--text-dim)",
                      cursor: "pointer",
                      padding: "0 2px",
                      fontSize: 10.5,
                    }}
                  >
                    ⧉
                  </button>
                  <button
                    type="button"
                    aria-label={t("assistant.button.rerunPrompt")}
                    title={t("assistant.button.rerunPrompt")}
                    disabled={!ready || awaitingDecision}
                    onClick={() => askPrompt(l.question)}
                    style={{
                      border: "none",
                      background: "transparent",
                      color: "var(--text-dim)",
                      cursor: ready && !awaitingDecision ? "pointer" : "default",
                      padding: "0 2px",
                      fontSize: 10.5,
                    }}
                  >
                    ↻
                  </button>
                </span>
              </div>
              {resp && (
                <div
                  style={{
                    padding: "5px 7px",
                    borderRadius: 4,
                    border: "1px solid var(--border)",
                    background: "var(--bg)",
                    fontSize: 10.5,
                    display: "flex",
                    flexDirection: "column",
                    gap: 4,
                  }}
                >
                  {resp.note && (
                    <div style={{ color: "var(--text)", lineHeight: 1.35 }}>
                      {t("assistant.echo.note", { provider: resp.provider, note: resp.note })}
                    </div>
                  )}
                  {resp.commands.length > 0 && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 3 }}>
                      {resp.commands.map((cid, ci) => {
                        const c = effectChipColor(cid);
                        return (
                          <code
                            key={ci}
                            style={{
                              fontSize: 9.5,
                              padding: "1px 4px",
                              borderRadius: 3,
                              border: `1px solid ${c.border}`,
                              color: c.text,
                              background: c.bg,
                            }}
                          >
                            {cid}
                          </code>
                        );
                      })}
                    </div>
                  )}
                  {resp.outputs.length > 0 && (
                    <details>
                      <summary style={{ cursor: "pointer", fontSize: 10, color: "var(--text-dim)" }}>
                        {t("assistant.response.outputs", { count: String(resp.outputs.length) })}
                      </summary>
                      <pre
                        style={{
                          margin: "3px 0 0",
                          fontSize: 10,
                          whiteSpace: "pre-wrap",
                          maxHeight: 120,
                          overflow: "auto",
                          color: "var(--text-dim)",
                        }}
                      >
                        {resp.outputs.join("\n")}
                      </pre>
                    </details>
                  )}
                  <div style={{ display: "flex", gap: 4 }}>
                    <button
                      type="button"
                      className="btn"
                      disabled={!ready || awaitingDecision}
                      onClick={() => askPrompt(l.question)}
                      style={{ fontSize: 9.5, padding: "1px 5px" }}
                    >
                      {t("assistant.button.retry")}
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        setAskDraft(drawing, l.question);
                        inputRef.current?.focus();
                      }}
                      style={{ fontSize: 9.5, padding: "1px 5px" }}
                    >
                      {t("assistant.button.refine")}
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {/* Decision Callout Cards */}
      {awaitingConfirm && (
        <div
          data-testid="assistant-confirm-card"
          style={{
            margin: 6,
            padding: 7,
            borderRadius: 4,
            border: "1px solid #f59e0b",
            background: "rgba(245, 158, 11, 0.10)",
            display: "flex",
            flexDirection: "column",
            gap: 5,
            fontSize: 11,
          }}
        >
          <div>{pending?.prompt}</div>
          <div style={{ display: "flex", gap: 4 }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => answerPreFlight(ACCEPT_KEYWORD)}
            >
              {t("assistant.button.run")}
            </button>
            <button type="button" className="btn" onClick={() => answerPreFlight(REJECT_KEYWORD)}>
              {t("assistant.button.cancel")}
            </button>
          </div>
        </div>
      )}

      {awaitingAccept && (
        <div
          style={{
            margin: 6,
            padding: 7,
            borderRadius: 4,
            border: "1px solid #22c55e",
            background: "rgba(34, 197, 94, 0.10)",
            display: "flex",
            flexDirection: "column",
            gap: 5,
            fontSize: 11,
          }}
        >
          <div>{pending?.prompt}</div>
          <div style={{ fontSize: 10, color: "var(--text-dim)" }}>
            {t("assistant.accept.highlightHint")}
          </div>
          {thread.pendingDiff && (
            <details
              data-testid="assistant-diff-card"
              open
              style={{
                border: "1px solid var(--border)",
                borderRadius: 3,
                padding: "4px 6px",
                background: "var(--bg)",
                fontSize: 10,
              }}
            >
              <summary style={{ cursor: "pointer", color: "var(--text)" }}>
                {t("assistant.diff.summary", {
                  created: String(thread.pendingDiff.createdCount),
                  modified: String(thread.pendingDiff.modifiedCount),
                })}
              </summary>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 3, marginTop: 4 }}>
                {thread.pendingDiff.layers.map((ly) => (
                  <span
                    key={ly.name}
                    style={{
                      padding: "1px 5px",
                      borderRadius: 3,
                      background: "var(--bg-panel)",
                      border: "1px solid var(--border)",
                      color: "var(--text-dim)",
                    }}
                  >
                    {`${ly.name}: ${ly.count}`}
                  </span>
                ))}
              </div>
            </details>
          )}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
            <button type="button" className="btn btn-primary" onClick={() => answer(ACCEPT_KEYWORD)}>
              {t("assistant.button.keep")}
            </button>
            <button type="button" className="btn" onClick={() => answer(REJECT_KEYWORD)}>
              {t("assistant.button.discard")}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                const prev = lastSentQuestion();
                answer(REJECT_KEYWORD);
                if (prev) setAskDraft(drawing, prev);
                inputRef.current?.focus();
              }}
            >
              {t("assistant.button.discardRefine")}
            </button>
            <button
              type="button"
              className="btn"
              data-testid="assistant-visual-check"
              onClick={() => {
                const snap = captureLargestViewportAttachment();
                if (snap) addAttachment(drawing, snap);
                answer(REJECT_KEYWORD);
                setAskDraft(drawing, t("assistant.visualCheck.prompt"));
                inputRef.current?.focus();
              }}
            >
              {t("assistant.button.visualCheck")}
            </button>
          </div>
        </div>
      )}

      {/* Composer Footer */}
      <div className="palette-foot" style={{ display: "flex", flexDirection: "column", gap: 5 }}>
        {thread.progress && (
          <div
            data-testid="assistant-progress-pill"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              alignSelf: "flex-start",
              padding: "2px 7px",
              borderRadius: 999,
              border: "1px solid var(--accent)",
              background: "color-mix(in srgb, var(--accent) 14%, transparent)",
              color: "var(--accent)",
              fontSize: 10,
              fontWeight: 600,
            }}
          >
            <span>
              {t("assistant.progress.label", {
                round: String(thread.progress.round),
                max: String(thread.progress.maxRounds),
                phase: thread.progress.phase,
              })}
            </span>
          </div>
        )}
        {thread.attachments.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
            {thread.attachments.map((att) => (
              <div
                key={att.id}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  fontSize: 10,
                  padding: "2px 4px",
                  border: "1px solid var(--border)",
                  borderRadius: 3,
                  background: "var(--bg-panel)",
                }}
              >
                <img
                  src={`data:${att.mimeType};base64,${att.base64}`}
                  alt={att.name}
                  style={{ width: 20, height: 20, objectFit: "cover", borderRadius: 2 }}
                />
                <span style={{ maxWidth: 110, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {att.name}
                </span>
                <button
                  type="button"
                  aria-label={t("assistant.attach.remove")}
                  onClick={() => removeAttachment(drawing, att.id)}
                  style={{
                    border: "none",
                    background: "transparent",
                    color: "var(--text-dim)",
                    cursor: "pointer",
                    padding: 0,
                  }}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
        <div style={{ display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn"
            style={iconBtnStyle}
            data-testid="assistant-attach-image"
            onClick={() => fileRef.current?.click()}
          >
            <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M13 7.5 7.5 13a3.5 3.5 0 0 1-5-5l6-6a2.3 2.3 0 0 1 3.3 3.3l-6 6a1.1 1.1 0 1 1-1.6-1.6L9.5 4.4" />
            </svg>
            {t("assistant.attach.image")}
          </button>
          <button
            type="button"
            className="btn"
            style={iconBtnStyle}
            data-testid="assistant-capture-viewport"
            onClick={handleCaptureViewport}
          >
            <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
              <rect x="2" y="4" width="12" height="9" rx="1.5" />
              <circle cx="8" cy="8.5" r="2.2" />
            </svg>
            {t("assistant.attach.viewport")}
          </button>
          {speechAvailable && (
            <button
              type="button"
              className="btn"
              style={{
                ...iconBtnStyle,
                ...(listening ? { borderColor: "var(--accent)", color: "var(--accent)" } : {}),
              }}
              data-testid="assistant-voice-toggle"
              onClick={toggleVoice}
            >
              <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
                <rect x="5.5" y="2" width="5" height="8" rx="2.5" />
                <path d="M3 8a5 5 0 0 0 10 0M8 13v2" />
              </svg>
              {listening ? t("assistant.voice.stop") : t("assistant.voice.start")}
            </button>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,application/pdf,.pdf"
            multiple
            style={{ display: "none" }}
            onChange={(e) => {
              if (e.target.files?.length) {
                void attachFiles(e.target.files).catch(() => {});
              }
              e.target.value = "";
            }}
          />
        </div>
        <div style={{ display: "flex", gap: 4 }}>
          <input
            ref={inputRef}
            className="field"
            style={{ minWidth: 0, fontSize: 11, padding: "3px 6px" }}
            value={thread.draft}
            placeholder={t("assistant.prompt.question")}
            disabled={!ready || awaitingDecision}
            onChange={(e) => {
              setHistoryIdx(-1);
              setAskDraft(drawing, e.target.value);
            }}
            onPaste={(e) => {
              const imgs = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
              if (imgs.length > 0) {
                e.preventDefault();
                void attachFiles(imgs).catch(() => {});
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                setHistoryIdx(-1);
                ask();
                return;
              }
              const sent = thread.lines.filter((l) => l.sent).map((l) => l.question);
              if (e.key === "ArrowUp" && sent.length > 0) {
                e.preventDefault();
                const next = Math.min(sent.length - 1, historyIdx + 1);
                setHistoryIdx(next);
                setAskDraft(drawing, sent[sent.length - 1 - next]!);
              } else if (e.key === "ArrowDown" && historyIdx >= 0) {
                e.preventDefault();
                const next = historyIdx - 1;
                setHistoryIdx(next);
                setAskDraft(drawing, next >= 0 ? sent[sent.length - 1 - next]! : "");
              }
            }}
          />
          <button
            type="button"
            className="btn btn-primary"
            data-testid="assistant-send"
            disabled={!ready || awaitingDecision || !thread.draft.trim()}
            onClick={ask}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              fontSize: 10.5,
              padding: "2px 8px",
              flex: "0 0 auto",
            }}
          >
            <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M14 2 7 9M14 2l-4 12-3-5-5-3 12-4Z" />
            </svg>
            {t("assistant.button.send")}
          </button>
        </div>
      </div>
    </div>
  );
}
