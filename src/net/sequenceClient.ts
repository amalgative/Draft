import { t } from "../i18n/t";
import { wsToHttpBase } from "./serverAuth";

/**
 * HTTP client for Amalgative Sequence Remote MCP (`/mcp`, JSON-RPC 2.0 `tools/call`).
 * Reads and writes live Sequence sheet snapshots & cells using vouched user sessions.
 */

export interface SequenceSheetColumn {
  readonly id: string;
  readonly name: string;
  readonly index: number;
}

export interface SequenceSheetRow {
  readonly id: string;
  readonly index: number;
}

export interface SequenceSheetSnapshot {
  readonly roomId: string;
  readonly sheetId: string;
  readonly title?: string;
  readonly columns: readonly SequenceSheetColumn[];
  readonly rows: readonly SequenceSheetRow[];
  readonly grid: readonly (readonly string[])[];
}

export interface SequenceCellWrite {
  readonly rowId: string;
  readonly columnId: string;
  readonly value: string | number | boolean | null;
}

export class SequenceClientError extends Error {
  readonly status: number;
  constructor(message: string, status = 0) {
    super(message);
    this.status = status;
  }
}

function normalizeServer(serverUrl: string): string {
  return wsToHttpBase(serverUrl.trim() || "http://localhost:8080").replace(/\/+$/, "");
}

async function callMcpTool<T>(
  serverUrl: string,
  token: string,
  toolName: string,
  args: Record<string, unknown>,
): Promise<T> {
  const base = normalizeServer(serverUrl);
  const res = await fetch(`${base}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token.trim() ? { Authorization: `Bearer ${token.trim()}` } : {}),
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: `${toolName}-${Date.now()}`,
      method: "tools/call",
      params: { name: toolName, arguments: args },
    }),
  });
  if (!res.ok) {
    let msg = t("seqSync.refuse.httpStatus", { status: String(res.status) });
    try {
      const err = (await res.json()) as { error?: { message?: string } | string };
      if (typeof err.error === "string") msg = err.error;
      else if (err.error?.message) msg = err.error.message;
    } catch {
      // ignore non-JSON body
    }
    throw new SequenceClientError(msg, res.status);
  }
  const rpc = (await res.json()) as {
    error?: { message?: string };
    result?: {
      structuredContent?: T;
      content?: { type?: string; text?: string }[];
      isError?: boolean;
    };
  };
  if (rpc.error?.message) throw new SequenceClientError(rpc.error.message);
  if (rpc.result?.isError) {
    const firstText = rpc.result.content?.find((c) => typeof c.text === "string")?.text;
    throw new SequenceClientError(firstText || `MCP tool ${toolName} returned an error`);
  }
  if (rpc.result?.structuredContent !== undefined) return rpc.result.structuredContent;
  const textPart = rpc.result?.content?.find((c) => typeof c.text === "string")?.text;
  if (textPart) {
    try {
      return JSON.parse(textPart) as T;
    } catch {
      return { text: textPart } as unknown as T;
    }
  }
  return (rpc.result ?? {}) as unknown as T;
}

interface RawSnapshot {
  readonly roomId?: string;
  readonly sheetId?: string;
  readonly title?: string;
  readonly name?: string;
  readonly columns?: readonly { id?: string; columnId?: string; name?: string; title?: string }[];
  readonly rows?: readonly { id?: string; rowId?: string; cells?: Record<string, unknown> }[];
  readonly cells?: readonly { rowId?: string; columnId?: string; value?: unknown; display?: unknown }[];
}

/**
 * Normalize a raw `sheet.readSnapshot` MCP payload into uniform columns, rows, and string grid.
 */
export function normalizeSequenceSnapshot(
  raw: RawSnapshot,
  roomId: string,
  sheetId: string,
): SequenceSheetSnapshot {
  const colsRaw = Array.isArray(raw.columns) ? raw.columns : [];
  const columns: SequenceSheetColumn[] = colsRaw.map((c, index) => ({
    id: String(c.id ?? c.columnId ?? `col-${index + 1}`),
    name: String(c.name ?? c.title ?? `Col ${index + 1}`),
    index,
  }));
  const rowsRaw = Array.isArray(raw.rows) ? raw.rows : [];
  const rows: SequenceSheetRow[] = rowsRaw.map((r, index) => ({
    id: String(r.id ?? r.rowId ?? `row-${index + 1}`),
    index,
  }));

  const cellMap = new Map<string, string>();
  if (Array.isArray(raw.cells)) {
    for (const c of raw.cells) {
      if (!c.rowId || !c.columnId) continue;
      const val = c.display ?? c.value ?? "";
      cellMap.set(`${c.rowId}::${c.columnId}`, String(val ?? ""));
    }
  }
  rowsRaw.forEach((r, rIdx) => {
    const rId = rows[rIdx]!.id;
    if (r.cells && typeof r.cells === "object") {
      for (const [cId, val] of Object.entries(r.cells)) {
        cellMap.set(`${rId}::${cId}`, val === null || val === undefined ? "" : String(val));
      }
    }
  });

  const grid: string[][] = [];
  if (columns.length > 0) {
    grid.push(columns.map((c) => c.name));
  }
  for (const r of rows) {
    grid.push(columns.map((c) => cellMap.get(`${r.id}::${c.id}`) ?? ""));
  }
  return {
    roomId: raw.roomId ?? roomId,
    sheetId: raw.sheetId ?? sheetId,
    ...(raw.title || raw.name ? { title: String(raw.title ?? raw.name) } : {}),
    columns,
    rows,
    grid,
  };
}

/** Read a live Sequence sheet snapshot via `POST /mcp` (`sheet.readSnapshot`). */
export async function readSequenceSheet(
  serverUrl: string,
  token: string,
  params: { roomId: string; sheetId: string },
): Promise<SequenceSheetSnapshot> {
  const raw = await callMcpTool<RawSnapshot>(serverUrl, token, "sheet.readSnapshot", {
    roomId: params.roomId.trim(),
    sheetId: params.sheetId.trim(),
  });
  return normalizeSequenceSnapshot(raw, params.roomId.trim(), params.sheetId.trim());
}

/** Write cells into a Sequence sheet sequentially via `sheet.writeCell`. */
export async function writeSequenceCells(
  serverUrl: string,
  token: string,
  params: { roomId: string; sheetId: string; writes: readonly SequenceCellWrite[] },
): Promise<{ written: number }> {
  let written = 0;
  for (const w of params.writes) {
    await callMcpTool(serverUrl, token, "sheet.writeCell", {
      roomId: params.roomId.trim(),
      sheetId: params.sheetId.trim(),
      rowId: w.rowId,
      columnId: w.columnId,
      value: w.value,
    });
    written++;
  }
  return { written };
}

/**
 * Extract numeric parameter assignments from a Sequence snapshot:
 * skips the header row (if present), reads column 0 as parameter name and column 1 as number.
 */
export function extractParameterPairs(
  snapshot: SequenceSheetSnapshot,
): { readonly name: string; readonly value: number }[] {
  const startRow = snapshot.columns.length > 0 ? 1 : 0;
  const out: { readonly name: string; readonly value: number }[] = [];
  for (let i = startRow; i < snapshot.grid.length; i++) {
    const row = snapshot.grid[i];
    if (!row || row.length < 2) continue;
    const name = row[0]!.trim();
    const num = Number(row[1]!.trim());
    if (name && Number.isFinite(num)) {
      out.push({ name, value: num });
    }
  }
  return out;
}

/**
 * Build Sequence `sheet.writeCell` payloads aligning a 2D table of strings onto
 * an existing Sequence snapshot's `(rowId, columnId)` coordinates.
 */
export function tableRowsToSequenceWrites(
  rows: readonly (readonly string[])[],
  snapshot: SequenceSheetSnapshot,
  skipHeaderRow = true,
): SequenceCellWrite[] {
  const sourceStart = skipHeaderRow && snapshot.columns.length > 0 && rows.length > 1 ? 1 : 0;
  const writes: SequenceCellWrite[] = [];
  const maxRows = Math.min(rows.length - sourceStart, snapshot.rows.length);
  for (let r = 0; r < maxRows; r++) {
    const targetRow = snapshot.rows[r]!;
    const sourceRow = rows[sourceStart + r]!;
    const maxCols = Math.min(sourceRow.length, snapshot.columns.length);
    for (let c = 0; c < maxCols; c++) {
      const raw = sourceRow[c] ?? "";
      const asNum = raw.trim() !== "" && Number.isFinite(Number(raw)) ? Number(raw) : raw;
      writes.push({
        rowId: targetRow.id,
        columnId: snapshot.columns[c]!.id,
        value: asNum,
      });
    }
  }
  return writes;
}

/**
 * Push a full 2D grid (row 0 = headers, rows 1..N = records) to Amalgative Sequence.
 * Attempts the atomic batch `sheet.upsertGrid` MCP tool first (1 RPC, 1 undo step,
 * auto-provisions columns/rows), and gracefully falls back to `sheet.readSnapshot`
 * + `sheet.writeCell` when connected to an older Sequence server.
 */
export async function upsertSequenceGrid(
  serverUrl: string,
  token: string,
  params: {
    readonly roomId: string;
    readonly sheetId: string;
    readonly grid: readonly (readonly string[])[];
    readonly keyColumn?: string;
    readonly readOnlyColumns?: readonly string[];
  },
): Promise<{ readonly written: number; readonly mode: "batch" | "cellFallback" }> {
  const headers = params.grid[0] ?? [];
  const dataRows = params.grid.slice(1).map((row) =>
    row.map((raw) => (raw.trim() !== "" && Number.isFinite(Number(raw)) ? Number(raw) : raw)),
  );
  if (headers.length === 0 || dataRows.length === 0) {
    return { written: 0, mode: "batch" };
  }

  try {
    const res = await callMcpTool<{ written?: number; rowsUpserted?: number; cellsWritten?: number }>(
      serverUrl,
      token,
      "sheet.upsertGrid",
      {
        roomId: params.roomId.trim(),
        sheetId: params.sheetId.trim(),
        headers,
        rows: dataRows,
        ...(params.keyColumn ? { keyColumn: params.keyColumn } : {}),
        ...(params.readOnlyColumns && params.readOnlyColumns.length > 0
          ? { readOnlyColumns: params.readOnlyColumns }
          : {}),
      },
    );
    const written =
      typeof res.cellsWritten === "number"
        ? res.cellsWritten
        : typeof res.written === "number"
          ? res.written
          : typeof res.rowsUpserted === "number"
            ? res.rowsUpserted * headers.length
            : dataRows.length * headers.length;
    return { written, mode: "batch" };
  } catch (err) {
    // Only fall back when the remote MCP server doesn't implement `sheet.upsertGrid` yet;
    // propagate auth/network failures directly.
    if (err instanceof SequenceClientError && (err.status === 401 || err.status === 403)) {
      throw err;
    }
    const snap = await readSequenceSheet(serverUrl, token, {
      roomId: params.roomId,
      sheetId: params.sheetId,
    });
    const writes = tableRowsToSequenceWrites(params.grid, snap, true);
    if (writes.length === 0) return { written: 0, mode: "cellFallback" };
    const res = await writeSequenceCells(serverUrl, token, {
      roomId: params.roomId,
      sheetId: params.sheetId,
      writes,
    });
    return { written: res.written, mode: "cellFallback" };
  }
}
