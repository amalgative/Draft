import type { Drawing } from "../engine/scene/drawing";
import type { CommandSession } from "../commands/session";
import type { NodeGraph } from "../engine/graph/nodeGraph";
import { printGraph } from "../engine/graph/graphText";
import { gripPoints, type Entity } from "../engine/scene/entity";
import { nodeTextCommand } from "../commands/graph/nodeCommands";
import { runGesture } from "../commands/gesture";
import { bus } from "../ipc/bus";
import { t } from "../i18n/t";

/**
 * Create a `pick` node referencing the currently selected eligible entities,
 * commit it as a single undoable `NODETEXT` step, and reveal the Node Graph
 * panel so the user can wire downstream nodes immediately.
 */
export async function assignSelectionToNodeGraph(
  drawing: Drawing,
  session: CommandSession,
): Promise<{ ok: boolean; nodeId?: string; count: number }> {
  const eligible: Entity[] = [];
  for (const id of drawing.selected) {
    const e = drawing.get(id);
    if (!e || e.generatedBy) continue;
    if (gripPoints(e).length === 0) continue;
    eligible.push(e);
  }

  if (!eligible.length) {
    session.echo(t("graphAssign.refuse.noneEligible"), "error");
    return { ok: false, count: 0 };
  }

  const graph = drawing.nodeGraph();
  const used = new Set(graph.nodes.map((n) => n.id));
  let idx = 1;
  while (used.has(`pick${idx}`)) idx += 1;
  const nodeId = `pick${idx}`;

  let minX = 40;
  let maxY = 40;
  if (graph.nodes.length > 0) {
    const xs = graph.nodes.map((n) => n.at?.x ?? 40);
    const ys = graph.nodes.map((n) => n.at?.y ?? 40);
    minX = Math.min(...xs);
    maxY = Math.max(...ys) + 120;
  }

  const nextGraph: NodeGraph = {
    nodes: [
      ...graph.nodes,
      {
        id: nodeId,
        type: "pick",
        params: { ids: eligible.map((e) => e.id).join(",") },
        at: { x: Math.round(minX), y: Math.round(maxY) },
      },
    ],
    wires: [...graph.wires],
  };

  await runGesture(session, nodeTextCommand, [printGraph(nextGraph)]);
  bus.emit("panel:show", "nodegraph");
  session.echo(t("graphAssign.echo.assigned", { count: eligible.length, node: nodeId }));
  return { ok: true, nodeId, count: eligible.length };
}
