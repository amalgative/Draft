/**
 * Owns the three stacked canvases of a drawing view (plan.md §5):
 *
 *   1 static      — the grid and committed geometry. Repainted only when the
 *                   camera or the drawing changes.
 *   2 dynamic     — selection highlight, grips, hover. Repainted on selection
 *                   change; cheap relative to the static layer.
 *   3 interaction — the in-progress command ghost, snap markers, crosshair,
 *                   selection rubber-band. Repainted every pointer move.
 *
 * Splitting them this way keeps the per-frame cost proportional to what actually
 * moved: dragging a rubber-band over a 50k-entity drawing repaints layer 3 only.
 *
 * React mounts the container; everything here is imperative to keep React out of
 * the render hot path.
 */
export type LayerName = "static" | "dynamic" | "interaction";

export class CanvasStack {
  readonly static: HTMLCanvasElement;
  readonly dynamic: HTMLCanvasElement;
  readonly interaction: HTMLCanvasElement;

  private readonly container: HTMLElement;
  private maxDpr = Number.POSITIVE_INFINITY;
  private dpr = window.devicePixelRatio || 1;
  private panScratch: HTMLCanvasElement | null = null;

  constructor(container: HTMLElement, maxDpr = Number.POSITIVE_INFINITY) {
    this.container = container;
    this.maxDpr = Math.max(1, maxDpr);
    this.static = this.makeCanvas(1);
    this.dynamic = this.makeCanvas(2);
    this.interaction = this.makeCanvas(3);
    this.resize();
  }

  /** Cap backing-store DPR (e.g. `1` in Low-Power mode) and resize if changed. */
  setMaxDpr(maxDpr: number): void {
    const clamped = Math.max(1, maxDpr);
    if (clamped === this.maxDpr) return;
    this.maxDpr = clamped;
    this.resize();
  }

  private makeCanvas(z: number): HTMLCanvasElement {
    const c = document.createElement("canvas");
    Object.assign(c.style, {
      position: "absolute",
      inset: "0",
      width: "100%",
      height: "100%",
      zIndex: String(z),
    } satisfies Partial<CSSStyleDeclaration>);
    this.container.appendChild(c);
    return c;
  }

  private get layers(): HTMLCanvasElement[] {
    return [this.static, this.dynamic, this.interaction];
  }

  get cssSize(): { w: number; h: number } {
    return { w: this.container.clientWidth, h: this.container.clientHeight };
  }

  /** Match backing-store size to the container in device pixels. */
  resize(): void {
    this.dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, this.maxDpr));
    const { w, h } = this.cssSize;
    for (const c of this.layers) {
      c.width = Math.max(1, Math.floor(w * this.dpr));
      c.height = Math.max(1, Math.floor(h * this.dpr));
    }
  }

  /** Draw onto a layer in CSS-px space (clears it first). */
  withLayer(
    layer: LayerName,
    fn: (ctx: CanvasRenderingContext2D, size: { w: number; h: number }) => void,
  ): void {
    const canvas = this[layer];
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const size = this.cssSize;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    fn(ctx, size);
  }

  /**
   * Shift the cached `static` bitmap by `(dx, dy)` CSS pixels during active
   * panning for instant 60 fps feedback on dense drawings. Exposed margins are
   * filled with `fillBg` until the debounced full vector repaint settles.
   */
  blitStatic(dx: number, dy: number, fillBg: string): boolean {
    if (dx === 0 && dy === 0) return false;
    const src = this.static;
    const ctx = src.getContext("2d");
    if (!ctx || src.width <= 0 || src.height <= 0) return false;
    if (!this.panScratch) {
      this.panScratch = document.createElement("canvas");
    }
    const scratch = this.panScratch;
    if (scratch.width !== src.width || scratch.height !== src.height) {
      scratch.width = src.width;
      scratch.height = src.height;
    }
    const sctx = scratch.getContext("2d");
    if (!sctx) return false;
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.clearRect(0, 0, scratch.width, scratch.height);
    sctx.drawImage(src, 0, 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = fillBg;
    ctx.fillRect(0, 0, src.width, src.height);
    ctx.drawImage(scratch, Math.round(dx * this.dpr), Math.round(dy * this.dpr));
    return true;
  }

  destroy(): void {
    this.panScratch = null;
    for (const c of this.layers) c.remove();
  }
}
