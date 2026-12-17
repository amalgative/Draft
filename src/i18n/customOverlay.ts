import { CATALOG } from "./catalog";
import { parseCsv, validateImport } from "./exchange";
import {
  DEFAULT_LANGUAGE,
  languageMeta,
  loadedOverlay,
  registerOverlay,
  type LanguageOverlay,
  type LanguageTag,
} from "./localeMeta";

const STORAGE_PREFIX = "amalgative-draft:custom-i18n:";

export interface CustomOverlayStats {
  readonly tag: LanguageTag;
  readonly count: number;
}

export interface CustomOverlayImportResult {
  readonly tag: LanguageTag;
  readonly acceptedCount: number;
  readonly untranslatedCount: number;
  readonly problems: readonly { key: string; kind: string; detail: string }[];
}

function readRawMap(tag: LanguageTag): Record<string, string> | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${tag}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === "string" && v.trim() !== "") clean[k] = v;
    }
    return clean;
  } catch {
    return null;
  }
}

function writeRawMap(tag: LanguageTag, map: Record<string, string>): void {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(`${STORAGE_PREFIX}${tag}`, JSON.stringify(map));
}

const baseSnapshots = new Map<LanguageTag, LanguageOverlay>();

function snapshotBase(tag: LanguageTag): LanguageOverlay {
  const existing = baseSnapshots.get(tag);
  if (existing) return existing;
  const current = tag === DEFAULT_LANGUAGE ? {} : { ...loadedOverlay(tag) };
  baseSnapshots.set(tag, current);
  return current;
}

/** Merge a stored or newly imported custom map on top of the built-in overlay for `tag`. */
export function applyCustomOverlay(tag: LanguageTag): number {
  const custom = readRawMap(tag);
  const base = snapshotBase(tag);
  if (!custom || Object.keys(custom).length === 0) {
    registerOverlay(tag, base);
    return 0;
  }
  registerOverlay(tag, { ...base, ...(custom as LanguageOverlay) });
  return Object.keys(custom).length;
}

/** Apply any persisted user/community language packs at startup. */
export function applySavedCustomOverlays(): void {
  try {
    if (typeof localStorage === "undefined") return;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith(STORAGE_PREFIX)) continue;
      const tag = k.slice(STORAGE_PREFIX.length) as LanguageTag;
      if (languageMeta(tag).tag === tag) applyCustomOverlay(tag);
    }
  } catch {
    // Storage access may be restricted in hardened webviews.
  }
}

export function customOverlaySummary(tag: LanguageTag): CustomOverlayStats {
  const map = readRawMap(tag);
  return { tag, count: map ? Object.keys(map).length : 0 };
}

export function clearCustomOverlay(tag: LanguageTag): boolean {
  const had = customOverlaySummary(tag).count > 0;
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(`${STORAGE_PREFIX}${tag}`);
  } catch {
    // Ignore storage errors.
  }
  const base = baseSnapshots.get(tag);
  if (base) registerOverlay(tag, base);
  return had;
}

/** Parse either a translator CSV (from `LANGPACK Export` / `tools/i18n.mjs`) or a flat `{ key: value }` JSON map. */
export function importCustomOverlayText(
  tag: LanguageTag,
  content: string,
): CustomOverlayImportResult {
  const trimmed = content.replace(/^\uFEFF/, "").trim();
  let result: ReturnType<typeof validateImport>;
  if (trimmed.startsWith("{")) {
    const parsed = JSON.parse(trimmed) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {
        tag,
        acceptedCount: 0,
        untranslatedCount: 0,
        problems: [{ key: "", kind: "format", detail: "Expected a JSON object mapping i18n keys to strings." }],
      };
    }
    const rows: string[][] = Object.entries(parsed as Record<string, unknown>).map(([key, val]) => [
      key,
      (CATALOG as Record<string, string | undefined>)[key] ?? "",
      typeof val === "string" ? val : "",
    ]);
    result = validateImport(rows);
  } else {
    result = validateImport(parseCsv(content));
  }

  const acceptedCount = Object.keys(result.accepted).length;
  if (result.problems.length > 0 || acceptedCount === 0) {
    return {
      tag,
      acceptedCount,
      untranslatedCount: result.untranslated.length,
      problems: result.problems,
    };
  }

  const merged = { ...(readRawMap(tag) ?? {}), ...(result.accepted as Record<string, string>) };
  writeRawMap(tag, merged);
  applyCustomOverlay(tag);
  return {
    tag,
    acceptedCount,
    untranslatedCount: result.untranslated.length,
    problems: [],
  };
}
