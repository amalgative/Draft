import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see `testing/privateRoot.ts`.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig
import { execFileSync } from "node:child_process";
import {
  BINARY_PENDING,
  FORBIDDEN,
  VENDORED_CEILING,
  binaryWordHits,
  homeSpellings,
  sha256,
  wordHits,
} from "./testing/publicGuards";

declare const process: { env: Record<string, string | undefined> };

/**
 * ⛔⛔ **THE OWNER'S NAME, AND THE MACHINE'S LOGIN AND HOME, STAY OUT OF THE TREE.**
 *
 * Draft 0.6.6 is published as open source, as a snapshot without history. Before
 * that, the owner ruled that his name leaves the repository — every comment, test
 * name, document and file name that named him was rewritten by hand (2026-10-18),
 * along with the login and the home directory that hundreds of paths spelt out.
 * Sessions on the development machine wrote those names for months, so they would
 * come straight back. This file is what stops that.
 *
 * ## Two halves
 *
 * - **Words, by hash.** Every word of every tracked text file, and of every tracked
 *   PATH, is lower-cased, split at camelCase humps as well as at punctuation, and
 *   hashed; a word whose SHA-256 is on `FORBIDDEN` fails, with the file and line.
 *   The list holds the owner's first name, his given name and his login.
 * - **The running user's home, by environment.** No tracked text file may hold
 *   `$HOME/` — nor its `/var/home` ⇄ `/home` twin, which on this host is the same
 *   directory. That half needs no list and holds for any contributor's machine.
 *
 * ⚠ **Why a hash here, when `realDrawingsOut.test.ts` refuses one.** That file
 * guards clients' names, which are SECRET, and a hash of a short name is a
 * dictionary lookup away from it — so its strings live in the private root. These
 * are not secret: they are the name of the person who publishes the project. The
 * hash is not hiding anything; it only keeps the guard from SPELLING what it
 * forbids, so the tree holds the name nowhere at all, guard included, and the
 * check runs in every clone rather than only where the private root is.
 *
 * ## Binary files too, since 2026-10-18
 *
 * Every tracked binary is read as bytes and its words are found the same way —
 * as 8-bit text AND as UTF-16LE text, and at **all eight bit offsets**
 * ({@link binaryWordHits}). The bit offsets are not thoroughness for its own
 * sake: a DWG object stores a string at whatever bit its field lands on, and an
 * R2004+ section's compressor copies such bytes through as literals, so the
 * 2004 library save carried a `/Users/<name>/Downloads` path one bit off a byte
 * boundary in the file itself, invisible to a byte-aligned search. The 2000 and
 * 2004 library saves and the six AC1032 saves were anonymised on 2026-10-18
 * (`fixtures/dwg/PROVENANCE.md`). The one file that could not be — the 2007 save —
 * was {@link BINARY_PENDING}'s only entry until it moved to the private root the
 * same day; the list is now empty, and any tracked binary with a hit fails.
 *
 * ⚠ **What it cannot see, stated:** a name inside compressed bytes that are not
 * a literal copy — an LZ back-reference, a deflate stream in a PNG or PDF; a name
 * glued to other letters without a hump or a break (`xnamey`); and any spelling
 * not on the list. It is a tripwire for the known spellings, not a proof.
 *
 * ⚠ **The allowlist is VENDORED files only**, each with a CEILING on its hits: the
 * hub (`amalgative-support`) owns them and removes its own, and a sync that lowers
 * a count passes. A new hit anywhere else fails.
 */

const ROOT = decodeURIComponent(new URL("../", import.meta.url).pathname).replace(/\/$/, "");

/*
 * ⚠ The word list (`FORBIDDEN`), the two ceilings (`VENDORED_CEILING`, `BINARY_PENDING`)
 * and the detectors live in `testing/publicGuards.ts` since 2026-10-18, so that
 * `tools/publicSnapshot.mjs` runs the same code over the tree it publishes. This file
 * keeps the controls and the sweep of the repository.
 */

/** Every tracked path, or — in a copy without `.git` — every file on disk. */
function trackedFiles(): string[] {
  try {
    const out = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }) as string;
    const files = out.split("\0").filter(Boolean);
    if (files.length) return files;
  } catch {
    /* not a git checkout: walk the disk instead */
  }
  const out: string[] = [];
  const walk = (rel: string) => {
    for (const name of readdirSync(`${ROOT}/${rel}`) as string[]) {
      if (name === "node_modules" || name === ".git" || name === "dist" || name === "target") continue;
      const path = rel ? `${rel}/${name}` : name;
      if (statSync(`${ROOT}/${path}`).isDirectory()) walk(path);
      else out.push(path);
    }
  };
  walk("");
  return out;
}

/**
 * The file's text, or its bytes for a binary (a NUL in its first 8000 bytes,
 * git's own rule), or null when it cannot be read.
 */
function contentOf(path: string): { text: string } | { binary: Uint8Array } | null {
  let bytes: Uint8Array;
  try {
    bytes = readFileSync(`${ROOT}/${path}`) as Uint8Array;
  } catch {
    return null; // deleted in the working tree but still in the index
  }
  if (bytes.subarray(0, 8000).includes(0)) return { binary: bytes };
  return { text: new TextDecoder().decode(bytes) };
}

describe("⚠ the detector, on synthetic input — a blind detector passes the real check", () => {
  // ⚠ The controls use a word of their own, hashed here, because writing the
  // forbidden words out would put them back in the tree.
  const PLINTH = new Set([sha256("plinth")]);

  it("finds the word whatever its case, possessive or punctuation", () => {
    expect(wordHits("a\nPlinth's ruling\nPLINTH, 2026\n`plinth`\n(plinth)", PLINTH)).toEqual([2, 3, 4, 5]);
  });

  it("finds it inside an identifier or a file name", () => {
    expect(wordHits("plinthLibrary\nthePlinthRule\nfixtures/plinth-library-a.dwg\nNEEDS-PLINTH", PLINTH)).toEqual([1, 2, 3, 4]);
  });

  it("⚠ CONTROL — and not inside a longer word, which is a different word", () => {
    expect(wordHits("plinths\nsubplinth\nplinthy", PLINTH)).toEqual([]);
  });

  /** `text` as 8-bit bytes or UTF-16LE, between binary noise with NULs in it. */
  const blob = (text: string, utf16 = false): Uint8Array => {
    const body: number[] = [];
    for (const c of text) body.push(c.charCodeAt(0), ...(utf16 ? [0] : []));
    return Uint8Array.from([0x00, 0xff, 0x13, 0x00, ...body, 0x00, 0x9c, 0x00]);
  };
  /** `bytes` laid down `shift` bits late, as a bit stream stores a field that starts mid-byte. */
  const late = (bytes: Uint8Array, shift: number): Uint8Array => {
    const out = new Uint8Array(bytes.length + 1);
    for (let i = 0; i < bytes.length; i++) {
      out[i] = out[i]! | (bytes[i]! >> shift);
      out[i + 1] = (bytes[i]! << (8 - shift)) & 0xff;
    }
    return out;
  };

  it("finds it in a binary as 8-bit text and as UTF-16LE, in a path or a field", () => {
    expect(binaryWordHits(blob("/Users/plinth/Downloads/a.dwg"), PLINTH)).toBe(1);
    expect(binaryWordHits(blob("<string>Plinth</string>", true), PLINTH)).toBe(1);
    expect(binaryWordHits(blob("PLINTH"), PLINTH) + binaryWordHits(blob("plinthLibrary", true), PLINTH)).toBe(2);
  });

  it("⚠ finds it at every bit offset, which is where a DWG bit stream leaves a string", () => {
    for (let s = 1; s < 8; s++) {
      expect(binaryWordHits(late(blob("plinth"), s), PLINTH), `${s} bits late`).toBe(1);
      expect(binaryWordHits(late(blob("Plinth", true), s), PLINTH), `${s} bits late, UTF-16`).toBe(1);
    }
  });

  it("⚠ CONTROL — not inside a longer word, in either encoding or at any offset", () => {
    for (let s = 0; s < 8; s++) {
      const at = (b: Uint8Array) => (s ? late(b, s) : b);
      expect(binaryWordHits(at(blob("plinths subplinth")), PLINTH), `${s} bits`).toBe(0);
      expect(binaryWordHits(at(blob("plinthy", true)), PLINTH), `${s} bits, UTF-16`).toBe(0);
    }
  });

  it("the forbidden list is three SHA-256 digests", () => {
    expect(FORBIDDEN.size).toBe(3);
    for (const h of FORBIDDEN) expect(h).toMatch(/^[0-9a-f]{64}$/);
  });

  it("a home under /home or /var/home forbids both spellings; / and /root forbid nothing", () => {
    expect(homeSpellings("/home/someone")).toEqual(["/home/someone/", "/var/home/someone/"]);
    expect(homeSpellings("/var/home/someone/")).toEqual(["/home/someone/", "/var/home/someone/"]);
    expect(homeSpellings("/Users/someone")).toEqual(["/Users/someone/"]);
    expect(homeSpellings("/root")).toEqual([]);
    expect(homeSpellings("/")).toEqual([]);
    expect(homeSpellings(undefined)).toEqual([]);
  });
});

describe("⛔⛔ no tracked file names the owner, his login or this machine's home", () => {
  const files = trackedFiles();
  const cache = new Map<string, boolean>();
  const homes = homeSpellings(process.env.HOME);
  const wordFound: string[] = [];
  const homeFound: string[] = [];
  const vendoredOver: string[] = [];
  const binaryFound: string[] = [];
  const binaryPendingOver: string[] = [];
  const binariesRead: string[] = [];
  let read = 0;
  for (const path of files) {
    const nameHit = wordHits(path, FORBIDDEN, cache).length > 0;
    const content = contentOf(path);
    const text = content !== null && "text" in content ? content.text : null;
    if (text !== null) read++;
    if (content !== null && "binary" in content) {
      binariesRead.push(path);
      const hits = binaryWordHits(content.binary, FORBIDDEN, cache);
      const pending = BINARY_PENDING[path];
      if (pending !== undefined) {
        if (hits > pending) binaryPendingOver.push(`${path}: ${hits} hits, ceiling ${pending}`);
      } else if (hits) binaryFound.push(`${path}: ${hits} hit${hits === 1 ? "" : "s"}`);
    }
    const lines = text === null ? [] : wordHits(text, FORBIDDEN, cache);
    const ceiling = VENDORED_CEILING[path];
    if (ceiling !== undefined) {
      if (lines.length > ceiling) vendoredOver.push(`${path}: ${lines.length} lines, ceiling ${ceiling}`);
    } else if (nameHit || lines.length) {
      wordFound.push(`${path}${nameHit ? " (its NAME)" : ""}${lines.length ? `: line ${lines.join(", ")}` : ""}`);
    }
    if (text !== null && ceiling === undefined) {
      text.split("\n").forEach((line, i) => {
        if (homes.some((h) => line.includes(h))) homeFound.push(`${path}:${i + 1}`);
      });
    }
  }

  it("⚠ the scan read the tree — vacuity", () => {
    expect(files.length, "no tracked files listed").toBeGreaterThan(1000);
    expect(read, "almost nothing was read as text").toBeGreaterThan(files.length * 0.8);
    // ⚠ The largest history document is where a name is likeliest to come back, so the scan
    // must reach it wherever it exists. It is INTERNAL, and the public snapshot
    // (`tools/publicSnapshot.json`) leaves it out, so there the anchor is `spec.md`, the
    // largest document both trees carry. Neither assertion is skipped in this repository.
    // spec.md is internal too since 2026-10-27; in a copy without it the anchor is README.md.
    expect(files, "the largest published document is not in the scan").toContain(existsSync(`${ROOT}/spec.md`) ? "spec.md" : "README.md");
    // ⚠ Moved from the root to docs/internal/ on 2026-10-27. A stale path in this `existsSync`
    // switches the assertion off without failing anything, so the two paths must move together.
    if (existsSync(`${ROOT}/docs/internal/NEXT_SESSION.md`)) {
      expect(files, "the largest history document is not in the scan").toContain("docs/internal/NEXT_SESSION.md");
    }
    expect(binariesRead, "the anonymised 2000 library save was not read as a binary").toContain(
      "fixtures/dwg/library-final-model-AC1015.dwg",
    );
    expect(binariesRead, "the anonymised 2004 library save was not read as a binary").toContain(
      "fixtures/dwg/library-final-model-AC1018.dwg",
    );
    for (const path of Object.keys(BINARY_PENDING)) expect(binariesRead, "a pending binary is not in the scan").toContain(path);
  });

  it("⛔ no word on the list in any tracked BINARY outside the pending list — 8-bit or UTF-16LE, at any bit offset", () => {
    expect(
      binaryFound,
      "these binaries carry the owner's name or login. A drawing's account name lives in its summary, its " +
        "app-info history and its object paths — see fixtures/dwg/PROVENANCE.md for how the library saves were anonymised",
    ).toEqual([]);
  });

  it("⛔ no pending binary has MORE hits than its ceiling", () => {
    expect(binaryPendingOver, "a pending binary gained a hit").toEqual([]);
  });

  it("⛔ no word on the list, in any tracked file or file name outside the vendored allowlist", () => {
    expect(
      wordFound,
      "these name the owner or his login. Rewrite the sentence so it keeps its meaning without the name — " +
        "'(decided <date>)' for a ruling, 'the real drawings' for his drawings — never strip it",
    ).toEqual([]);
  });

  it("⛔ no vendored file has MORE hits than its ceiling", () => {
    expect(vendoredOver, "a vendored file gained a hit; fix it in the hub, not here").toEqual([]);
  });

  it("⛔ no tracked text file spells this machine's home directory", () => {
    expect(
      homeFound,
      `these hold ${homes.join(" or ")}. Use ~/… in prose, $HOME in a command, /home/me in test data, ` +
        "and the homePath helper (testing/privateRoot.ts) in a test that reads a real file",
    ).toEqual([]);
  });
});
