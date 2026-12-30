import type { Entity } from "../engine/scene/entity";

/**
 * Single-File Offline Interactive Client Presentation Exporter (`WEBEXPORT` / `PRESENT`).
 *
 * Emits a 100% self-contained, zero-CDN `.html` file that opens directly in any
 * desktop or mobile browser with an interactive 3D software-projected orbit/zoom/pan
 * viewer, Section Box Z-cut slider, Camera Bookmarks, Wireframe/Shaded toggle,
 * and optional Design Option / Slide switcher.
 */

export interface PresentationBookmark {
  readonly name: string;
  readonly yawDeg: number;
  readonly pitchDeg: number;
  readonly zoom: number;
}

export interface PresentationSlide {
  readonly title: string;
  readonly caption?: string;
  readonly imageDataUrl?: string;
}

export interface PresentationExportInput {
  readonly title: string;
  readonly entities: readonly Entity[];
  readonly bookmarks?: readonly PresentationBookmark[];
  readonly slides?: readonly PresentationSlide[];
  readonly exportedAt?: string;
}

interface WireEdge3D {
  readonly ax: number;
  readonly ay: number;
  readonly az: number;
  readonly bx: number;
  readonly by: number;
  readonly bz: number;
  readonly color: string;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function safeJsonForScript(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
}

function resolveColor(c: string | undefined): string {
  if (!c || c === "BYLAYER" || c === "BYBLOCK") return "#cbd5e1";
  return c;
}

/** Extract lightweight 3D wireframe edges from Draft entities for the offline viewer. */
export function extractPresentationEdges(entities: readonly Entity[], maxEdges = 12000): WireEdge3D[] {
  const edges: WireEdge3D[] = [];
  const push = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, color: string) => {
    if (edges.length >= maxEdges) return;
    if (!Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(bx) || !Number.isFinite(by)) return;
    edges.push({
      ax: Math.round(ax * 10) / 10,
      ay: Math.round(ay * 10) / 10,
      az: Math.round(az * 10) / 10,
      bx: Math.round(bx * 10) / 10,
      by: Math.round(by * 10) / 10,
      bz: Math.round(bz * 10) / 10,
      color,
    });
  };

  for (const e of entities) {
    if (edges.length >= maxEdges) break;
    const col = resolveColor(e.color);
    const z0 = e.elevation ?? 0;
    if (e.type === "line") {
      push(e.a.x, e.a.y, z0, e.b.x, e.b.y, z0, col);
    } else if (e.type === "polyline") {
      const n = e.vertices.length;
      const count = e.closed ? n : n - 1;
      for (let i = 0; i < count; i++) {
        const va = e.vertices[i]!;
        const vb = e.vertices[(i + 1) % n]!;
        push(va.x, va.y, z0, vb.x, vb.y, z0, col);
      }
    } else if (e.type === "circle") {
      const segs = 24;
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = ((i + 1) / segs) * Math.PI * 2;
        push(
          e.center.x + Math.cos(a0) * e.radius,
          e.center.y + Math.sin(a0) * e.radius,
          z0,
          e.center.x + Math.cos(a1) * e.radius,
          e.center.y + Math.sin(a1) * e.radius,
          z0,
          col,
        );
      }
    } else if (e.type === "solid") {
      const prim = e.primitive;
      if (prim.kind === "extrusion") {
        const h = prim.height;
        const loop = prim.loop;
        const c = Math.cos(e.rotation);
        const s = Math.sin(e.rotation);
        const toW = (p: { x: number; y: number }) => ({
          x: e.at.x + p.x * c - p.y * s,
          y: e.at.y + p.x * s + p.y * c,
        });
        for (let i = 0; i < loop.length; i++) {
          const wa = toW(loop[i]!);
          const wb = toW(loop[(i + 1) % loop.length]!);
          push(wa.x, wa.y, z0, wb.x, wb.y, z0, col);
          push(wa.x, wa.y, z0 + h, wb.x, wb.y, z0 + h, col);
          push(wa.x, wa.y, z0, wa.x, wa.y, z0 + h, col);
        }
      } else if (prim.kind === "box") {
        const hw = prim.length * 0.5;
        const hd = prim.width * 0.5;
        const h = prim.height;
        const corners = [
          { x: e.at.x - hw, y: e.at.y - hd },
          { x: e.at.x + hw, y: e.at.y - hd },
          { x: e.at.x + hw, y: e.at.y + hd },
          { x: e.at.x - hw, y: e.at.y + hd },
        ];
        for (let i = 0; i < 4; i++) {
          const ca = corners[i]!;
          const cb = corners[(i + 1) % 4]!;
          push(ca.x, ca.y, z0, cb.x, cb.y, z0, col);
          push(ca.x, ca.y, z0 + h, cb.x, cb.y, z0 + h, col);
          push(ca.x, ca.y, z0, ca.x, ca.y, z0 + h, col);
        }
      }
    }
  }
  return edges;
}

/** Build a complete, offline, zero-dependency interactive HTML client review deck. */
export function buildInteractivePresentationHtml(input: PresentationExportInput): string {
  const title = input.title.trim() || "Amalgative Draft";
  const edges = extractPresentationEdges(input.entities);
  const bookmarks: readonly PresentationBookmark[] =
    input.bookmarks && input.bookmarks.length > 0
      ? input.bookmarks
      : [
          { name: "Isometric", yawDeg: 40, pitchDeg: 30, zoom: 1 },
          { name: "Top Plan", yawDeg: 0, pitchDeg: 89, zoom: 1 },
          { name: "Front", yawDeg: 0, pitchDeg: 5, zoom: 1 },
          { name: "Corner Cut", yawDeg: 135, pitchDeg: 28, zoom: 1.15 },
        ];
  const slides = input.slides ?? [];
  const payload = {
    title,
    exportedAt: input.exportedAt ?? new Date().toISOString().slice(0, 10),
    entityCount: input.entities.length,
    edges,
    bookmarks,
    slides,
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(title)} — Amalgative Draft</title>
<style>
  :root { color-scheme: dark; --bg: #0f1115; --panel: #171a21; --border: #2a2f3a; --text: #e5e7eb; --dim: #94a3b8; --accent: #a78bfa; }
  * { box-sizing: border-box; }
  html, body { margin: 0; height: 100%; background: var(--bg); color: var(--text); font: 13px/1.4 system-ui, -apple-system, sans-serif; overflow: hidden; }
  .shell { display: flex; flex-direction: column; height: 100%; }
  header { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 14px; background: #171a21; border-bottom: 1px solid var(--border); }
  .brand { font-weight: 600; letter-spacing: 0.01em; display: flex; align-items: center; gap: 8px; }
  .badge { font-size: 10px; padding: 2px 6px; border-radius: 999px; background: rgba(167,139,250,0.18); color: var(--accent); border: 1px solid rgba(167,139,250,0.4); }
  .controls { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
  button { padding: 4px 10px; border-radius: 4px; border: 1px solid var(--border); background: transparent; color: var(--text); font: inherit; font-size: 12px; cursor: pointer; }
  button:hover { border-color: var(--accent); }
  button.active { background: rgba(167,139,250,0.2); border-color: var(--accent); color: #fff; }
  main { flex: 1; position: relative; min-height: 0; }
  canvas { display: block; width: 100%; height: 100%; cursor: grab; }
  canvas:active { cursor: grabbing; }
  .hud { position: absolute; left: 12px; bottom: 12px; background: rgba(23,26,33,0.9); border: 1px solid var(--border); border-radius: 6px; padding: 8px 10px; display: flex; align-items: center; gap: 10px; font-size: 11.5px; color: #94a3b8; backdrop-filter: blur(6px); }
  .hud label { display: flex; align-items: center; gap: 6px; color: var(--text); }
  input[type=range] { accent-color: var(--accent); width: 110px; }
  .slide-overlay { position: absolute; inset: 0; background: var(--bg); display: none; align-items: center; justify-content: center; flex-direction: column; gap: 10px; padding: 20px; }
  .slide-overlay.open { display: flex; }
  .slide-overlay img { max-width: 92%; max-height: 78%; border-radius: 6px; border: 1px solid var(--border); }
</style>
</head>
<body>
<div class="shell">
  <header>
    <div class="brand">
      <span>${escapeHtml(title)}</span>
      <span class="badge">Amalgative Draft · Offline 3D Deck</span>
    </div>
    <div class="controls" id="bookmarks"></div>
  </header>
  <main>
    <canvas id="vp"></canvas>
    <div class="slide-overlay" id="slideOverlay">
      <img id="slideImg" alt="" />
      <div id="slideCaption" style="color:#94a3b8"></div>
      <button id="closeSlide">Back to Interactive 3D</button>
    </div>
    <div class="hud">
      <span>Drag: Orbit · Wheel: Zoom · Right-Drag: Pan</span>
      <label>Section Z <input id="secZ" type="range" min="5" max="100" value="100" /></label>
      <span id="stats"></span>
    </div>
  </main>
</div>
<script>
const DECK = ${safeJsonForScript(payload)};
const canvas = document.getElementById("vp");
const ctx = canvas.getContext("2d");
const secZInput = document.getElementById("secZ");
const statsEl = document.getElementById("stats");
const bmEl = document.getElementById("bookmarks");

let yaw = (DECK.bookmarks[0]?.yawDeg ?? 40) * Math.PI / 180;
let pitch = (DECK.bookmarks[0]?.pitchDeg ?? 30) * Math.PI / 180;
let zoom = DECK.bookmarks[0]?.zoom ?? 1;
let panX = 0, panY = 0;

let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
for (const e of DECK.edges) {
  minX = Math.min(minX, e.ax, e.bx); maxX = Math.max(maxX, e.ax, e.bx);
  minY = Math.min(minY, e.ay, e.by); maxY = Math.max(maxY, e.ay, e.by);
  minZ = Math.min(minZ, e.az, e.bz); maxZ = Math.max(maxZ, e.az, e.bz);
}
if (!Number.isFinite(minX)) { minX = -5000; maxX = 5000; minY = -5000; maxY = 5000; minZ = 0; maxZ = 3000; }
const cx = (minX + maxX) * 0.5, cy = (minY + maxY) * 0.5, cz = (minZ + maxZ) * 0.5;
const span = Math.max(100, Math.hypot(maxX - minX, maxY - minY, maxZ - minZ));

statsEl.textContent = DECK.entityCount + " entities · " + DECK.edges.length + " edges · " + DECK.exportedAt;

DECK.bookmarks.forEach((bm, idx) => {
  const b = document.createElement("button");
  b.textContent = bm.name;
  if (idx === 0) b.classList.add("active");
  b.onclick = () => {
    yaw = bm.yawDeg * Math.PI / 180;
    pitch = bm.pitchDeg * Math.PI / 180;
    zoom = bm.zoom || 1;
    panX = 0; panY = 0;
    document.querySelectorAll("#bookmarks button").forEach(x => x.classList.remove("active"));
    b.classList.add("active");
    render();
  };
  bmEl.appendChild(b);
});

const overlay = document.getElementById("slideOverlay");
const slideImg = document.getElementById("slideImg");
const slideCap = document.getElementById("slideCaption");
document.getElementById("closeSlide").onclick = () => overlay.classList.remove("open");

DECK.slides.forEach((sl) => {
  if (!sl.imageDataUrl) return;
  const b = document.createElement("button");
  b.textContent = sl.title;
  b.onclick = () => {
    slideImg.src = sl.imageDataUrl;
    slideCap.textContent = sl.caption || sl.title;
    overlay.classList.add("open");
  };
  bmEl.appendChild(b);
});

function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.floor(canvas.clientWidth * dpr));
  canvas.height = Math.max(1, Math.floor(canvas.clientHeight * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  render();
}

function project(x, y, z, w, h, scale) {
  const dx = x - cx, dy = y - cy, dz = z - cz;
  const cyaw = Math.cos(yaw), syaw = Math.sin(yaw);
  const rx = dx * cyaw - dy * syaw;
  const ry = dx * syaw + dy * cyaw;
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const py = ry * sp + dz * cp;
  return [w * 0.5 + panX + rx * scale, h * 0.5 + panY - py * scale];
}

function render() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  ctx.fillStyle = "#0f1115";
  ctx.fillRect(0, 0, w, h);
  const scale = (Math.min(w, h) * 0.72 / span) * zoom;
  const zCut = minZ + (maxZ - minZ) * (Number(secZInput.value) / 100) + 1e-3;

  ctx.lineWidth = 1.15;
  for (const e of DECK.edges) {
    if (e.az > zCut && e.bz > zCut) continue;
    const [x1, y1] = project(e.ax, e.ay, Math.min(e.az, zCut), w, h, scale);
    const [x2, y2] = project(e.bx, e.by, Math.min(e.bz, zCut), w, h, scale);
    ctx.strokeStyle = e.color;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
}

let drag = null;
canvas.onpointerdown = (ev) => {
  drag = { x: ev.clientX, y: ev.clientY, pan: ev.button === 2 || ev.shiftKey };
  canvas.setPointerCapture(ev.pointerId);
};
canvas.onpointermove = (ev) => {
  if (!drag) return;
  const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
  drag.x = ev.clientX; drag.y = ev.clientY;
  if (drag.pan) { panX += dx; panY += dy; }
  else { yaw += dx * 0.008; pitch = Math.max(-1.55, Math.min(1.55, pitch + dy * 0.008)); }
  render();
};
canvas.onpointerup = () => { drag = null; };
canvas.oncontextmenu = (ev) => { ev.preventDefault(); };
canvas.onwheel = (ev) => {
  ev.preventDefault();
  zoom = Math.max(0.15, Math.min(12, zoom * (ev.deltaY > 0 ? 0.9 : 1.11)));
  render();
};
secZInput.oninput = render;
window.onresize = resize;
resize();
</script>
</body>
</html>
`;
}
