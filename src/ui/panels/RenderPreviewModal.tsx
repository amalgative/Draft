import { useEffect, useMemo, useRef, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import { packFramesToZip } from "../../engine/render3d/animationExport";
import { useModalFocus } from "../common/modalFocus";
import { ModalPortal } from "../common/ModalPortal";

export interface RenderPreviewFrame {
  readonly label: string;
  readonly bytes: Uint8Array;
  readonly width: number;
  readonly height: number;
}

export interface RenderPreviewModalProps {
  readonly open: boolean;
  readonly frames: readonly RenderPreviewFrame[];
  readonly onClose: () => void;
}

export function RenderPreviewModal({ open, frames, onClose }: RenderPreviewModalProps) {
  useLanguage();
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exportingWebm, setExportingWebm] = useState(false);
  const modalRef = useRef<HTMLDivElement>(null);
  useModalFocus(modalRef, { open });

  useEffect(() => {
    if (open) {
      setIndex(0);
      setPlaying(false);
      setExportNotice(null);
    }
  }, [open, frames.length]);

  useEffect(() => {
    if (!open || !playing || frames.length <= 1) return;
    const timer = window.setInterval(() => {
      setIndex((i) => (i + 1) % frames.length);
    }, 220);
    return () => window.clearInterval(timer);
  }, [open, playing, frames.length]);

  const active = frames[Math.min(index, Math.max(0, frames.length - 1))] ?? null;

  const objectUrl = useMemo(() => {
    if (!open || !active) return null;
    if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return null;
    try {
      const blob = new Blob([new Uint8Array(active.bytes)], { type: "image/png" });
      return URL.createObjectURL(blob);
    } catch {
      return null;
    }
  }, [open, active]);

  useEffect(() => {
    if (!objectUrl) return;
    return () => {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // Ignore revoke errors in constrained environments
      }
    };
  }, [objectUrl]);

  if (!open || !active) return null;

  const handleDownload = () => {
    if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return;
    try {
      const blob = new Blob([new Uint8Array(active.bytes)], { type: "image/png" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const safe = active.label.replace(/[^a-zA-Z0-9_-]+/g, "_");
      a.download = safe + ".png";
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // Ignore in headless/jsdom environments
    }
  };

  const handleDownloadZip = () => {
    if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return;
    try {
      const zip = packFramesToZip(frames);
      const blob = new Blob([new Uint8Array(zip)], { type: "application/zip" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "render-sequence.zip";
      a.click();
      URL.revokeObjectURL(url);
      setExportNotice(t("renderPreview.zipDone", { count: String(frames.length) }));
    } catch {
      setExportNotice(t("renderPreview.exportFailed"));
    }
  };

  const handleExportWebm = async () => {
    if (
      typeof MediaRecorder === "undefined" ||
      typeof HTMLCanvasElement === "undefined" ||
      typeof URL === "undefined" ||
      typeof URL.createObjectURL !== "function"
    ) {
      setExportNotice(t("renderPreview.webmUnsupported"));
      return;
    }
    setExportingWebm(true);
    setExportNotice(null);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = active.width;
      canvas.height = active.height;
      const ctx = canvas.getContext("2d");
      if (!ctx || typeof canvas.captureStream !== "function") {
        setExportNotice(t("renderPreview.webmUnsupported"));
        return;
      }
      const stream = canvas.captureStream(12);
      const recorder = new MediaRecorder(stream, { mimeType: "video/webm" });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      const done = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: "video/webm" }));
      });
      recorder.start();
      for (const frame of frames) {
        const blob = new Blob([new Uint8Array(frame.bytes)], { type: "image/png" });
        const url = URL.createObjectURL(blob);
        try {
          const img = new Image();
          await new Promise<void>((res, rej) => {
            img.onload = () => res();
            img.onerror = () => rej(new Error("img"));
            img.src = url;
          });
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          await new Promise((res) => setTimeout(res, 120));
        } finally {
          URL.revokeObjectURL(url);
        }
      }
      recorder.stop();
      const webm = await done;
      const outUrl = URL.createObjectURL(webm);
      const a = document.createElement("a");
      a.href = outUrl;
      a.download = "render-sequence.webm";
      a.click();
      URL.revokeObjectURL(outUrl);
      setExportNotice(t("renderPreview.webmDone"));
    } catch {
      setExportNotice(t("renderPreview.webmUnsupported"));
    } finally {
      setExportingWebm(false);
    }
  };

  return (
    <ModalPortal onEscape={onClose}>
    <div
      ref={modalRef}
      className="titleblock-modal-backdrop"
      data-testid="render-preview-modal"
      role="dialog"
      aria-modal="true"
      aria-label={t("renderPreview.title")}
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.65)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 820,
          maxWidth: "95vw",
          maxHeight: "92vh",
          overflowY: "auto",
          background: "var(--bg-panel)",
          border: "1px solid var(--border)",
          borderRadius: 6,
          boxShadow: "0 18px 48px rgba(0,0,0,0.5)",
          display: "flex",
          flexDirection: "column",
          gap: 10,
          padding: 14,
          color: "var(--text)",
          fontSize: 12,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <strong style={{ fontSize: 13.5 }}>{t("renderPreview.title")}</strong>
            <span
              data-testid="render-preview-res"
              style={{
                padding: "2px 6px",
                borderRadius: 3,
                border: "1px solid var(--border)",
                background: "var(--bg)",
                color: "var(--text-dim)",
                fontSize: 11,
              }}
            >
              {active.width} × {active.height}
            </span>
            {frames.length > 1 && (
              <span style={{ fontSize: 11, color: "var(--text-dim)" }}>
                {index + 1} / {frames.length}
              </span>
            )}
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {frames.length > 1 && (
              <>
                <button
                  type="button"
                  data-testid="render-preview-play"
                  onClick={() => setPlaying((p) => !p)}
                  style={{
                    ...btnStyle,
                    borderColor: playing ? "var(--accent)" : "var(--border)",
                  }}
                >
                  {playing ? t("renderPreview.pause") : t("renderPreview.play")}
                </button>
                <button
                  type="button"
                  data-testid="render-preview-download-zip"
                  onClick={handleDownloadZip}
                  style={btnStyle}
                >
                  {t("renderPreview.downloadZip")}
                </button>
                <button
                  type="button"
                  data-testid="render-preview-export-webm"
                  disabled={exportingWebm}
                  onClick={() => void handleExportWebm()}
                  style={btnStyle}
                >
                  {t("renderPreview.exportWebm")}
                </button>
              </>
            )}
            <button type="button" onClick={handleDownload} style={btnStyle}>
              {t("renderPreview.download")}
            </button>
            <button type="button" onClick={onClose} style={btnStyle}>
              {t("renderPreview.close")}
            </button>
          </div>
        </div>
        {exportNotice && (
          <div style={{ fontSize: 11, color: "var(--text-dim)" }}>{exportNotice}</div>
        )}

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            minHeight: 260,
            maxHeight: "65vh",
            borderRadius: 4,
            border: "1px solid var(--border)",
            background: "#0d1117",
            overflow: "hidden",
          }}
        >
          {objectUrl ? (
            <img
              src={objectUrl}
              alt={active.label}
              style={{ maxWidth: "100%", maxHeight: "65vh", objectFit: "contain", display: "block" }}
            />
          ) : (
            <div style={{ color: "var(--text-dim)", padding: 16 }}>
              {[active.label, " (", String(active.bytes.byteLength), " B)"].join("")}
            </div>
          )}
        </div>

        {frames.length > 1 && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {frames.map((frame, i) => (
              <button
                key={`${frame.label}:${i}`}
                type="button"
                aria-pressed={i === index}
                onClick={() => setIndex(i)}
                style={{
                  ...btnStyle,
                  padding: "3px 8px",
                  fontSize: 11,
                  borderColor: i === index ? "var(--accent)" : "var(--border)",
                  background: i === index ? "var(--bg-elev)" : "var(--bg)",
                }}
              >
                {`${frame.label}`}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
    </ModalPortal>
  );
}

const btnStyle: React.CSSProperties = {
  padding: "4px 10px",
  borderRadius: 4,
  border: "1px solid var(--border)",
  background: "var(--bg)",
  color: "var(--text)",
  cursor: "pointer",
  fontSize: 11.5,
};
