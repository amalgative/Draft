import { t } from "../i18n/t";
import type { DirEntry } from "../ui/common/fileDialogModel";
import type { FileHandleLike } from "./browserHandles";
import { idbTable, type IdbFactoryLike } from "./idbTable";

/**
 * Chromium File System Access directory handles (`fsadir:<id>/<root>[/<rel>]`)
 * for browser-native plugin folders and folder-scoped relative XREFs.
 */
export const FSA_DIR_PREFIX = "fsadir:";

export interface DirHandleLike {
  readonly kind?: "directory";
  readonly name: string;
  values(): AsyncIterable<FileHandleLike | DirHandleLike>;
  getFileHandle(name: string): Promise<FileHandleLike>;
  getDirectoryHandle(name: string): Promise<DirHandleLike>;
  isSameEntry(other: DirHandleLike): Promise<boolean>;
  queryPermission?(o: { mode: "read" | "readwrite" }): Promise<PermissionState>;
  requestPermission?(o: { mode: "read" | "readwrite" }): Promise<PermissionState>;
}

interface NativeDirPickers {
  showDirectoryPicker?(o?: { mode?: "read" | "readwrite" }): Promise<DirHandleLike>;
}

const dirPickers = (): NativeDirPickers => globalThis as unknown as NativeDirPickers;

export function nativeDirsAvailable(): boolean {
  return typeof dirPickers().showDirectoryPicker === "function";
}

export function isBrowserDirPath(path: string): boolean {
  return path.startsWith(FSA_DIR_PREFIX);
}

export interface ParsedBrowserDirPath {
  readonly id: string;
  readonly rootName: string;
  readonly relSegments: readonly string[];
}

export function parseBrowserDirPath(path: string): ParsedBrowserDirPath | null {
  if (!isBrowserDirPath(path)) return null;
  const rest = path.slice(FSA_DIR_PREFIX.length);
  const parts = rest.split("/");
  if (parts.length < 2) return null;
  const id = parts[0]!;
  const rootName = parts[1]!;
  if (!id || !rootName) return null;
  const relSegments = parts.slice(2);
  for (const seg of relSegments) {
    if (!seg || seg === "." || seg === "..") return null;
  }
  return { id, rootName, relSegments };
}

export function browserDirPath(id: string, rootName: string, relSegments: readonly string[] = []): string {
  const safeRoot = rootName.replace(/[\\/]/g, "_");
  const tail = relSegments.map((s) => encodeURIComponent(s).replace(/%2F/gi, "_"));
  return [FSA_DIR_PREFIX + id, safeRoot, ...tail].join("/");
}

export interface DirHandleRecord {
  readonly id: string;
  readonly path: string;
  readonly handle: DirHandleLike;
  readonly usedAt: number;
}

export interface DirHandleRecords {
  put(record: DirHandleRecord): Promise<void>;
  get(id: string): Promise<DirHandleRecord | null>;
  list(): Promise<DirHandleRecord[]>;
  delete(id: string): Promise<void>;
}

export const DIR_DB = "amalgative-draft-dirs";
export const DIR_DB_VERSION = 1;
export const DIR_STORE = "dirs";
export const KEEP_DIRS = 16;

export function indexedDbDirs(factory: () => IdbFactoryLike = () => indexedDB): DirHandleRecords {
  const inTx = idbTable(factory, {
    database: DIR_DB,
    version: DIR_DB_VERSION,
    store: DIR_STORE,
    keyPath: "id",
    blocked: () => t("recovery.refuse.blocked"),
  });
  return {
    put: (record) => inTx("readwrite", (s) => s.put(record), () => undefined),
    get: (id) => inTx("readonly", (s) => s.get(id), (r) => (r?.result ?? null) as DirHandleRecord | null),
    list: () => inTx("readonly", (s) => s.getAll(), (r) => (r?.result ?? []) as DirHandleRecord[]),
    delete: (id) => inTx("readwrite", (s) => s.delete(id), () => undefined),
  };
}

let dirStore: DirHandleRecords | null = null;
const theDirStore = (): DirHandleRecords | null => {
  if (dirStore) return dirStore;
  if (typeof indexedDB === "undefined") return null;
  dirStore = indexedDbDirs();
  return dirStore;
};

/** Test seam: override the persisted directory-handle store. */
export function useDirHandleStore(records: DirHandleRecords | null): void {
  dirStore = records;
}

const liveDirs = new Map<string, { readonly handle: DirHandleLike; readonly path: string }>();

/** Test seam: forget all in-memory directory handles. */
export function resetBrowserDirsForTest(): void {
  liveDirs.clear();
}

let dirCounter = 0;
function newDirId(): string {
  dirCounter += 1;
  return `${Date.now().toString(36)}d${dirCounter.toString(36)}`;
}

async function ensureDirPermission(handle: DirHandleLike): Promise<boolean> {
  if (!handle.queryPermission && !handle.requestPermission) return true;
  const cur = await handle.queryPermission?.({ mode: "read" });
  if (cur === "granted") return true;
  const next = await handle.requestPermission?.({ mode: "read" });
  return next === "granted";
}

async function dirHandleForId(id: string): Promise<DirHandleLike | null> {
  const cached = liveDirs.get(id);
  if (cached) return cached.handle;
  const store = theDirStore();
  if (!store) return null;
  const rec = await store.get(id).catch(() => null);
  if (!rec) return null;
  liveDirs.set(id, { handle: rec.handle, path: rec.path });
  return rec.handle;
}

/** Remember a picked directory handle (reusing existing id via `isSameEntry`). */
export async function rememberBrowserDirHandle(handle: DirHandleLike): Promise<string> {
  for (const [id, entry] of liveDirs) {
    if (await entry.handle.isSameEntry(handle).catch(() => false)) {
      return browserDirPath(id, handle.name);
    }
  }
  const store = theDirStore();
  if (store) {
    const existing = await store.list().catch(() => []);
    for (const rec of existing) {
      if (await rec.handle.isSameEntry(handle).catch(() => false)) {
        liveDirs.set(rec.id, { handle: rec.handle, path: rec.path });
        await store.put({ ...rec, usedAt: Date.now() }).catch(() => undefined);
        return browserDirPath(rec.id, handle.name);
      }
    }
  }
  const id = newDirId();
  const path = browserDirPath(id, handle.name);
  liveDirs.set(id, { handle, path });
  if (store) {
    await store.put({ id, path, handle, usedAt: Date.now() }).catch(() => undefined);
    const all = await store.list().catch(() => []);
    if (all.length > KEEP_DIRS) {
      all.sort((a, b) => b.usedAt - a.usedAt);
      for (const stale of all.slice(KEEP_DIRS)) {
        await store.delete(stale.id).catch(() => undefined);
      }
    }
  }
  return path;
}

/** Prompt the user to pick a directory via Chromium's `showDirectoryPicker`. */
export async function pickBrowserDirectory(): Promise<string | null> {
  const picker = dirPickers().showDirectoryPicker;
  if (typeof picker !== "function") return null;
  let handle: DirHandleLike;
  try {
    handle = await picker({ mode: "read" });
  } catch (e) {
    if ((e as { name?: unknown } | null)?.name === "AbortError") return null;
    throw e;
  }
  return await rememberBrowserDirHandle(handle);
}

async function resolveDirNode(parsed: ParsedBrowserDirPath): Promise<DirHandleLike | null> {
  const root = await dirHandleForId(parsed.id);
  if (!root || !(await ensureDirPermission(root))) return null;
  let cur = root;
  for (const seg of parsed.relSegments) {
    cur = await cur.getDirectoryHandle(decodeURIComponent(seg));
  }
  return cur;
}

export async function isDirInBrowser(path: string): Promise<boolean> {
  const parsed = parseBrowserDirPath(path);
  if (!parsed) return false;
  try {
    const node = await resolveDirNode(parsed);
    return node !== null;
  } catch {
    return false;
  }
}

export async function listDirInBrowser(path: string): Promise<DirEntry[]> {
  const parsed = parseBrowserDirPath(path);
  if (!parsed) return [];
  const dir = await resolveDirNode(parsed);
  if (!dir) return [];
  const entries: DirEntry[] = [];
  for await (const child of dir.values()) {
    const isDir = "getDirectoryHandle" in child && (child as DirHandleLike).kind !== undefined
      ? (child as DirHandleLike).kind === "directory"
      : "values" in child;
    const decodedRel = parsed.relSegments.map((s) => decodeURIComponent(s));
    const entryPath = browserDirPath(parsed.id, parsed.rootName, [...decodedRel, child.name]);
    let size = 0;
    if (!isDir) {
      const f = await (child as FileHandleLike).getFile().catch(() => null);
      if (f && "size" in f && typeof (f as { size?: unknown }).size === "number") {
        size = (f as { size: number }).size;
      } else if (f) {
        size = (await f.arrayBuffer().catch(() => new ArrayBuffer(0))).byteLength;
      }
    }
    entries.push({
      name: child.name,
      path: entryPath,
      isDir,
      size,
      modified: 0,
      hidden: child.name.startsWith("."),
    });
  }
  return entries;
}

export async function readBrowserDirFileBytes(path: string): Promise<Uint8Array> {
  const parsed = parseBrowserDirPath(path);
  if (!parsed || parsed.relSegments.length === 0) {
    throw new Error(t("browserFiles.refuse.notChosen", { name: path.split(/[\\/]/).pop() || path }));
  }
  const parentParsed: ParsedBrowserDirPath = {
    id: parsed.id,
    rootName: parsed.rootName,
    relSegments: parsed.relSegments.slice(0, -1),
  };
  const dir = await resolveDirNode(parentParsed);
  if (!dir) {
    throw new Error(t("browserFiles.refuse.notChosen", { name: path.split(/[\\/]/).pop() || path }));
  }
  const fileName = decodeURIComponent(parsed.relSegments[parsed.relSegments.length - 1]!);
  const fh = await dir.getFileHandle(fileName);
  const file = await fh.getFile();
  return new Uint8Array(await file.arrayBuffer());
}

/**
 * Resolve a relative reference path (`relPath`, e.g. `details/col.amdr` or `../sub/part.dxf`)
 * against a `fsadir:` host path (`fsadir:<id>/Root/sub/main.amdr`).
 * Returns `null` if `hostPath` is not a `fsadir:` path, `relPath` is absolute/UNC,
 * or normalization would escape above the granted folder root.
 */
export function resolveRelativeInBrowserDir(hostPath: string, relPath: string): string | null {
  const host = parseBrowserDirPath(hostPath);
  if (!host || host.relSegments.length === 0) return null;
  if (/^(?:[a-zA-Z]:|[\\/]|mem:|fsa:|fsadir:)/.test(relPath)) return null;

  const stack = host.relSegments.slice(0, -1).map((s) => decodeURIComponent(s));
  for (const part of relPath.split(/[\\/]+/)) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (stack.length === 0) return null;
      stack.pop();
      continue;
    }
    stack.push(part);
  }
  if (stack.length === 0) return null;
  return browserDirPath(host.id, host.rootName, stack);
}
