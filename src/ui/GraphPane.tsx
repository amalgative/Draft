import { useEffect, useRef, useState } from "react";
import { nodeTypeOf } from "../engine/graph/nodeTypes";
import type { NodeGraph } from "../engine/graph/nodeGraph";
import { t } from "../i18n/t";
import { useLanguage } from "../i18n/useLanguage";
import type { Drawing } from "../engine/scene/drawing";
import type { CommandSession } from "../commands/session";
import { runGesture } from "../commands/gesture";
import { GraphToolbar } from "./GraphToolbar";
import { GraphRail } from "./GraphRail";
import {
  nodeAddCommand,
  nodeConnectCommand,
  nodeDeleteCommand,
  nodeDisconnectCommand,
  nodeMoveCommand,
  nodeSetCommand,
} from "../commands/graph/nodeCommands";
import {
  BOX_W,
  HEADER_H,
  PAD_X,
  PAD_Y,
  PARAM_DY,
  clearanceUnder,
  hitTest,
  layoutGraph,
  paneToGraph,
  socketsOf,
  type Hit,
  type Layout,
} from "./graphLayout";

/**
 * §17.7's NODE EDITOR — a mode of the viewport, beside 2D and 3D.
 *
 * ⚠ **A pane rather than a panel, and §17.7 said "panel" until it was changed**
 * on 2026-09-01: a graph wants room and a panel is a column. §16.5's 3D is the
 * precedent — a mode of the pane, reached from the corner button — so this is a
 * place that already exists rather than a new kind of surface.
 *
 * ⚠⚠ **EVERY GESTURE IS A REGISTRY COMMAND, with its arguments filled in by the
 * pointer.** Not one line here mutates a graph. Dragging a wire runs
 * `NODECONNECT` and answers its two prompts with the sockets the pointer hit;
 * pressing Delete runs `NODEDELETE` with the node's id. §17.7 is explicit about
 * why: *"Without this the graph would be a large body of executable behaviour
 * outside the registry, which is the one thing Phase 6 is protecting."*
 *
 * What that buys, concretely: a dragged wire is type-checked by the same code
 * that checks a typed one, refuses in the same words, writes the same version-log
 * entry, and undoes as ONE step together with the geometry it regenerated. A pane
 * that spliced the wire in itself would have none of that and would look
 * identical until the day it did not.
 *
 * ⚠ **The pointer supplies what the pointer knows, and no more.** `NODESET` is
 * started with the node's id filled in and its parameter and value left to the
 * drafter, because a click says which node and cannot say what number. That is
 * the same division as the canvas: a click answers `getPoint`, it does not answer
 * `getString`.
 *
 * ⚠ Arithmetic — layout, socket positions, hit-testing — is in `graphLayout.ts`,
 * where a test can reach it. What is left here is `ctx` calls and event wiring.
 */

/**
 * A wire being dragged, in pane coordinates.
 *
 * ⚠ `detach` is set when the drag began by picking an EXISTING wire up off its
 * input, rather than pulling a new one from an output. The wire is drawn from
 * its unchanged source either way; what differs is what happens on release.
 */
interface Dragging {
  readonly from: { node: string; socket: string };
  readonly at: { x: number; y: number };
  readonly detach?: { node: string; socket: string };
}

/**
 * A node being dragged, and where it was grabbed relative to its own corner.
 *
 * ⚠ The GRAB OFFSET is kept so the box does not jump its top-left corner to the
 * pointer the instant a drag starts — the node has to move with the hand, not
 * to it.
 */
interface Moving {
  readonly node: string;
  readonly grab: { x: number; y: number };
  readonly at: { x: number; y: number };
}

const cssVar = (name: string, fallback: string): string => {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
};

interface Paint {
  readonly graph: NodeGraph;
  readonly selected: string | null;
  readonly drag: Dragging | null;
  readonly over: Hit;
  /** Where the graph has been scrolled to, in pane pixels. */
  readonly pan: { readonly x: number; readonly y: number };
  /** A node under the hand, drawn at the pointer rather than at its stored place. */
  readonly moving: Moving | null;
}

export function paintGraph(cv: HTMLCanvasElement, p: Paint): void {
  const ctx = cv.getContext("2d");
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  const w = cv.clientWidth;
  const h = cv.clientHeight;
  cv.width = Math.max(1, Math.round(w * dpr));
  cv.height = Math.max(1, Math.round(h * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  // ⚠⚠ PAN, and it is not a command. A graph wider than the pane was
  // unreachable — the fifth column simply did not exist for a drafter, which is
  // a trap rather than a limitation. Like the 2D pane's pan it changes nothing
  // in the drawing, and `session.ts` says why that is not a §17.7 violation:
  // "Pan and zoom are deliberately NOT routed through here."
  ctx.translate(p.pan.x, p.pan.y);

  const ink = cssVar("--text", "#e4e9ee");
  const dim = cssVar("--text-dim", "#9aa0a6");
  const line = cssVar("--border", "#2a2d33");
  const accent = cssVar("--accent", "#3b6ea5");
  const bad = cssVar("--danger", "#c0563a");
  // fix/119: `--bg-panel` — `--panel-bg` is defined nowhere, so nodes were always dark.
  const panel = cssVar("--bg-panel", "#16181d");

  const { graph } = p;
  if (!graph.nodes.length) {
    ctx.fillStyle = dim;
    ctx.font = "13px system-ui, sans-serif";
    // ⚠ Drawn at the pane's own origin, not the graph's: a sentence saying
    // there is nothing here must not be the thing a drafter has to scroll to.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillText(t("graphPane.empty"), PAD_X, PAD_Y + 16);
    return;
  }
  const at = new Map(layoutGraph(graph));
  // ⚠ The dragged node is drawn where the HAND is, not where the graph still
  // says it is: the command has not run yet, and a box that stayed put until
  // the drop would make the gesture feel like it had not been received.
  if (p.moving) {
    const place = at.get(p.moving.node);
    if (place) {
      at.set(p.moving.node, {
        ...place,
        x: p.moving.at.x - p.moving.grab.x,
        y: p.moving.at.y - p.moving.grab.y,
      });
    }
  }

  // WIRES first, so a box always sits over the lines that reach it.
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.5;
  for (const wire of graph.wires) {
    const a = at.get(wire.from.node);
    const b = at.get(wire.to.node);
    const na = graph.nodes.find((n) => n.id === wire.from.node);
    const nb = graph.nodes.find((n) => n.id === wire.to.node);
    if (!a || !b || !na || !nb) continue;
    const s1 = socketsOf(na, a).find((s) => s.side === "out" && s.name === wire.from.socket);
    const s2 = socketsOf(nb, b).find((s) => s.side === "in" && s.name === wire.to.socket);
    if (!s1 || !s2) continue;
    strokeWire(ctx, at, s1, s2);
  }

  if (p.drag) {
    const a = at.get(p.drag.from.node);
    const na = graph.nodes.find((n) => n.id === p.drag!.from.node);
    const s1 = a && na && socketsOf(na, a).find((s) => s.side === "out" && s.name === p.drag!.from.socket);
    if (s1) {
      // ⚠ DASHED, so a wire that is not committed yet cannot be mistaken for one
      // that is. It is also drawn straight rather than routed: routing says
      // "this is where it will live", and where it will live is not settled
      // until the command has accepted it.
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(s1.x, s1.y);
      ctx.lineTo(p.drag.at.x, p.drag.at.y);
      ctx.stroke();
      ctx.restore();
    }
  }

  for (const n of graph.nodes) {
    const place = at.get(n.id);
    if (!place) continue;
    const known = nodeTypeOf(n.type);
    ctx.fillStyle = panel;
    ctx.strokeStyle = n.id === p.selected ? accent : known ? line : bad;
    ctx.lineWidth = n.id === p.selected ? 2 : 1;
    ctx.beginPath();
    ctx.rect(place.x, place.y, BOX_W, place.h);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = ink;
    ctx.font = "12px system-ui, sans-serif";
    ctx.fillText(n.type, place.x + 10, place.y + 17, BOX_W - 18);
    ctx.fillStyle = dim;
    ctx.font = "11px ui-monospace, monospace";
    ctx.fillText(n.id, place.x + 10, place.y + 29, BOX_W - 18);

    ctx.strokeStyle = line;
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.moveTo(place.x, place.y + HEADER_H);
    ctx.lineTo(place.x + BOX_W, place.y + HEADER_H);
    ctx.stroke();

    ctx.font = "10px system-ui, sans-serif";
    const maxSocketLabelW = (BOX_W - 22) / 2;
    for (const s of socketsOf(n, place)) {
      const lit =
        p.over?.kind === "socket" && p.over.node === n.id && p.over.socket === s.name;
      ctx.beginPath();
      ctx.arc(s.x, s.y, lit ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fillStyle = lit ? accent : dim;
      ctx.fill();
      ctx.fillStyle = dim;
      ctx.textAlign = s.side === "in" ? "left" : "right";
      ctx.fillText(s.name, s.side === "in" ? s.x + 8 : s.x - 8, s.y + 3, maxSocketLabelW);
      ctx.textAlign = "left";
    }

    // ⚠ Parameters shown on the box, because they are the thing a drafter comes
    // here to change and a graph whose numbers are invisible is a picture.
    const params = { ...(known?.params ?? {}), ...n.params };
    const shown = Object.entries(params).map(([k, v]) => `${k}=${v}`).join("  ");
    if (shown) {
      ctx.fillStyle = dim;
      ctx.font = "11px ui-monospace, monospace";
      ctx.fillText(shown, place.x + 10, place.y + place.h + PARAM_DY, BOX_W - 10);
    }
  }
}

function strokeWire(
  ctx: CanvasRenderingContext2D,
  at: Layout,
  s1: { x: number; y: number },
  s2: { x: number; y: number },
): void {
  ctx.beginPath();
  ctx.moveTo(s1.x, s1.y);
  // A curve rather than a straight line: two wires between the same columns
  // overlap exactly as straight segments and read as one.
  const bend = Math.max(24, (s2.x - s1.x) / 2);
  const under = clearanceUnder(at, s1.x, s2.x);
  if (under === null) ctx.bezierCurveTo(s1.x + bend, s1.y, s2.x - bend, s2.y, s2.x, s2.y);
  else ctx.bezierCurveTo(s1.x + bend, under, s2.x - bend, under, s2.x, s2.y);
  ctx.stroke();
}

export function GraphPane({ drawing, session }: { drawing: Drawing; session: CommandSession }) {
  useLanguage();
  const ref = useRef<HTMLCanvasElement | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [drag, setDrag] = useState<Dragging | null>(null);
  const [over, setOver] = useState<Hit>(null);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [moving, setMoving] = useState<Moving | null>(null);
  const panFrom = useRef<{ x: number; y: number } | null>(null);

  // ⚠ Subscribed so the pane follows an edit made from the COMMAND LINE, which
  // is still a way to edit a graph and must not diverge from what is on screen.
  const [version, setVersion] = useState(0);
  useEffect(() => drawing.subscribe(() => setVersion((v) => v + 1)), [drawing]);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const graph = drawing.nodeGraph();
    const paint = () => paintGraph(cv, { graph, selected, drag, over, pan, moving });
    paint();
    const ro = new ResizeObserver(paint);
    ro.observe(cv);
    return () => ro.disconnect();
  }, [drawing, selected, drag, over, pan, moving, version]);

  // ⚠ In GRAPH coordinates — the pan is subtracted here, in the one place that
  // turns a pointer into a position, so nothing downstream has to remember it.
  // A hit test that read pane pixels would drift the moment anyone scrolled.
  const where = (e: React.PointerEvent | React.MouseEvent) =>
    paneToGraph(
      { x: e.clientX, y: e.clientY },
      (e.currentTarget as HTMLCanvasElement).getBoundingClientRect(),
      pan,
    );
  const hit = (e: React.PointerEvent | React.MouseEvent): Hit => {
    const graph = drawing.nodeGraph();
    return hitTest(graph, layoutGraph(graph), where(e));
  };

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
      }}
    >
      {/* ⚠ Inside the PANE rather than the window, so the pane mode gets it too.
          The palette belongs to the node editor, not to one of its two hosts. */}
      <div style={{ display: "flex", flex: "1 1 auto", minHeight: 0 }}>
        <GraphRail drawing={drawing} session={session} version={version} />
        <div style={{ position: "relative", flex: "1 1 auto", minWidth: 0, minHeight: 0 }}>
    <canvas
      ref={ref}
      aria-label={t("graphPane.aria")}
      // ⚠ Focusable, because Delete has to reach a pane rather than the window:
      // a graph node and a drawing entity both answer to that key, and the one
      // that acts must be the one the drafter is looking at.
      tabIndex={0}
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", outline: "none" }}
      onPointerDown={(e) => {
        (e.currentTarget as HTMLCanvasElement).focus();
        if (e.button === 1) {
          e.preventDefault();
          (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
          panFrom.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
          return;
        }
        const h = hit(e);
        if (h?.kind === "socket" && h.side === "out") {
          (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
          setDrag({ from: { node: h.node, socket: h.socket }, at: where(e) });
          return;
        }
        /**
         * ⚠⚠ Pressing on a WIRED INPUT picks that wire up, which is what every
         * node editor does and what a drafter reaches for to undo a connection.
         * Dropped on empty space it is removed; dropped on another input it is
         * moved there.
         */
        if (h?.kind === "socket" && h.side === "in") {
          const wired = drawing
            .nodeGraph()
            .wires.find((w) => w.to.node === h.node && w.to.socket === h.socket);
          if (wired) {
            (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
            setDrag({
              from: { node: wired.from.node, socket: wired.from.socket },
              at: where(e),
              detach: { node: h.node, socket: h.socket },
            });
            return;
          }
        }
        setSelected(h?.kind === "node" ? h.node : null);
        if (h?.kind === "node") {
          (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
          const graph = drawing.nodeGraph();
          const place = layoutGraph(graph).get(h.node);
          const w = where(e);
          if (place) setMoving({ node: h.node, grab: { x: w.x - place.x, y: w.y - place.y }, at: w });
        }
      }}
      onPointerMove={(e) => {
        if (panFrom.current) setPan({ x: e.clientX - panFrom.current.x, y: e.clientY - panFrom.current.y });
        else if (moving) setMoving({ ...moving, at: where(e) });
        else if (drag) setDrag({ ...drag, at: where(e) });
        else setOver(hit(e));
      }}
      onPointerUp={(e) => {
        panFrom.current = null;
        if (moving) {
          const w = where(e);
          const to = { x: w.x - moving.grab.x, y: w.y - moving.grab.y };
          const node = moving.node;
          setMoving(null);
          // §17.7 again: the drag decides WHERE, and `NODEMOVE` is what puts it
          // there. The point is answered as a typed coordinate because this pane
          // does not resolve `getPoint` — the same reason `NODEPROMOTE` chooses
          // its base point rather than asking for one.
          void runGesture(session, nodeMoveCommand, [node, `${to.x},${to.y}`]);
          return;
        }
        if (!drag) return;
        const h = hit(e);
        const { from, detach } = drag;
        setDrag(null);
        const onInput = h?.kind === "socket" && h.side === "in" ? h : null;
        // Picked a wire up and put it back where it was: nothing happened.
        if (detach && onInput && onInput.node === detach.node && onInput.socket === detach.socket) {
          return;
        }
        /**
         * ⚠⚠ A MOVED wire is a disconnect and a connect — TWO undoable steps —
         * because §17.7 requires each gesture to be a registry command and there
         * is no move-a-wire command. Two steps for one gesture is the honest
         * cost of that rule, and it is stated here rather than hidden: a drafter
         * who presses Ctrl+Z once gets the wire back on its old input, which is
         * a coherent place to land even if it is not where they expected.
         */
        if (detach) {
          void runGesture(session, nodeDisconnectCommand, [`${detach.node}.${detach.socket}`]).then(
            () =>
              onInput &&
              runGesture(session, nodeConnectCommand, [
                `${from.node}.${from.socket}`,
                `${onInput.node}.${onInput.socket}`,
              ]),
          );
          return;
        }
        if (!onInput) return;
        // §17.7's own example: a dragged wire IS `NODECONNECT`, with the two
        // socket names the pointer landed on standing in for what would be typed.
        void runGesture(session, nodeConnectCommand, [
          `${from.node}.${from.socket}`,
          `${onInput.node}.${onInput.socket}`,
        ]);
      }}
      onPointerLeave={() => setOver(null)}
      onWheel={(e) => setPan((v) => ({ x: v.x - e.deltaX, y: v.y - e.deltaY }))}
      onDoubleClick={(e) => {
        const h = hit(e);
        // A click says WHICH node; only the drafter can say which parameter and
        // what value, so those two prompts are left for them to answer.
        if (h?.kind === "node") void runGesture(session, nodeSetCommand, [h.node]);
        else void runGesture(session, nodeAddCommand, []);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Delete" && e.key !== "Backspace") return;
        if (!selected) return;
        e.preventDefault();
        const id = selected;
        setSelected(null);
        void runGesture(session, nodeDeleteCommand, [id]);
      }}
    />
        </div>
        {/* ⚠ AFTER the canvas so it lands on the right, and a sibling of the
            canvas rather than of the whole pane: the palette scrolls on its own
            when the window is short, and the canvas keeps every pixel it had. */}
        <GraphToolbar session={session} selected={selected} />
      </div>
    </div>
  );
}
