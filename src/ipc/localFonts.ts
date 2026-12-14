import { primaryFamily } from "../engine/export/fontFamily";
import { hasTauri } from "./commands";

/**
 * Browser font discovery and loading:
 * - Chromium Local Font Access (`window.queryLocalFonts()`), behind a user gesture + permission prompt.
 * - Universal local font file loading (`FontFace` + optional SFNT bytes for web PDF plotting)
 *   for Safari, Firefox, and Chromium alike.
 */

interface LocalFontFaceLike {
  readonly family?: unknown;
}

type LocalFontWindow = Window & {
  queryLocalFonts?: () => Promise<readonly LocalFontFaceLike[]>;
};

export type LocalFontRequestResult =
  | { readonly status: "loaded"; readonly families: readonly string[] }
  | { readonly status: "denied" }
  | { readonly status: "unsupported" };

export type LoadFontFileResult =
  | { readonly status: "loaded"; readonly family: string }
  | { readonly status: "failed" };

export interface WebFontBytes {
  readonly matched: string;
  readonly path: string;
  readonly bytes: Uint8Array;
}

let cachedBrowserFonts: readonly string[] | null = null;
const uploadedFamilies = new Map<string, string>();
const uploadedFontBytes = new Map<string, WebFontBytes>();
const listeners = new Set<(families: readonly string[]) => void>();

/** Deduplicate, clean, drop macOS private `.` families, and sort alphabetically. */
export function extractLocalFamilies(faces: Iterable<LocalFontFaceLike>): string[] {
  const seen = new Map<string, string>();
  for (const face of faces) {
    if (typeof face.family !== "string") continue;
    const clean = face.family.replace(/["']/g, "").trim();
    if (!clean || clean.startsWith(".")) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) seen.set(key, clean);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

function mergedWebFonts(): string[] {
  const seen = new Map<string, string>();
  for (const family of cachedBrowserFonts ?? []) {
    const clean = family.replace(/["']/g, "").trim();
    if (clean && !clean.startsWith(".") && !seen.has(clean.toLowerCase())) {
      seen.set(clean.toLowerCase(), clean);
    }
  }
  for (const [key, family] of uploadedFamilies) {
    if (!seen.has(key)) seen.set(key, family);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

/** True for raw OpenType/TrueType SFNT bytes (embeddable by `pdf-lib`/`fontkit`). */
export function isSfntFontBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = view.getUint32(0, false);
  return tag === 0x00010000 || tag === 0x4f54544f || tag === 0x74727565;
}

function cleanFamilyName(raw: string): string {
  return raw
    .replace(/[\u0000-\u001f"']/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function decodeNameBytes(bytes: Uint8Array, utf16Be: boolean): string {
  if (!utf16Be) {
    let out = "";
    for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]!);
    return out;
  }
  let out = "";
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    out += String.fromCharCode((bytes[i]! << 8) | bytes[i + 1]!);
  }
  return out;
}

/**
 * Extract the family name from an OpenType/TrueType `name` table when present.
 * Prefers Typographic Family (`nameID = 16`) over Font Family (`nameID = 1`),
 * and Windows/Unicode UTF-16BE records over MacRoman.
 */
export function readOpenTypeFamilyName(bytes: Uint8Array): string | null {
  if (!isSfntFontBytes(bytes)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const numTables = view.getUint16(4, false);
  if (12 + numTables * 16 > bytes.length) return null;

  let nameOffset = -1;
  let nameLength = 0;
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16;
    if (view.getUint32(rec, false) === 0x6e616d65) {
      nameOffset = view.getUint32(rec + 8, false);
      nameLength = view.getUint32(rec + 12, false);
      break;
    }
  }
  if (nameOffset < 0 || nameLength < 6 || nameOffset + nameLength > bytes.length) return null;

  const count = view.getUint16(nameOffset + 2, false);
  const stringStorage = nameOffset + view.getUint16(nameOffset + 4, false);
  if (nameOffset + 6 + count * 12 > nameOffset + nameLength) return null;

  let bestScore = -1;
  let bestName: string | null = null;

  for (let i = 0; i < count; i++) {
    const rec = nameOffset + 6 + i * 12;
    const platformId = view.getUint16(rec, false);
    const nameId = view.getUint16(rec + 6, false);
    if (nameId !== 16 && nameId !== 1) continue;
    if (platformId !== 3 && platformId !== 0 && platformId !== 1) continue;

    const length = view.getUint16(rec + 8, false);
    const offset = view.getUint16(rec + 10, false);
    const start = stringStorage + offset;
    const end = start + length;
    if (length === 0 || end > nameOffset + nameLength) continue;

    const decoded = cleanFamilyName(decodeNameBytes(bytes.subarray(start, end), platformId === 3 || platformId === 0));
    if (!decoded || decoded.startsWith(".")) continue;

    const score = (nameId === 16 ? 10 : 0) + (platformId === 3 ? 3 : platformId === 0 ? 2 : 1);
    if (score > bestScore) {
      bestScore = score;
      bestName = decoded;
    }
  }

  return bestName;
}

/** Derive a readable fallback family name from a font filename when metadata is unavailable. */
export function familyNameFromFileName(fileName: string): string {
  const base = fileName.replace(/^.*[/\\]/, "").replace(/\.(ttf|otf|woff2?)$/i, "");
  return cleanFamilyName(base.replace(/[_-]+/g, " "));
}

/** True on web builds running in a browser exposing `window.queryLocalFonts()`. */
export function supportsLocalFonts(): boolean {
  if (hasTauri() || typeof window === "undefined") return false;
  return typeof (window as LocalFontWindow).queryLocalFonts === "function";
}

/** Subscribe to browser font list updates (Chromium local access or loaded font files). */
export function subscribeLocalFonts(fn: (families: readonly string[]) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function notifyListeners(): readonly string[] {
  const merged = mergedWebFonts();
  for (const fn of listeners) fn(merged);
  return merged;
}

function publishBrowserFonts(families: readonly string[]): readonly string[] {
  cachedBrowserFonts = families;
  return notifyListeners();
}

/**
 * Read Chromium's local fonts ONLY if cached or the `local-fonts` permission
 * is already `granted` — never triggers a permission prompt on startup.
 * Also includes any font files loaded by the user in this web session.
 */
export async function queryGrantedLocalFonts(): Promise<readonly string[]> {
  if (cachedBrowserFonts !== null) return mergedWebFonts();
  if (!supportsLocalFonts()) return mergedWebFonts();
  try {
    const perms = typeof navigator !== "undefined" ? navigator.permissions : undefined;
    if (!perms || typeof perms.query !== "function") return mergedWebFonts();
    const status = await perms.query({ name: "local-fonts" as PermissionName });
    if (status?.state !== "granted") return mergedWebFonts();
    const faces = await (window as LocalFontWindow).queryLocalFonts!();
    const families = extractLocalFamilies(faces);
    return publishBrowserFonts(families);
  } catch {
    return mergedWebFonts();
  }
}

/**
 * Request local fonts on an explicit user click (`"Load system fonts…"`).
 * Handles permission refusal or browser blocks cleanly without throwing.
 */
export async function requestLocalFonts(): Promise<LocalFontRequestResult> {
  if (!supportsLocalFonts()) return { status: "unsupported" };
  try {
    const faces = await (window as LocalFontWindow).queryLocalFonts!();
    const families = extractLocalFamilies(faces);
    const merged = publishBrowserFonts(families);
    return { status: "loaded", families: merged };
  } catch {
    return { status: "denied" };
  }
}

/**
 * Register font bytes into `document.fonts` (when available) and remember SFNT
 * bytes for PDF plotting on web builds. Works in Safari, Firefox, and Chromium.
 */
export async function loadFontFileBytes(
  fileName: string,
  bytes: Uint8Array,
): Promise<LoadFontFileResult> {
  const family = readOpenTypeFamilyName(bytes) ?? familyNameFromFileName(fileName);
  if (!family || family.startsWith(".")) return { status: "failed" };

  if (
    typeof FontFace === "function" &&
    typeof document !== "undefined" &&
    document.fonts &&
    typeof document.fonts.add === "function"
  ) {
    try {
      const face = new FontFace(family, bytes.slice().buffer);
      await face.load();
      document.fonts.add(face);
    } catch {
      return { status: "failed" };
    }
  }

  const key = family.toLowerCase();
  uploadedFamilies.set(key, family);
  if (isSfntFontBytes(bytes)) {
    uploadedFontBytes.set(key, { matched: family, path: fileName, bytes: bytes.slice() });
  }
  notifyListeners();
  return { status: "loaded", family };
}

/** Open a file picker to load `.ttf`, `.otf`, `.woff`, or `.woff2` fonts in the browser. */
export async function pickAndLoadFontFiles(): Promise<string[]> {
  if (hasTauri() || typeof document === "undefined") return [];
  const files = await new Promise<File[]>((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".ttf,.otf,.woff,.woff2";
    input.multiple = true;
    input.style.display = "none";
    document.body.appendChild(input);
    let settled = false;
    const finish = (selected: FileList | null): void => {
      if (settled) return;
      settled = true;
      input.removeEventListener("change", onChange);
      input.removeEventListener("cancel", onCancel);
      input.remove();
      resolve(selected ? Array.from(selected) : []);
    };
    const onChange = (): void => finish(input.files);
    const onCancel = (): void => finish(null);
    input.addEventListener("change", onChange);
    input.addEventListener("cancel", onCancel);
    input.click();
  });
  const loaded: string[] = [];
  for (const file of files) {
    const res = await loadFontFileBytes(file.name, new Uint8Array(await file.arrayBuffer()));
    if (res.status === "loaded") loaded.push(res.family);
  }
  return loaded;
}

/** Look up uploaded SFNT font bytes for web PDF export. */
export function webFontBytesFor(family: string): WebFontBytes | null {
  const key = primaryFamily(family).toLowerCase();
  return uploadedFontBytes.get(key) ?? null;
}

/** Reset cached browser font state (tests only). */
export function resetLocalFontsForTest(): void {
  cachedBrowserFonts = null;
  uploadedFamilies.clear();
  uploadedFontBytes.clear();
  listeners.clear();
}
