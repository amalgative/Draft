import { NODE_TYPES } from "./nodeTypes";
import type { NodeGraph } from "./nodeGraph";
import { printGraph } from "./graphText";

const fmtSockets = (list: readonly { name: string; kind: string }[]): string =>
  list.length ? list.map((s) => `${s.name}:${s.kind}`).join(", ") : "-";

const fmtParams = (params?: Readonly<Record<string, number | string | boolean>>): string => {
  if (!params) return "-";
  const keys = Object.keys(params).sort();
  if (!keys.length) return "-";
  return keys.map((k) => `${k}=${JSON.stringify(params[k])}`).join(", ");
};

/**
 * Generate a compact `.graph.txt` syntax and node-catalog reference suitable
 * for pasting into an LLM chat or external editor alongside a node graph.
 */
export function buildGraphLlmReference(graph?: NodeGraph): string {
  const lines: string[] = [
    "# .graph.txt Reference",
    "",
    "## Syntax",
    "- Format: `id = nodeType(key: value, ...) @ x,y`",
    "- Wire: `inputSocket: sourceNodeId.outputSocket`",
    "- Param: `paramName: 12 | \"text\" | true`",
    "- Separators: newline or `;`",
    "- Comments: `# ...`",
    "",
    "## Example",
    "```text",
    "n1 = point(x: 0, y: 0) @ 40,40",
    "n2 = point(x: 100, y: 0) @ 40,140",
    "n3 = line(start: n1.point, end: n2.point) @ 260,80",
    "n4 = draw(geometry: n3.line) @ 480,80",
    "```",
    "",
    "## Nodes",
    "| type | inputs | outputs | params |",
    "| --- | --- | --- | --- |",
  ];

  const sorted = [...NODE_TYPES].sort((a, b) => a.type.localeCompare(b.type));
  for (const d of sorted) {
    lines.push(
      `| ${d.type} | ${fmtSockets(d.inputs)} | ${fmtSockets(d.outputs)} | ${fmtParams(d.params)} |`,
    );
  }

  if (graph && graph.nodes.length > 0) {
    lines.push("", "## Current", "```text", printGraph(graph), "```");
  }

  return lines.join("\n");
}
