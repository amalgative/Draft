import { hasTauri } from "./commands";

/**
 * Browser Local Font Access (`window.queryLocalFonts()`), available in Chromium
 * browsers behind a user gesture + permission prompt.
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

let cachedBrowserFonts: readonly string[] | null = null;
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

/** True on web builds running in a browser exposing `window.queryLocalFonts()`. */
export function supportsLocalFonts(): boolean {
  if (hasTauri() || typeof window === "undefined") return false;
  return typeof (window as LocalFontWindow).queryLocalFonts === "function";
}

/** Subscribe to browser local-font list updates (e.g. after the user grants access). */
export function subscribeLocalFonts(fn: (families: readonly string[]) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function publish(families: readonly string[]): void {
  cachedBrowserFonts = families;
  for (const fn of listeners) fn(families);
}

/**
 * Read Chromium's local fonts ONLY if cached or the `local-fonts` permission
 * is already `granted` — never triggers a permission prompt on startup.
 */
export async function queryGrantedLocalFonts(): Promise<readonly string[]> {
  if (cachedBrowserFonts !== null) return cachedBrowserFonts;
  if (!supportsLocalFonts()) return [];
  try {
    const perms = typeof navigator !== "undefined" ? navigator.permissions : undefined;
    if (!perms || typeof perms.query !== "function") return [];
    const status = await perms.query({ name: "local-fonts" as PermissionName });
    if (status?.state !== "granted") return [];
    const faces = await (window as LocalFontWindow).queryLocalFonts!();
    const families = extractLocalFamilies(faces);
    publish(families);
    return families;
  } catch {
    return [];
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
    publish(families);
    return { status: "loaded", families };
  } catch {
    return { status: "denied" };
  }
}

/** Reset cached browser font state (tests only). */
export function resetLocalFontsForTest(): void {
  cachedBrowserFonts = null;
  listeners.clear();
}
