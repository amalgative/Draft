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
    "n0 = number(value: 0) @ 40,40",
    "nx = number(value: 100) @ 40,120",
    "p1 = point(x: n0.value, y: n0.value) @ 240,40",
    "p2 = point(x: nx.value, y: n0.value) @ 240,120",
    "ln = line(start: p1.point, end: p2.point) @ 440,80",
    "out = draw(curve: ln.curve) @ 640,80",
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

/** Compact one-line-per-node socket schema injected into the AI system prompt. */
export function compactNodeCatalogue(): string {
  return [...NODE_TYPES]
    .sort((a, b) => a.type.localeCompare(b.type))
    .map((d) => {
      const ins = d.inputs.map((s) => `${s.name}:${s.kind}`).join(",");
      const ps = d.params
        ? Object.keys(d.params)
            .sort()
            .map((k) => `${k}=${String(d.params![k])}`)
            .join(",")
        : "";
      const args = [ins, ps].filter(Boolean).join("; ");
      const outs = d.outputs.map((s) => `${s.name}:${s.kind}`).join(",") || "-";
      return `${d.type}(${args})->${outs}`;
    })
    .join("\n");
}
