import { useEffect, useRef, useState } from "react";
import { t } from "../../i18n/t";
import {
  buildOrbitTimelineClip,
  buildSectionPeelClip,
  buildSunStudyClip,
  sampleTimelineAt,
  type RenderTimelineClip,
  type TimelineCameraPose,
} from "../../engine/render3d/renderTimeline";
import { getLightingState, updateLightingState } from "../../engine/render3d/lightingRig";

const BAR_STYLE: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  borderTop: "1px solid var(--border)",
  background: "var(--bg-panel)",
  flex: "0 0 auto",
};

const ROW_STYLE: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: 6,
  padding: "5px 10px",
  fontSize: 11,
};

const BTN_STYLE: React.CSSProperties = {
  padding: "2px 7px",
  borderRadius: 3,
  border: "1px solid var(--border)",
  background: "transparent",
  color: "var(--text)",
  font: "inherit",
  cursor: "pointer",
};

const BTN_ACTIVE_STYLE: React.CSSProperties = {
  ...BTN_STYLE,
  border: "1px solid var(--accent)",
  background: "color-mix(in srgb, var(--accent) 18%, transparent)",
  color: "var(--accent)",
};

const DEFAULT_POSE: TimelineCameraPose = {
  position: { x: 12000, y: -12000, z: 8000 },
  target: { x: 0, y: 0, z: 1500 },
  fov: 45,
};

export function RenderTimelineBar() {
  const [open, setOpen] = useState(false);
  const [clip, setClip] = useState<RenderTimelineClip>(() => buildSunStudyClip(DEFAULT_POSE, 6, 24));
  const [timeSec, setTimeSec] = useState(0);
  const timeRef = useRef(0);
  const [playing, setPlaying] = useState(false);
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number>(0);

  const applySample = (targetClip: RenderTimelineClip, sec: number) => {
    const sample = sampleTimelineAt(targetClip, sec);
    if (!sample) return;
    const patch = {
      ...(sample.sunAzimuthDeg != null ? { sunAzimuth: Math.round(sample.sunAzimuthDeg) } : {}),
      ...(sample.sunElevationDeg != null ? { sunElevation: Math.round(sample.sunElevationDeg) } : {}),
      ...(sample.sectionMaxZ != null
        ? { sectionBox: { enabled: true, maxZ: sample.sectionMaxZ, showCaps: true } }
        : {}),
    };
    if (Object.keys(patch).length > 0) {
      updateLightingState(patch);
    }
  };

  useEffect(() => {
    if (!playing) {
      if (rafRef.current != null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }
    lastTsRef.current = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTsRef.current) / 1000);
      lastTsRef.current = now;
      const next = timeRef.current + dt;
      const wrapped = next >= clip.durationSec ? 0 : next;
      timeRef.current = wrapped;
      setTimeSec(wrapped);
      applySample(clip, wrapped);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current != null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [playing, clip]);

  const selectPreset = (kind: "sunStudy" | "sectionPeel" | "orbit") => {
    setPlaying(false);
    const next =
      kind === "sunStudy"
        ? buildSunStudyClip(DEFAULT_POSE, 6, 24)
        : kind === "sectionPeel"
          ? buildSectionPeelClip(DEFAULT_POSE, 6, 24)
          : buildOrbitTimelineClip(DEFAULT_POSE, 8, 24);
    setClip(next);
    timeRef.current = 0;
    setTimeSec(0);
    applySample(next, 0);
  };

  const addKeyframeAtCurrent = () => {
    const rig = getLightingState();
    const nextKf = {
      id: `kf-${Date.now()}`,
      timeSec: Math.round(timeSec * 10) / 10,
      camera: DEFAULT_POSE,
      sunAzimuthDeg: rig.sunAzimuth,
      sunElevationDeg: rig.sunElevation,
      ...(rig.sectionBox.enabled ? { sectionMaxZ: rig.sectionBox.maxZ } : {}),
    };
    setClip((prev) => ({
      ...prev,
      preset: "custom",
      keyframes: [...prev.keyframes.filter((k) => Math.abs(k.timeSec - nextKf.timeSec) > 0.08), nextKf].sort(
        (a, b) => a.timeSec - b.timeSec,
      ),
    }));
  };

  const timeLabel = [timeSec.toFixed(1) + "s", clip.durationSec.toFixed(0) + "s"].join(" / ");

  return (
    <div data-testid="render-timeline-bar" style={BAR_STYLE}>
      <div style={ROW_STYLE}>
        <button
          type="button"
          data-testid="render-timeline-toggle"
          onClick={() => setOpen((v) => !v)}
          style={open ? BTN_ACTIVE_STYLE : BTN_STYLE}
        >
          {t("renderStudio.timeline.title")}
        </button>
        {open && (
          <>
            <button
              type="button"
              data-testid="render-timeline-play"
              onClick={() => setPlaying((p) => !p)}
              style={playing ? BTN_ACTIVE_STYLE : BTN_STYLE}
            >
              {playing ? t("renderStudio.timeline.pause") : t("renderStudio.timeline.play")}
            </button>
            <button
              type="button"
              onClick={() => selectPreset("sunStudy")}
              style={clip.preset === "sunStudy" ? BTN_ACTIVE_STYLE : BTN_STYLE}
            >
              {t("renderStudio.timeline.sunStudy")}
            </button>
            <button
              type="button"
              onClick={() => selectPreset("sectionPeel")}
              style={clip.preset === "sectionPeel" ? BTN_ACTIVE_STYLE : BTN_STYLE}
            >
              {t("renderStudio.timeline.sectionPeel")}
            </button>
            <button
              type="button"
              onClick={() => selectPreset("orbit")}
              style={clip.preset === "orbit" ? BTN_ACTIVE_STYLE : BTN_STYLE}
            >
              {t("renderStudio.timeline.orbit")}
            </button>
            <button type="button" onClick={addKeyframeAtCurrent} style={BTN_STYLE}>
              {t("renderStudio.timeline.addKey")}
            </button>
            <input
              type="range"
              aria-label={t("renderStudio.timeline.scrub")}
              min={0}
              max={clip.durationSec}
              step={0.1}
              value={timeSec}
              onChange={(e) => {
                const v = Number(e.target.value);
                setPlaying(false);
                timeRef.current = v;
                setTimeSec(v);
                applySample(clip, v);
              }}
              style={{ flex: 1, minWidth: 120, accentColor: "var(--accent)" }}
            />
            <span style={{ color: "var(--text-dim)", fontVariantNumeric: "tabular-nums" }}>
              {timeLabel}
            </span>
          </>
        )}
      </div>
    </div>
  );
}
