import type { BlockRefEntity } from "./entity";
import type { Drawing } from "./drawing";
import { columnCount, parseCellName, rowCount, type TableEntityFields } from "./tableEntity";

type Token =
  | { kind: "num"; value: number }
  | { kind: "ident"; raw: string }
  | { kind: "op"; op: "+" | "-" | "*" | "/" | "^" }
  | { kind: "lparen" }
  | { kind: "rparen" }
  | { kind: "comma" }
  | { kind: "colon" };

class FormulaEvalError extends Error {
  constructor(readonly code: "#CYCLE!" | "#REF!" | "#DIV/0!" | "#NAME?" | "#ERR!") {
    super(code);
  }
}

function tokenizeFormula(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
      i++;
      continue;
    }
    if ((ch >= "0" && ch <= "9") || (ch === "." && i + 1 < expr.length && expr[i + 1] >= "0" && expr[i + 1] <= "9")) {
      const start = i;
      while (i < expr.length && ((expr[i] >= "0" && expr[i] <= "9") || expr[i] === ".")) i++;
      if (i < expr.length && (expr[i] === "e" || expr[i] === "E")) {
        const expStart = i++;
        if (i < expr.length && (expr[i] === "+" || expr[i] === "-")) i++;
        let digits = 0;
        while (i < expr.length && expr[i] >= "0" && expr[i] <= "9") {
          i++;
          digits++;
        }
        if (digits === 0) i = expStart;
      }
      const value = Number(expr.slice(start, i));
      if (!Number.isFinite(value)) throw new FormulaEvalError("#ERR!");
      tokens.push({ kind: "num", value });
      continue;
    }
    if ((ch >= "A" && ch <= "Z") || (ch >= "a" && ch <= "z") || ch === "$" || ch === "_") {
      const start = i;
      while (
        i < expr.length &&
        ((expr[i] >= "A" && expr[i] <= "Z") ||
          (expr[i] >= "a" && expr[i] <= "z") ||
          (expr[i] >= "0" && expr[i] <= "9") ||
          expr[i] === "$" ||
          expr[i] === "_")
      ) {
        i++;
      }
      tokens.push({ kind: "ident", raw: expr.slice(start, i) });
      continue;
    }
    if (ch === "+" || ch === "-" || ch === "*" || ch === "/" || ch === "^") {
      tokens.push({ kind: "op", op: ch });
      i++;
      continue;
    }
    if (ch === "(") {
      tokens.push({ kind: "lparen" });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ kind: "rparen" });
      i++;
      continue;
    }
    if (ch === ",") {
      tokens.push({ kind: "comma" });
      i++;
      continue;
    }
    if (ch === ":") {
      tokens.push({ kind: "colon" });
      i++;
      continue;
    }
    throw new FormulaEvalError("#ERR!");
  }
  return tokens;
}

function parseRef(raw: string): { row: number; col: number } | null {
  return parseCellName(raw.replace(/\$/g, ""));
}

function formatFormulaNumber(value: number): string {
  if (!Number.isFinite(value)) return "#DIV/0!";
  const cleaned = Number(value.toFixed(6));
  return Object.is(cleaned, -0) ? "0" : String(cleaned);
}

function cellNumericValue(
  table: TableEntityFields,
  row: number,
  col: number,
  visited: Set<string>,
): number | null {
  if (row < 0 || col < 0 || row >= rowCount(table) || col >= columnCount(table)) {
    throw new FormulaEvalError("#REF!");
  }
  const raw = (table.cells[row]?.[col] ?? "").trim();
  if (!raw) return null;
  if (raw.startsWith("=")) {
    const out = evaluateTableCell(table, row, col, visited);
    if (out === "#CYCLE!" || out === "#REF!" || out === "#DIV/0!" || out === "#NAME?" || out === "#ERR!") {
      throw new FormulaEvalError(out);
    }
    const n = Number(out);
    return Number.isFinite(n) ? n : null;
  }
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

class FormulaParser {
  private pos = 0;

  constructor(
    private readonly tokens: Token[],
    private readonly table: TableEntityFields,
    private readonly visited: Set<string>,
  ) {}

  parseAll(): number {
    if (this.tokens.length === 0) return 0;
    const result = this.parseAddSub();
    if (this.pos < this.tokens.length) throw new FormulaEvalError("#ERR!");
    return result;
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private next(): Token | undefined {
    return this.tokens[this.pos++];
  }

  private parseAddSub(): number {
    let left = this.parseMulDiv();
    for (;;) {
      const tok = this.peek();
      if (tok?.kind === "op" && (tok.op === "+" || tok.op === "-")) {
        this.pos++;
        const right = this.parseMulDiv();
        left = tok.op === "+" ? left + right : left - right;
      } else {
        return left;
      }
    }
  }

  private parseMulDiv(): number {
    let left = this.parsePower();
    for (;;) {
      const tok = this.peek();
      if (tok?.kind === "op" && (tok.op === "*" || tok.op === "/")) {
        this.pos++;
        const right = this.parsePower();
        if (tok.op === "/") {
          if (right === 0) throw new FormulaEvalError("#DIV/0!");
          left /= right;
        } else {
          left *= right;
        }
      } else {
        return left;
      }
    }
  }

  private parsePower(): number {
    const base = this.parseUnary();
    const tok = this.peek();
    if (tok?.kind === "op" && tok.op === "^") {
      this.pos++;
      const exp = this.parsePower();
      return Math.pow(base, exp);
    }
    return base;
  }

  private parseUnary(): number {
    const tok = this.peek();
    if (tok?.kind === "op" && (tok.op === "+" || tok.op === "-")) {
      this.pos++;
      const v = this.parseUnary();
      return tok.op === "-" ? -v : v;
    }
    return this.parsePrimary();
  }

  private parsePrimary(): number {
    const tok = this.next();
    if (!tok) throw new FormulaEvalError("#ERR!");
    if (tok.kind === "num") return tok.value;
    if (tok.kind === "lparen") {
      const val = this.parseAddSub();
      const close = this.next();
      if (close?.kind !== "rparen") throw new FormulaEvalError("#ERR!");
      return val;
    }
    if (tok.kind === "ident") {
      if (this.peek()?.kind === "lparen") {
        return this.parseFunctionCall(tok.raw.toUpperCase());
      }
      const ref = parseRef(tok.raw);
      if (!ref) throw new FormulaEvalError("#NAME?");
      return cellNumericValue(this.table, ref.row, ref.col, this.visited) ?? 0;
    }
    throw new FormulaEvalError("#ERR!");
  }

  private static readonly KNOWN_FUNCTIONS = new Set([
    "SUM",
    "AVERAGE",
    "AVG",
    "COUNT",
    "MIN",
    "MAX",
    "ROUND",
  ]);

  private parseFunctionCall(name: string): number {
    if (!FormulaParser.KNOWN_FUNCTIONS.has(name)) {
      throw new FormulaEvalError("#NAME?");
    }
    this.next(); // consume "("
    const nums: number[] = [];
    const positionalArgs: number[] = [];

    if (this.peek()?.kind !== "rparen") {
      for (;;) {
        const cur = this.tokens[this.pos];
        const nextTok = this.tokens[this.pos + 1];
        const thirdTok = this.tokens[this.pos + 2];
        if (cur?.kind === "ident" && nextTok?.kind === "colon" && thirdTok?.kind === "ident") {
          const start = parseRef(cur.raw);
          const end = parseRef(thirdTok.raw);
          if (!start || !end) throw new FormulaEvalError("#REF!");
          this.pos += 3;
          const r0 = Math.min(start.row, end.row);
          const r1 = Math.max(start.row, end.row);
          const c0 = Math.min(start.col, end.col);
          const c1 = Math.max(start.col, end.col);
          for (let r = r0; r <= r1; r++) {
            for (let c = c0; c <= c1; c++) {
              const v = cellNumericValue(this.table, r, c, this.visited);
              if (v !== null) nums.push(v);
            }
          }
        } else {
          const v = this.parseAddSub();
          nums.push(v);
          positionalArgs.push(v);
        }
        const sep = this.peek();
        if (sep?.kind === "comma") {
          this.pos++;
          continue;
        }
        break;
      }
    }

    const close = this.next();
    if (close?.kind !== "rparen") throw new FormulaEvalError("#ERR!");

    switch (name) {
      case "SUM":
        return nums.reduce((acc, v) => acc + v, 0);
      case "AVERAGE":
      case "AVG":
        if (nums.length === 0) throw new FormulaEvalError("#DIV/0!");
        return nums.reduce((acc, v) => acc + v, 0) / nums.length;
      case "COUNT":
        return nums.length;
      case "MIN":
        return nums.length === 0 ? 0 : Math.min(...nums);
      case "MAX":
        return nums.length === 0 ? 0 : Math.max(...nums);
      case "ROUND": {
        if (positionalArgs.length === 0 || positionalArgs.length > 2) {
          throw new FormulaEvalError("#ERR!");
        }
        const factor = Math.pow(10, Math.trunc(positionalArgs[1] ?? 0));
        return Math.round(positionalArgs[0] * factor) / factor;
      }
      default:
        throw new FormulaEvalError("#NAME?");
    }
  }
}

/**
 * Evaluate a single table cell. Non-formula cells return their raw string;
 * cells starting with `=` are evaluated safely without `eval`, returning a
 * formatted number or spreadsheet error token (`#CYCLE!`, `#REF!`, `#DIV/0!`,
 * `#NAME?`, `#ERR!`).
 */
export function evaluateTableCell(
  table: TableEntityFields,
  row: number,
  col: number,
  visited: Set<string> = new Set(),
): string {
  const raw = table.cells[row]?.[col] ?? "";
  if (!raw.startsWith("=")) return raw;
  const key = [row, col].join(":");
  if (visited.has(key)) return "#CYCLE!";
  const nextVisited = new Set(visited);
  nextVisited.add(key);
  try {
    const tokens = tokenizeFormula(raw.slice(1));
    const value = new FormulaParser(tokens, table, nextVisited).parseAll();
    return formatFormulaNumber(value);
  } catch (err) {
    if (err instanceof FormulaEvalError) return err.code;
    return "#ERR!";
  }
}

function escapeCsvCell(value: string): string {
  if (
    value.includes(",") ||
    value.includes("\"") ||
    value.includes("\n") ||
    value.includes("\r")
  ) {
    return `"${value.replace(/"/g, "\"\"")}"`;
  }
  return value;
}

/** Serialize a table to RFC 4180 CSV text, evaluating formulas by default. */
export function tableToCsv(table: TableEntityFields, evaluateFormulas = true): string {
  const rows = rowCount(table);
  const cols = columnCount(table);
  const lines: string[] = [];
  for (let r = 0; r < rows; r++) {
    const rowOut: string[] = [];
    for (let c = 0; c < cols; c++) {
      const value = evaluateFormulas
        ? evaluateTableCell(table, r, c)
        : (table.cells[r]?.[c] ?? "");
      rowOut.push(escapeCsvCell(value));
    }
    lines.push(rowOut.join(","));
  }
  return lines.join("\n");
}

/** Parse RFC 4180 CSV text into a rectangular cell matrix. */
export function parseCsvToCells(csv: string): string[][] {
  const normalized = csv.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (inQuotes) {
      if (ch === "\"") {
        if (normalized[i + 1] === "\"") {
          field += "\"";
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === "\"") {
      inQuotes = true;
    } else if (ch === ",") {
      currentRow.push(field);
      field = "";
    } else if (ch === "\n") {
      currentRow.push(field);
      rows.push(currentRow);
      currentRow = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || currentRow.length > 0) {
    currentRow.push(field);
    rows.push(currentRow);
  }
  if (rows.length === 0) return [[""]];
  const width = Math.max(1, ...rows.map((r) => r.length));
  return rows.map((r) => {
    const padded = r.slice();
    while (padded.length < width) padded.push("");
    return padded;
  });
}

export interface BomScheduleData {
  cells: string[][];
  totalInstances: number;
  uniqueItems: number;
}

/**
 * Aggregate all visible/active block references in a drawing into a Bill of
 * Materials matrix with a live `=SUM(...)` / `=COUNT(...)` summary row.
 */
export function buildBomTableRows(drawing: Drawing): BomScheduleData {
  const groups = new Map<
    string,
    { blockName: string; layerName: string; attributes: string; qty: number }
  >();
  let totalInstances = 0;

  for (const entity of drawing.all()) {
    if (entity.type !== "blockref") continue;
    const ref = entity as BlockRefEntity;
    const def = drawing.block(ref.definitionId);
    const blockName = def?.name ?? ref.definitionId;
    const layerName = drawing.layer(ref.layerId)?.name ?? ref.layerId;
    const attrEntries = ref.attributes
      ? Object.entries(ref.attributes)
          .filter(([, v]) => v.trim().length > 0)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, v]) => [k, v].join("="))
      : [];
    const attributes = attrEntries.length > 0 ? attrEntries.join(", ") : "-";
    const key = [blockName, layerName, attributes].join("\0");
    const existing = groups.get(key);
    if (existing) existing.qty += 1;
    else groups.set(key, { blockName, layerName, attributes, qty: 1 });
    totalInstances += 1;
  }

  const sorted = [...groups.values()].sort(
    (a, b) => a.blockName.localeCompare(b.blockName) || a.layerName.localeCompare(b.layerName),
  );

  const cells: string[][] = [
    ["BILL OF MATERIALS", "", "", "", ""],
    ["Item", "Block", "Layer", "Attributes", "Qty"],
  ];

  sorted.forEach((entry, idx) => {
    cells.push([
      String(idx + 1),
      entry.blockName,
      entry.layerName,
      entry.attributes,
      String(entry.qty),
    ]);
  });

  if (sorted.length > 0) {
    const lastDataRow1Based = 2 + sorted.length;
    cells.push([
      "",
      "TOTAL",
      "",
      `=COUNT(E3:E${lastDataRow1Based})`,
      `=SUM(E3:E${lastDataRow1Based})`,
    ]);
  } else {
    cells.push(["-", "-", "-", "-", "0"]);
  }

  return { cells, totalInstances, uniqueItems: sorted.length };
}
