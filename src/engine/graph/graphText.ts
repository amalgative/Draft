import { nodeTypeOf } from "./nodeTypes";
import type { NodeGraph, NodeInstance, Wire } from "./nodeGraph";
import { evaluationOrder } from "./nodeGraph";

/**
 * §17.7's node graph, written down — the TEXT view of the editor (added
 * 2026-09-02).
 *
 * ⚠⚠ **This is a second EDITOR, not a second execution surface**, and the
 * distinction is what makes it allowable at all. §17.9 refuses *"scripting
 * inside a node"* and points at §12's plugin API, which has a manifest, a
 * sandbox, namespaced ids and crash isolation; a graph printed as text and
 * parsed back has none of those problems because **nothing here executes**. It
 * is the same nodes, wires and parameters in another notation, and applying it
 * runs the same commands a drag would.
 *
 * The notation, one statement per node:
 *
 * ```
 *   n1 = number(value: 5) @ 40,32
 *   n3 = point(x: n1.value, y: n1.value)
 *   n4 = circle(centre: n3.point, radius: n1.value)
 * ```
 *
 * ⚠ **`node.socket` is a WIRE; anything else is a PARAMETER.** The two are
 * different things — a parameter is a value the node stores, a wire is a
 * dependency — and they would be indistinguishable if a bare number could mean
 * either. The dotted form is the same one `NODECONNECT` prompts in and
 * `NODELIST` prints, so what a drafter reads back is what they type in.
 *
 * ⚠ `@ x,y` is the node's stored POSITION, printed only when it has one. A graph
 * nobody has arranged prints without any, which is what `NodeInstance.at` means
 * by absent — see its note on why a graph is all placed or all derived.
 *
 * ⚠ Statements are separated by a NEWLINE **or a semicolon**, so the whole thing
 * is typeable as one line at the command prompt. A command that could only be
 * driven from a text box would not be reachable by anything driving Draft
 * through the registry, which is the hole §17.7 exists to close.
 */

/** Where a problem is, so the editor can point at it. */
export interface TextProblem {
  /** 1-based, counting NEWLINES only — a semicolon does not start a new line. */
  readonly line: number;
  /** A catalogue key, with its parameters. Never a rendered sentence. */
  readonly key: string;
  readonly params?: Readonly<Record<string, string | number>>;
}

export type ParseResult = { graph: NodeGraph } | { problems: readonly TextProblem[] };

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Print one value the way the parser will read it back. */
function printValue(v: number | string | boolean): string {
  if (typeof v === "number") return String(v);
  if (typeof v === "boolean") return v ? "true" : "false";
  return JSON.stringify(v);
}

/**
 * The graph as text.
 *
 * ⚠ Deterministic: nodes in EVALUATION order, wires before parameters, and each
 * group in the type's own socket order. A printer whose output moved between
 * runs would make every graph unusable in a diff, which is half of why a text
 * view is worth having.
 */
export function printGraph(graph: NodeGraph): string {
  const order = evaluationOrder(graph) ?? graph.nodes;
  const lines: string[] = [];
  for (const n of order) {
    const def = nodeTypeOf(n.type);
    const parts: string[] = [];
    // Wires first, in the type's declared input order.
    for (const socket of def?.inputs ?? []) {
      const w = graph.wires.find((x) => x.to.node === n.id && x.to.socket === socket.name);
      if (w) parts.push(`${socket.name}: ${w.from.node}.${w.from.socket}`);
    }
    // ⚠ A wire whose target socket the TYPE does not declare still prints, or
    // the text would silently drop a wire the file legitimately holds (§17.8's
    // rule about unknown types, one level down).
    for (const w of graph.wires) {
      if (w.to.node !== n.id) continue;
      if ((def?.inputs ?? []).some((s) => s.name === w.to.socket)) continue;
      parts.push(`${w.to.socket}: ${w.from.node}.${w.from.socket}`);
    }
    for (const key of Object.keys(n.params).sort()) {
      parts.push(`${key}: ${printValue(n.params[key])}`);
    }
    const at = n.at ? ` @ ${n.at.x},${n.at.y}` : "";
    const lock = n.locked ? " [locked]" : "";
    const group = n.group ? ` [group:${n.group.replace(/[^A-Za-z0-9_-]/g, "_")}]` : "";
    lines.push(`${n.id} = ${n.type}(${parts.join(", ")})${at}${group}${lock}`);
  }
  return lines.join("\n");
}

/** Split into statements, remembering which LINE each came from. */
function statements(text: string): { text: string; line: number }[] {
  const out: { text: string; line: number }[] = [];
  text.split("\n").forEach((raw, i) => {
    // ⚠ A `#` comment runs to the end of the LINE, so it is stripped before the
    // semicolon split — otherwise `a = b() # note; c = d()` would parse the
    // comment's tail as a statement.
    const noComment = raw.split("#")[0];
    for (const piece of noComment.split(";")) {
      const s = piece.trim();
      if (s) out.push({ text: s, line: i + 1 });
    }
  });
  return out;
}

/** `n1.value` → a wire end, or null when it is not that shape. */
function socketRef(s: string): { node: string; socket: string } | null {
  const dot = s.indexOf(".");
  if (dot <= 0 || dot === s.length - 1) return null;
  const node = s.slice(0, dot);
  const socket = s.slice(dot + 1);
  return IDENT.test(node) && IDENT.test(socket) ? { node, socket } : null;
}

/** Read one argument value: a wire reference, or a literal. */
function readValue(
  raw: string,
): { wire: { node: string; socket: string } } | { value: number | string | boolean } | null {
  const s = raw.trim();
  if (!s) return null;
  const ref = socketRef(s);
  if (ref) return { wire: ref };
  if (s === "true") return { value: true };
  if (s === "false") return { value: false };
  if (/^-?\d+(\.\d+)?$/.test(s)) return { value: Number(s) };
  if (s.startsWith('"')) {
    try {
      const v = JSON.parse(s) as unknown;
      if (typeof v === "string") return { value: v };
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Split an argument list on commas that are not inside a string.
 *
 * ⚠ A hand-rolled split rather than `String.split(",")`, because a parameter
 * value may legitimately be a quoted string containing a comma — and the day one
 * does, a naive split cuts it in half and blames the drafter.
 */
function splitArgs(inner: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quoted = false;
  let start = 0;
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (quoted) {
      if (c === "\\") i++;
      else if (c === '"') quoted = false;
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === "," && depth === 0) {
      out.push(inner.slice(start, i));
      start = i + 1;
    }
  }
  out.push(inner.slice(start));
  return out.filter((s) => s.trim().length > 0);
}

const STATEMENT = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([A-Za-z_][A-Za-z0-9_]*)\s*\((.*)\)\s*(?:@\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*)?((?:\s*\[(?:locked|group:[A-Za-z0-9_-]+)\])*)\s*$/;

/**
 * Read a graph back from text.
 *
 * ⚠⚠ **Every problem is collected, not just the first.** A drafter who has
 * mistyped three lines should see three, or fixing the file becomes three
 * round trips. The editor points at each by line.
 *
 * ⚠ **The TYPE is not checked here** and that is deliberate: §17.8 requires a
 * node type this build has never heard of to survive, so the text of a graph
 * written by a newer build must parse. What refuses an unknown type is
 * evaluation, which says so with the node's name.
 */
export function parseGraph(text: string): ParseResult {
  const problems: TextProblem[] = [];
  const nodes: NodeInstance[] = [];
  const wires: Wire[] = [];
  const seen = new Set<string>();

  for (const st of statements(text)) {
    const m = STATEMENT.exec(st.text);
    if (!m) {
      problems.push({ line: st.line, key: "graphText.refuse.statement", params: { text: st.text } });
      continue;
    }
    const [, id, type, inner, ax, ay, rawTags] = m;
    if (seen.has(id)) {
      problems.push({ line: st.line, key: "graphText.refuse.duplicate", params: { id } });
      continue;
    }
    seen.add(id);

    const params: Record<string, number | string | boolean> = {};
    let bad = false;
    for (const arg of splitArgs(inner)) {
      const colon = arg.indexOf(":");
      if (colon <= 0) {
        problems.push({ line: st.line, key: "graphText.refuse.argument", params: { text: arg.trim() } });
        bad = true;
        continue;
      }
      const name = arg.slice(0, colon).trim();
      if (!IDENT.test(name)) {
        problems.push({ line: st.line, key: "graphText.refuse.name", params: { name } });
        bad = true;
        continue;
      }
      const read = readValue(arg.slice(colon + 1));
      if (!read) {
        problems.push({
          line: st.line,
          key: "graphText.refuse.value",
          params: { name, text: arg.slice(colon + 1).trim() },
        });
        bad = true;
        continue;
      }
      if ("wire" in read) wires.push({ from: read.wire, to: { node: id, socket: name } });
      else params[name] = read.value;
    }
    if (bad) continue;

    const locked = Boolean(rawTags && /\[locked\]/.test(rawTags));
    const groupMatch = rawTags ? /\[group:([A-Za-z0-9_-]+)\]/.exec(rawTags) : null;
    const node: NodeInstance = {
      id,
      type,
      params,
      ...(ax !== undefined && ay !== undefined ? { at: { x: Number(ax), y: Number(ay) } } : {}),
      ...(locked ? { locked: true } : {}),
      ...(groupMatch ? { group: groupMatch[1] } : {}),
    };
    nodes.push(node);
  }

  // ⚠ Checked AFTER every statement is read, so a wire may name a node declared
  // further down — the text is a graph, not a sequence, and requiring
  // declaration order would make it a different language from the model.
  for (const w of wires) {
    if (!seen.has(w.from.node)) {
      problems.push({ line: 0, key: "graphText.refuse.noNode", params: { id: w.from.node } });
    }
  }

  return problems.length ? { problems } : { graph: { nodes, wires } };
}

/**
 * Does `text` say exactly what `graph` is?
 *
 * ⚠⚠ **The editor's "has this been applied" test, and it has to be this rather
 * than "did the command run".** A text can be refused by the PARSER, or parse
 * and then be refused by EVALUATION — a cycle, an unknown node type — and in
 * both cases the drafter's text is still unapplied. Asking whether the graph now
 * matches the text answers all of them with one comparison, and it answers
 * correctly for the case where applying legitimately changed nothing.
 */
export function matchesGraph(text: string, graph: NodeGraph): boolean {
  const parsed = parseGraph(text);
  if ("problems" in parsed) return false;
  return printGraph(parsed.graph) === printGraph(graph);
}
