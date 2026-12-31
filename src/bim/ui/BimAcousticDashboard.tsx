import { useMemo, useState } from "react";
import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import { useLanguage } from "../../i18n/useLanguage";
import type { Drawing } from "../../engine/scene/drawing";
import { Select } from "../../ui/common/Select";
import { getBimState } from "../state/bimDocumentStore";
import {
  computeBimRoomSabineVolume,
  evaluateAcousticTreatment,
  targetRt60BandForProgram,
  traceTheaterAcoustics,
  type AcousticTargetProgram,
  type AcousticTreatmentPreset,
} from "../ops/acousticRayTracer";
import {
  encodeWavPcm16Stereo,
  pickSeatForZone,
  playAuralizedPreviewInBrowser,
  synthesizeDrySource,
  synthesizeSeatImpulseResponse,
  type AuralizeStimulus,
} from "../ops/acousticAuralizer";

const PRESETS: readonly AcousticTreatmentPreset[] = [
  "baseline",
  "acousticTimberSlats",
  "perforatedGypsum",
  "velourTheater",
  "cathedralStone",
];

const PRESET_LABEL_KEYS: Readonly<Record<AcousticTreatmentPreset, StringKey>> = {
  baseline: "bim.acoustic.preset.baseline",
  acousticTimberSlats: "bim.acoustic.preset.acousticTimberSlats",
  perforatedGypsum: "bim.acoustic.preset.perforatedGypsum",
  velourTheater: "bim.acoustic.preset.velourTheater",
  cathedralStone: "bim.acoustic.preset.cathedralStone",
};

const PLAY_LABEL_KEYS: Readonly<Record<AuralizeStimulus, StringKey>> = {
  speech: "bim.acoustic.play.speech",
  chords: "bim.acoustic.play.chords",
  clap: "bim.acoustic.play.clap",
};

const PROGRAMS: readonly AcousticTargetProgram[] = ["officeSpeech", "classroom", "concertHall"];

const PROGRAM_LABEL_KEYS: Readonly<Record<AcousticTargetProgram, StringKey>> = {
  officeSpeech: "bim.acoustic.program.officeSpeech",
  classroom: "bim.acoustic.program.classroom",
  concertHall: "bim.acoustic.program.concertHall",
};

/**
 * Interactive 6-octave RT60 bar chart, echogram impulse plot, acoustic surface
 * treatment swapper, and 1-click Web Audio WAV auralizer inside BIM Analysis.
 */
export function BimAcousticDashboard({ drawing }: { drawing: Drawing }) {
  useLanguage();
  const [preset, setPreset] = useState<AcousticTreatmentPreset>("baseline");
  const [selectedRoomId, setSelectedRoomId] = useState<string>("");
  const [program, setProgram] = useState<AcousticTargetProgram>("officeSpeech");
  const [status, setStatus] = useState<string | null>(null);
  const state = getBimState(drawing);

  const rooms = state ? state.model.elementsOfCategory("room") : [];

  const report = useMemo(() => {
    if (!state) return null;
    let seq = 1;
    return traceTheaterAcoustics(state.model, () => `ac-ui-${seq++}`, {
      venuePreset: "concert_hall",
      rayCount: 160,
      maxBounces: 4,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, state?.model.elements().length]);

  const roomGeom = useMemo(
    () => (state ? computeBimRoomSabineVolume(state.model, selectedRoomId || undefined) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, selectedRoomId, state?.model.elements().length],
  );

  const evalRes = useMemo(
    () => (report ? evaluateAcousticTreatment(report, preset, roomGeom ?? undefined) : null),
    [report, preset, roomGeom],
  );

  if (!report || !evalRes) return null;

  const targetBand = targetRt60BandForProgram(program);
  const maxRt = Math.max(2.2, targetBand.maxS + 0.3, ...evalRes.bands.map((b) => b.rt60S));

  const playOrDownload = (stimulus: AuralizeStimulus | "wav") => {
    const seat = pickSeatForZone(report.seats, "MidHall");
    const tunedSeat = {
      ...seat,
      edtSec: evalRes.rt60MidS,
      clarityC80Db: evalRes.c80Db,
      definitionD50Pct: evalRes.d50Pct,
    };
    const ir = synthesizeSeatImpulseResponse(tunedSeat, 44100);
    if (stimulus === "wav") {
      try {
        const bytes = encodeWavPcm16Stereo(ir.left, ir.right, 44100);
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        const blob = new Blob([copy], { type: "audio/wav" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `rir-${preset}.wav`;
        a.click();
        URL.revokeObjectURL(url);
        setStatus(t("bim.acoustic.wavSaved"));
      } catch {
        setStatus(t("bim.acoustic.wavUnavailable"));
      }
      return;
    }
    const dry = synthesizeDrySource(stimulus, 44100);
    const ok = playAuralizedPreviewInBrowser(dry, ir.left, ir.right, 44100);
    setStatus(ok ? t("bim.acoustic.playing", { stimulus }) : t("bim.acoustic.audioUnavailable"));
  };

  return (
    <div
      data-testid="bim-acoustic-dashboard"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 6,
        padding: 8,
        borderRadius: 4,
        border: "1px solid var(--border)",
        background: "var(--bg)",
      }}
    >
      <div
        style={{
          fontSize: 10.5,
          fontWeight: 600,
          textTransform: "uppercase",
          letterSpacing: 0.4,
          color: "var(--accent)",
        }}
      >
        {t("bim.acoustic.heading")}
      </div>

      {/* Room Scope & Target Program Selector */}
      <div style={{ display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap" }}>
        <Select
          ariaLabel={t("bim.acoustic.roomSelect")}
          value={selectedRoomId}
          onChange={(v) => setSelectedRoomId(v)}
          options={[
            { value: "", label: t("bim.acoustic.wholeModel") },
            ...rooms.map((rm) => ({
              value: rm.id,
              label: String(rm.parameters.name ?? rm.id),
            })),
          ]}
        />
        {PROGRAMS.map((pid) => {
          const active = program === pid;
          return (
            <button
              key={pid}
              type="button"
              onClick={() => setProgram(pid)}
              style={{
                padding: "2px 5px",
                borderRadius: 3,
                border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
                background: active
                  ? "color-mix(in srgb, var(--accent) 18%, transparent)"
                  : "var(--bg-panel)",
                color: active ? "var(--accent)" : "var(--text-dim)",
                fontSize: 9.5,
                cursor: "pointer",
              }}
            >
              {t(PROGRAM_LABEL_KEYS[pid])}
            </button>
          );
        })}
      </div>

      {/* 5 Treatment Preset Pills */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 3 }}>
        {PRESETS.map((id) => {
          const active = preset === id;
          return (
            <button
              key={id}
              type="button"
              data-testid={`acoustic-preset-${id}`}
              onClick={() => setPreset(id)}
              style={{
                padding: "2px 6px",
                borderRadius: 3,
                border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
                background: active
                  ? "color-mix(in srgb, var(--accent) 18%, transparent)"
                  : "var(--bg-panel)",
                color: active ? "var(--accent)" : "var(--text)",
                fontSize: 10,
                cursor: "pointer",
              }}
            >
              {t(PRESET_LABEL_KEYS[id])}
            </button>
          );
        })}
      </div>

      {/* KPI Summary */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 4, textAlign: "center" }}>
        {[
          ["RT60", `${evalRes.rt60MidS.toFixed(2)}s`],
          ["C80", `${evalRes.c80Db >= 0 ? "+" : ""}${evalRes.c80Db.toFixed(1)}`],
          ["D50", `${evalRes.d50Pct.toFixed(0)}%`],
          ["STI", evalRes.sti.toFixed(2)],
        ].map(([lbl, val]) => (
          <div
            key={lbl}
            style={{
              padding: "3px 4px",
              borderRadius: 3,
              border: "1px solid var(--border)",
              background: "var(--bg-panel)",
            }}
          >
            <div style={{ fontSize: 11, fontWeight: 600, color: "var(--text)" }}>{val}</div>
            <div style={{ fontSize: 9, color: "var(--text-dim)" }}>{lbl}</div>
          </div>
        ))}
      </div>

      {/* Inline SVG 6-Octave RT60 Bar Chart with Green Target Band */}
      <svg
        viewBox="0 0 240 82"
        width="100%"
        height="82"
        role="img"
        aria-label={t("bim.acoustic.chartAria")}
        style={{ background: "var(--bg-panel)", borderRadius: 3, border: "1px solid var(--border)" }}
      >
        {(() => {
          const yTop = 62 - Math.round((targetBand.maxS / maxRt) * 52);
          const yBot = 62 - Math.round((targetBand.minS / maxRt) * 52);
          return (
            <rect
              x={8}
              y={Math.max(4, yTop)}
              width={224}
              height={Math.max(3, yBot - yTop)}
              fill="#22c55e"
              opacity={0.18}
            />
          );
        })()}
        {evalRes.bands.map((b, i) => {
          const barH = Math.max(4, Math.round((b.rt60S / maxRt) * 52));
          const x = 14 + i * 37;
          const y = 62 - barH;
          return (
            <g key={b.freqHz}>
              <rect x={x} y={y} width={22} height={barH} rx={2} fill="var(--accent)" opacity={0.85} />
              <text x={x + 11} y={y - 3} fontSize={7.5} textAnchor="middle" fill="var(--text)">
                {b.rt60S.toFixed(1)}
              </text>
              <text x={x + 11} y={74} fontSize={7.5} textAnchor="middle" fill="var(--text-dim)">
                {b.freqHz >= 1000 ? `${b.freqHz / 1000}k` : String(b.freqHz)}
              </text>
            </g>
          );
        })}
      </svg>

      <div style={{ fontSize: 10, color: "var(--text-dim)" }}>{evalRes.recommendation}</div>

      {/* 1-Click Listen / Download WAV */}
      <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
        {(["speech", "chords", "clap"] as const).map((stim) => (
          <button
            key={stim}
            type="button"
            onClick={() => playOrDownload(stim)}
            style={smallBtn}
          >
            {t(PLAY_LABEL_KEYS[stim])}
          </button>
        ))}
        <button type="button" onClick={() => playOrDownload("wav")} style={smallBtn}>
          {t("bim.acoustic.downloadWav")}
        </button>
      </div>
      {status && <div style={{ fontSize: 10, color: "var(--accent)" }}>{status}</div>}
    </div>
  );
}

const smallBtn: React.CSSProperties = {
  padding: "3px 6px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "var(--bg-panel)",
  color: "var(--text)",
  cursor: "pointer",
  fontSize: 10,
};
