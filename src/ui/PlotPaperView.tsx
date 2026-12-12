import { useEffect, useRef, useState } from "react";
import { t } from "../i18n/t";
import { Toggle } from "./common/Toggle";
import {
  deviceToPaper,
  paperToDevice,
  zoomAt,
  type PaperArea,
  type PaperPoint,
  type PreviewCamera,
} from "./common/plotCamera";
import { renderFailure } from "./common/plotHost";

/**
 * The plot dialogs' LIVE picture (decided 2026-10-07, all three chosen): it
 * redraws as ANY setting changes with no refresh step, it is EXACTLY what will
 * print, and it is bigger and zoomable.
 *
 * ⚠⚠ **DRAFT'S OWN, beside the portable `ui/common/PlotPreviewSurface`, and
 * deliberately not an edit of it.** That surface is held byte-identical with
 * Redline (`plotDrift.test.ts`), and its contract is the wrong one for "exact":
 * it paints the paper and the stamp ITSELF and asks the host only for the
 * SHEET's pixels. A picture that is the plot file has to come from the file —
 * paper, stamp, margins and all — so this one asks the host for the PAPER.
 * Redline's copy is untouched and keeps working as it did.
 *
 * ⚠ **What the host hands it** is a `fingerprint` (`plotFingerprint`: every
 * input the plot reads, as one string) and a `compose` that turns the current
 * answers into a drawable page — in Draft, the plot's own PDF bytes opened in
 * pdf.js. A new fingerprint is debounced (typing a scale is several changes)
 * and then composed; until the new page is drawn the PREVIOUS picture stays up,
 * so nothing flashes. A `quick` painter, when given, puts a fast canvas
 * rendering up first and the exact one replaces it.
 */

/** How far one wheel notch zooms. */
const WHEEL_STEP = 1.15;

/** What a composed page can be asked for: a region of the paper, at some pixels. */
export type PaperDraw = (
  area: PaperArea,
  widthPx: number,
  heightPx: number,
  signal: AbortSignal,
) => Promise<CanvasImageSource>;

/**
 * The current answers, composed — THREE facts, as `PageRender` has them:
 * a page, a sheet with nothing to plot, or a failure that says which.
 */
export type PaperPicture =
  | {
      readonly kind: "ready";
      readonly draw: PaperDraw;
      readonly close?: () => void;
      /** A sentence shown OVER the picture — "nothing on this sheet" — never instead of it. */
      readonly note?: string;
    }
  | { readonly kind: "empty"; readonly reason: string }
  | { readonly kind: "failed"; readonly reason: string };

/** The last good picture, and the paper region it shows. */
interface Held {
  readonly image: CanvasImageSource;
  readonly area: PaperArea;
  readonly widthPx: number;
  readonly heightPx: number;
  /** False for the quick canvas stand-in, true once the file itself is drawn. */
  readonly exact: boolean;
}

export function PlotPaperView({
  page,
  fingerprint,
  compose,
  quick,
  camera,
  onCamera,
  onResize,
  onFit,
  fitLabel,
  printedScale,
  expanded,
  onExpanded,
  picking = false,
  onPicked,
  pickHint,
  debounceMs = 150,
  surfaceColor = "#2a2a2e",
  inkColor = "#1c1c1e",
  errorColor = "#b3403f",
}: {
  /** The paper, in paper units. ⚠ Its minimum corner is the plot file's origin. */
  page: PaperArea | null;
  /** Everything the plot reads, as one string — `plotFingerprint`. Null: nothing to plot. */
  fingerprint: string | null;
  /** Compose the CURRENT answers. ⚠ Read through a ref; only `fingerprint` triggers it. */
  compose: (signal: AbortSignal) => Promise<PaperPicture>;
  /** A fast stand-in for a region, shown while `compose` runs. ⚠ Read through a ref. */
  quick?: (area: PaperArea, widthPx: number, heightPx: number) => CanvasImageSource | null;
  camera: PreviewCamera | null;
  onCamera: (camera: PreviewCamera) => void;
  /** The box's size in CSS pixels, whenever it changes. The host frames it. */
  onResize: (width: number, height: number) => void;
  onFit: () => void;
  fitLabel: string;
  /**
   * CSS pixels per paper unit at the PRINTED size — what "1:1" zooms to and
   * what the percentage is of. ⚠ A CSS inch is 96 pixels; on a screen whose
   * scaling is set to its true density that is a real inch.
   */
  printedScale: number;
  /** The expand-to-full-window toggle's state; the HOST lays the dialog out. */
  expanded: boolean;
  onExpanded: (next: boolean) => void;
  /** While true, a drag draws a rectangle instead of panning. */
  picking?: boolean;
  /** ⚠ In PAPER units — the host converts to the sheet's own coordinates. */
  onPicked?: (area: PaperArea) => void;
  /** What the bar says while picking. */
  pickHint?: string;
  debounceMs?: number;
  surfaceColor?: string;
  inkColor?: string;
  errorColor?: string;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<{ x: number; y: number } | null>(null);
  const pickRef = useRef<PaperPoint | null>(null);
  const [band, setBand] = useState<PaperArea | null>(null);

  const composeRef = useRef(compose);
  composeRef.current = compose;
  const quickRef = useRef(quick);
  quickRef.current = quick;
  const cameraRef = useRef(camera);
  cameraRef.current = camera;

  /** The last good picture — kept across every re-render so nothing flashes. */
  const heldRef = useRef<Held | null>(null);
  /** The composed page now in force, and the fingerprint it was composed for. */
  const docRef = useRef<{ fingerprint: string; picture: PaperPicture } | null>(null);
  /** Bumped when `docRef` or `heldRef` changes, so the effects below re-run. */
  const [docVersion, setDocVersion] = useState(0);
  const [heldVersion, setHeldVersion] = useState(0);

  const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;

  // The box's size, reported up so the host can frame the page.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const tell = () => onResize(host.clientWidth, host.clientHeight);
    tell();
    const observer = new ResizeObserver(tell);
    observer.observe(host);
    return () => observer.disconnect();
    // ⚠ `onResize` deliberately absent: an inline arrow would rebuild the observer each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * ⚠ The wheel is a NATIVE, non-passive listener. React registers `onWheel`
   * as passive, so its `preventDefault` is ignored and the wheel would also
   * scroll whatever is behind the dialog.
   */
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const wheel = (e: WheelEvent) => {
      const cam = cameraRef.current;
      if (!cam) return;
      e.preventDefault();
      const rect = canvasRef.current?.getBoundingClientRect();
      const at = rect ? { x: e.clientX - rect.left, y: e.clientY - rect.top } : { x: cam.width / 2, y: cam.height / 2 };
      onCameraRef.current(zoomAt(cam, at, e.deltaY < 0 ? WHEEL_STEP : 1 / WHEEL_STEP));
    };
    host.addEventListener("wheel", wheel, { passive: false });
    return () => host.removeEventListener("wheel", wheel);
  }, []);
  const onCameraRef = useRef(onCamera);
  onCameraRef.current = onCamera;

  /**
   * What to ask for: the visible part of the PAPER, at DEVICE resolution.
   *
   * ⚠ Device pixels, not CSS pixels: on a 2× screen a CSS-pixel image is
   * magnified, and every hairline the file draws at one device pixel would be
   * shown at two.
   */
  const want = visiblePaper(camera, page, dpr);
  const wantKey = want
    ? `${round(want.area.min.x)},${round(want.area.min.y)},${round(want.area.max.x)},${round(want.area.max.y)}|${want.widthPx}×${want.heightPx}`
    : null;
  const wantRef = useRef(want);
  wantRef.current = want;

  /** True while the picture on screen is not yet the file for the current answers. */
  const [updating, setUpdating] = useState(false);
  const [problem, setProblem] = useState<{ reason: string; bad: boolean } | null>(null);
  const fingerprintRef = useRef(fingerprint);
  fingerprintRef.current = fingerprint;
  /**
   * True from the moment the debounce has fired for the current answers until
   * their file is drawn: a pan in that window is drawn by the QUICK painter,
   * because the page in force describes answers the drafter has already left.
   */
  const standingInRef = useRef(false);

  /** The quick stand-in for the view as it is NOW. False when there is none. */
  const standIn = (): boolean => {
    const now = wantRef.current;
    const fast = quickRef.current;
    if (!now || !fast) return false;
    try {
      const image = fast(now.area, now.widthPx, now.heightPx);
      if (!image) return false;
      heldRef.current = { image, area: now.area, widthPx: now.widthPx, heightPx: now.heightPx, exact: false };
      setHeldVersion((n) => n + 1);
      return true;
    } catch {
      // ⚠ A stand-in that fails is no picture rather than a wrong one; the
      // file is still on its way.
      return false;
    }
  };

  /**
   * ⚠⚠ **A NEW FINGERPRINT: debounce, stand in, compose, swap.**
   *
   * Debounced so typing `0.25` into a scale is one compose and not four; the
   * FIRST picture is not (nothing is on screen to keep). The previous picture
   * stays up throughout the debounce, then the quick stand-in replaces it, then
   * the file does.
   */
  useEffect(() => {
    standingInRef.current = false;
    if (fingerprint === null) {
      const was = docRef.current;
      if (was?.picture.kind === "ready") was.picture.close?.();
      docRef.current = null;
      setUpdating(false);
      return;
    }
    if (docRef.current?.fingerprint === fingerprint) {
      // ⚠ Back to the answers already composed (a toggle flicked twice inside
      // the debounce): nothing to compose, but the picture may be a stand-in
      // for the answers just left, so it is drawn again from the file.
      setDocVersion((n) => n + 1);
      return;
    }
    setUpdating(true);
    const controller = new AbortController();
    const timer = setTimeout(
      () => {
        standingInRef.current = true;
        standIn();
        void composeRef
          .current(controller.signal)
          .catch((error: unknown): PaperPicture => renderFailure(error, t("plot.previewCouldNotBeDrawn")) as PaperPicture)
          .then((picture) => {
            if (controller.signal.aborted) {
              if (picture.kind === "ready") picture.close?.();
              return;
            }
            const was = docRef.current;
            docRef.current = { fingerprint, picture };
            standingInRef.current = false;
            if (was && was.picture.kind === "ready" && was.picture !== picture) was.picture.close?.();
            setDocVersion((n) => n + 1);
          });
      },
      heldRef.current ? debounceMs : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [fingerprint, debounceMs]);

  /**
   * ⚠ **DRAW the page in force for the view in force** — on a new page, and on
   * every pan and zoom, so a close look is drawn at the resolution it is seen
   * at. A superseded draw is aborted and ignored.
   */
  useEffect(() => {
    if (standingInRef.current) {
      standIn();
      return;
    }
    const doc = docRef.current;
    if (!doc) return;
    const picture = doc.picture;
    if (picture.kind !== "ready") {
      heldRef.current = null;
      setProblem({ reason: picture.reason, bad: picture.kind === "failed" });
      setUpdating(doc.fingerprint !== fingerprintRef.current);
      setHeldVersion((n) => n + 1);
      return;
    }
    setProblem(picture.note ? { reason: picture.note, bad: false } : null);
    const now = wantRef.current;
    if (!now) return;
    const controller = new AbortController();
    void picture
      .draw(now.area, now.widthPx, now.heightPx, controller.signal)
      .then((image) => {
        if (controller.signal.aborted) return;
        heldRef.current = { image, area: now.area, widthPx: now.widthPx, heightPx: now.heightPx, exact: true };
        setUpdating(doc.fingerprint !== fingerprintRef.current);
        setHeldVersion((n) => n + 1);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        const said = renderFailure(error, t("plot.previewCouldNotBeDrawn"));
        setProblem({ reason: said.kind === "failed" ? said.reason : t("plot.previewCouldNotBeDrawn"), bad: true });
        setUpdating(false);
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docVersion, wantKey]);

  // Release the page when the dialog goes.
  useEffect(
    () => () => {
      const doc = docRef.current;
      if (doc?.picture.kind === "ready") doc.picture.close?.();
      docRef.current = null;
    },
    [],
  );

  // The paint. Everything it reads is in the list.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !camera || !page) return;
    canvas.width = Math.max(1, Math.round(camera.width * dpr));
    canvas.height = Math.max(1, Math.round(camera.height * dpr));
    canvas.style.width = `${camera.width}px`;
    canvas.style.height = `${camera.height}px`;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = surfaceColor;
    ctx.fillRect(0, 0, camera.width, camera.height);

    const tl = paperToDevice(camera, { x: page.min.x, y: page.max.y });
    const br = paperToDevice(camera, { x: page.max.x, y: page.min.y });
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);

    const held = heldRef.current;
    if (held) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
      ctx.clip();
      // ⚠ Placed by the area it was DRAWN for, so a pan shows the last picture
      // in the right place until the next one arrives.
      const a = paperToDevice(camera, { x: held.area.min.x, y: held.area.max.y });
      const b = paperToDevice(camera, { x: held.area.max.x, y: held.area.min.y });
      const w = (b.x - a.x) * dpr;
      const h = (b.y - a.y) * dpr;
      /**
       * ⚠ One image pixel to one DEVICE pixel whenever it can be — blitting a
       * whole-pixel image into a fractional rectangle resamples every line, and
       * the picture's promise is that a hairline stays a hairline.
       */
      if (Math.abs(w - held.widthPx) < 1 && Math.abs(h - held.heightPx) < 1) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(held.image, Math.round(a.x * dpr), Math.round(a.y * dpr));
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      } else {
        ctx.drawImage(held.image, a.x, a.y, b.x - a.x, b.y - a.y);
      }
      ctx.restore();
    }

    // The page's own edge, so white paper is visible against a light surface.
    ctx.strokeStyle = "rgba(0, 0, 0, 0.35)";
    ctx.lineWidth = 1;
    ctx.strokeRect(tl.x + 0.5, tl.y + 0.5, br.x - tl.x - 1, br.y - tl.y - 1);

    const message = problem ?? (!held ? { reason: t("plot.drawingThePreview"), bad: false } : null);
    if (message) {
      ctx.font = "13px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = message.bad ? errorColor : inkColor;
      ctx.fillText(message.reason, (tl.x + br.x) / 2, (tl.y + br.y) / 2, Math.abs(br.x - tl.x) - 16);
    }

    // The rubber band — chrome, not plot.
    if (band) {
      const a = paperToDevice(camera, { x: band.min.x, y: band.max.y });
      const b = paperToDevice(camera, { x: band.max.x, y: band.min.y });
      ctx.save();
      ctx.strokeStyle = "#4f9bd9";
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
      ctx.restore();
    }
  }, [camera, page, heldVersion, problem, band, dpr, surfaceColor, inkColor, errorColor]);

  /** Pointer position in canvas (CSS) pixels. */
  const localPoint = (e: { clientX: number; clientY: number }): PaperPoint => {
    const rect = canvasRef.current?.getBoundingClientRect();
    return rect ? { x: e.clientX - rect.left, y: e.clientY - rect.top } : { x: 0, y: 0 };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    if (picking && camera) {
      const at = deviceToPaper(camera, localPoint(e));
      pickRef.current = at;
      setBand({ min: at, max: at });
      return;
    }
    dragRef.current = { x: e.clientX, y: e.clientY };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!camera) return;
    if (picking) {
      const from = pickRef.current;
      if (!from) return;
      setBand({ min: from, max: deviceToPaper(camera, localPoint(e)) });
      return;
    }
    const from = dragRef.current;
    if (!from) return;
    // Paper moves WITH the cursor, so the centre moves against it; Y is negated
    // because the canvas axis is the other way up.
    onCamera({
      ...camera,
      center: {
        x: camera.center.x - (e.clientX - from.x) / camera.scale,
        y: camera.center.y + (e.clientY - from.y) / camera.scale,
      },
    });
    dragRef.current = { x: e.clientX, y: e.clientY };
  };

  const endDrag = () => {
    dragRef.current = null;
    if (!picking) return;
    const from = pickRef.current;
    pickRef.current = null;
    const drawn = band;
    setBand(null);
    if (!from || !drawn) return;
    // A click rather than a drag leaves picking ARMED — a rectangle with no area is not a page.
    if (!(Math.abs(drawn.max.x - drawn.min.x) > 0) || !(Math.abs(drawn.max.y - drawn.min.y) > 0)) return;
    onPicked?.({
      min: { x: Math.min(drawn.min.x, drawn.max.x), y: Math.min(drawn.min.y, drawn.max.y) },
      max: { x: Math.max(drawn.min.x, drawn.max.x), y: Math.max(drawn.min.y, drawn.max.y) },
    });
  };

  /** "1:1" — the paper at the size it will be printed, about the view's centre. */
  const actualSize = () => {
    if (!camera || !(printedScale > 0)) return;
    onCamera({ ...camera, scale: printedScale });
  };
  const percent = camera && printedScale > 0 ? Math.round((camera.scale / printedScale) * 100) : null;

  return (
    <>
      <div
        ref={hostRef}
        data-testid="plot-paper-view"
        style={{
          flex: 1,
          minWidth: 0,
          minHeight: 320,
          overflow: "hidden",
          background: surfaceColor,
          cursor: picking ? "crosshair" : "grab",
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <canvas ref={canvasRef} style={{ display: "block" }} />
      </div>
      {/* The view's own controls, under the view — the chooser's pattern. */}
      <div className="plotdlg-viewbar">
        <button className="btn" onClick={onFit} title={t("plot.preview.fitTitle")}>
          {fitLabel}
        </button>
        <button className="btn" onClick={actualSize} title={t("plot.preview.actualSizeTitle")} disabled={!(printedScale > 0)}>
          {t("plot.preview.actualSize")}
        </button>
        {percent !== null && (
          <span className="hint" data-testid="plot-zoom" title={t("plot.preview.zoomTitle")}>
            {t("plot.preview.zoomPercent", { percent })}
          </span>
        )}
        <span className="hint" data-testid="plot-preview-state" style={{ minWidth: 0 }}>
          {picking
            ? (pickHint ?? "")
            : updating
              ? t("plot.preview.updating")
              : heldRef.current?.exact
                ? t("plot.preview.exact")
                : t("plot.tip.scrollZoom")}
        </span>
        <span className="spacer" style={{ flex: 1 }} />
        <Toggle inline label={t("plot.preview.expand")} checked={expanded} onChange={onExpanded} title={t("plot.preview.expandTitle")} />
      </div>
    </>
  );
}

/** Sizes as a key, without floating-point noise re-rendering on every frame. */
const round = (n: number): number => Math.round(n * 1000) / 1000;

/**
 * The part of the paper worth drawing, and how many DEVICE pixels it covers.
 *
 * ⚠ Null when the paper is off screen entirely — not "empty", not "failed".
 */
export function visiblePaper(
  cam: PreviewCamera | null,
  page: PaperArea | null,
  dpr = 1,
): { area: PaperArea; widthPx: number; heightPx: number } | null {
  if (!cam || !page) return null;
  const view = {
    min: deviceToPaper(cam, { x: 0, y: cam.height }),
    max: deviceToPaper(cam, { x: cam.width, y: 0 }),
  };
  const min = { x: Math.max(view.min.x, page.min.x), y: Math.max(view.min.y, page.min.y) };
  const max = { x: Math.min(view.max.x, page.max.x), y: Math.min(view.max.y, page.max.y) };
  if (!(max.x > min.x) || !(max.y > min.y)) return null;
  return {
    area: { min, max },
    widthPx: Math.max(1, Math.round((max.x - min.x) * cam.scale * dpr)),
    heightPx: Math.max(1, Math.round((max.y - min.y) * cam.scale * dpr)),
  };
}
