// @ts-expect-error no @types/node in this app tsconfig; the same directive and the same
// reason as `privateRoot.ts`. ⚠ This file is also imported by `tools/publicSnapshot.mjs`
// (node runs the `.ts` directly), so it may import NOTHING that needs vitest, and it must
// stay ERASABLE TypeScript — no enum, no namespace, no parameter property.
import { createHash } from "node:crypto";

/**
 * **The detectors that keep private material out of the published tree**, in one place
 * so that the suite and the snapshot tool run the SAME code.
 *
 * - `personalNamesOut.test.ts` runs them over every tracked file of the repository;
 * - `realDrawingsOut.test.ts` runs the extract-name and needle halves;
 * - `tools/publicSnapshot.mjs` runs all of them over the tree it is about to publish,
 *   and REFUSES on a hit rather than reporting one.
 *
 * ⚠ Moved here from those two test files on 2026-10-18, unchanged. A test file cannot be
 * imported by a script — importing it would run its `describe` blocks — and a second copy
 * of a detector is a copy that can fall behind the first. Each test still holds its own
 * CONTROLS against synthetic input; what moved is only the code under test.
 */

/** SHA-256 of each forbidden word, lower-case. See `personalNamesOut.test.ts`. */
export const FORBIDDEN: ReadonlySet<string> = new Set([
  "cccf52f3d03c5072ee64a136f74fc56b27e04f15ffe5d1d277d58ab18d94b327", // the first name
  "7cadab457ad8d811f134612436daaa5e5914b20dc2502865f714035b0f267680", // the given name
  "d57ab2af82ebc3256081b244a13973741243c37e88347516af057d1d475ad21a", // the login
]);

/**
 * Vendored files the hub has not yet cleaned: path → the most hits allowed.
 * ⚠ A ceiling, not an equality — the hub's sync LOWERING a count is the work
 * landing, and must not turn the suite red.
 *
 * ✅ EMPTY since the updater sync of 2026-10-18 (`70d790f7`), which brought the
 * hub's cleaned `updater.rs`, `reopen.ts` and `facts.ts`; the licensing module
 * was already clean. An entry goes here only for a vendored file, never to
 * excuse one of this repository's own.
 *
 * ⛔ The snapshot tool does NOT honour this ceiling: a hit in a vendored file is
 * still the name, published. It refuses on any.
 */
export const VENDORED_CEILING: Readonly<Record<string, number>> = {};

/**
 * Binary fixtures that still carry the saving account's name: path → the most
 * hits allowed (as {@link binaryWordHits} counts them).
 *
 * ⚠⚠ **Not an excuse — an open item.** An entry is a binary waiting for the
 * owner to deal with it, with a ceiling so that landing passes; a NEW binary with
 * a hit fails.
 *
 * ✅ **EMPTY since 2026-10-18.** The owner's ruling of that day anonymised the DWG
 * fixtures: eight were patched in place (the 2000 and 2004 library saves, then the
 * six AC1032 files — `fixtures/dwg/PROVENANCE.md`). The 2007 save, which held the
 * name four times and could not be patched to a fully valid file, was its one
 * entry; the same day's second ruling moved it out of the repository to the
 * private root (`library/library-sketch-AC1021.dwg`, `privateRoot.ts`), so nothing
 * is pending. The mechanism stays, with its controls, for the next such file.
 *
 * ⛔ The snapshot tool REFUSES while any file here is in the tree, unless it is
 * run with `--allow-pending`, which marks the run a rehearsal.
 */
export const BINARY_PENDING: Readonly<Record<string, number>> = {};

/**
 * SHA-256 of the GitHub account that holds the PRIVATE repositories, lower-case.
 *
 * ⛔ `package.json` pins the geometry kernel at a private repository under this account,
 * and the kernel's public address is not ready yet (2026-10-18), so the public snapshot
 * must refuse while the pin — or any other mention of the account — is in the tree.
 * Hashed for the reason {@link FORBIDDEN} is: the guard must not spell what it forbids,
 * or the guard itself would carry the address into the public tree.
 */
export const PRIVATE_ACCOUNTS: ReadonlySet<string> = new Set([
  "581e4e8ef3edd601085539b643e553db4b2f364961ccec79227e94f3377fa742", // the private repositories' account
]);

export const sha256 = (s: string): string => createHash("sha256").update(s, "utf8").digest("hex") as string;

/** A run of letters split at its humps: `fooBar` → foo, Bar; `XMLName` → XML, Name. */
const humps = (run: string): string[] => run.split(/(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/);

/** The words of `text` as this guard reads them: lower-case, split at humps and at anything not a letter. */
export function wordsOf(text: string): string[] {
  const out: string[] = [];
  for (const run of text.match(/[A-Za-z]+/g) ?? []) {
    // `fooBar` → foo, Bar; `XMLName` → XML, Name; a run of capitals stays whole.
    for (const w of humps(run)) out.push(w.toLowerCase());
  }
  return out;
}

/** 1-based line numbers of `text` holding a word whose hash is in `hashes`. */
export function wordHits(text: string, hashes: ReadonlySet<string>, cache = new Map<string, boolean>()): number[] {
  const lines: number[] = [];
  text.split("\n").forEach((line, i) => {
    for (const w of wordsOf(line)) {
      let bad = cache.get(w);
      if (bad === undefined) cache.set(w, (bad = hashes.has(sha256(w))));
      if (bad) {
        lines.push(i + 1);
        return;
      }
    }
  });
  return lines;
}

/**
 * How many words of `bytes` have a hash in `hashes`: read as 8-bit text and as
 * UTF-16LE text, each at all eight bit offsets — offset `s` reads byte `i` as
 * the eight bits starting at bit `s` (most significant first) of `bytes[i]`,
 * which is how a DWG bit stream lays a string down.
 */
export function binaryWordHits(bytes: Uint8Array, hashes: ReadonlySet<string>, cache = new Map<string, boolean>()): number {
  const bad = (w: string): boolean => {
    const k = w.toLowerCase();
    let hit = cache.get(k);
    if (hit === undefined) cache.set(k, (hit = hashes.has(sha256(k))));
    return hit;
  };
  let n = 0;
  for (let s = 0; s < 8; s++) {
    let b = bytes;
    if (s > 0) {
      b = new Uint8Array(Math.max(0, bytes.length - 1));
      for (let i = 0; i < b.length; i++) b[i] = ((bytes[i]! << s) | (bytes[i + 1]! >> (8 - s))) & 0xff;
    }
    const text = new TextDecoder("latin1").decode(b);
    for (const m of text.matchAll(/[A-Za-z]{2,}/g)) for (const w of humps(m[0])) if (bad(w)) n++;
    for (const m of text.matchAll(/(?:[A-Za-z]\x00){2,}/g)) for (const w of humps(m[0].replace(/\x00/g, ""))) if (bad(w)) n++;
  }
  return n;
}

/**
 * The spellings of `home` a tracked file must not hold — itself and, for a home
 * under `/home` or `/var/home`, its twin — or none when `home` is not a user's
 * own directory (`/`, `/root`, unset), where the rule would be noise.
 */
export function homeSpellings(home: string | undefined): string[] {
  const h = (home ?? "").replace(/\/+$/, "");
  const m = /^\/(?:var\/)?home\/([^/]+)$/.exec(h) ?? /^\/Users\/([^/]+)$/.exec(h);
  if (!m) return [];
  if (h.startsWith("/Users/")) return [`${h}/`];
  return [`/home/${m[1]}/`, `/var/home/${m[1]}/`];
}

/**
 * Is `path` named like one of the real-drawing extracts that were moved out?
 * See `realDrawingsOut.test.ts`.
 *
 * ⚠ The `-real` suffix is the convention every one of them followed, and
 * `dwg-small-sections.json` is the single extract that did not.
 */
export function isRealExtractName(path: string): boolean {
  if (!path.startsWith("fixtures/")) return false;
  const leaf = path.slice(path.lastIndexOf("/") + 1);
  return /^(dwg|dxf)-[a-z0-9-]+-real(\.expected)?\.(json|dxf|dwg)$/.test(leaf) || leaf === "dwg-small-sections.json";
}

/** Lowercased needles, each at least four characters, from the private record. */
export function forbiddenNeedles(names: { names?: Record<string, string>; forbidden?: string[] }): string[] {
  const all = [...Object.values(names.names ?? {}), ...(names.forbidden ?? [])].map((s) => s.toLowerCase().trim());
  return [...new Set(all.filter((s) => s.length >= 4))];
}

const B64_RUN = /[A-Za-z0-9+/]{24,}={0,2}/g;

/**
 * Which needles occur in `bytes`, as text, as UTF-16LE text, or inside a base64 run.
 * The needles are lower-case. See `realDrawingsOut.test.ts`.
 */
export function needlesIn(bytes: Uint8Array, needles: readonly string[]): string[] {
  let raw = "";
  for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  const text = raw.toLowerCase();
  const utf16 = (s: string) => s.split("").join("\0");
  const found = new Set<string>();
  for (const n of needles) if (text.includes(n) || text.includes(utf16(n))) found.add(n);
  // ⚠ Decoded from the case-PRESERVED bytes: base64 is case-sensitive.
  for (const m of raw.matchAll(B64_RUN)) {
    const run = m[0].slice(0, m[0].length - (m[0].length % 4));
    let decoded: string;
    try {
      decoded = atob(run);
    } catch {
      continue;
    }
    const low = decoded.toLowerCase();
    for (const n of needles) if (low.includes(n) || low.includes(utf16(n))) found.add(n);
  }
  return [...found];
}
