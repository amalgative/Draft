import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * ⛔⛔ **THE DESKTOP-ONLY CENSUS — what a browser build of Draft would throw on.**
 *
 * A web build is wanted at `draft.amalgative.com`. Every call into a Tauri
 * binding is `window.__TAURI__` underneath, and in a browser that is `undefined`
 * — so an unguarded call is `Cannot read properties of undefined (reading
 * 'invoke')` on first use. `src/ipc/commands.ts` is the shape: `setSpellChecking`
 * checks `hasTauri()` and returns an honest empty answer, and `listDir` twelve
 * lines below does not.
 *
 * ⚠⚠ **This is STATIC on purpose.** `hasTauri()` code runs in neither vitest nor
 * the preview — it is the blind spot two sessions independently named — and a
 * census does not need to execute the branch to count it.
 *
 * ⛔ **THE COUNT IS THE FINDING. Nothing here fixes a call site**, because the
 * wording of a refusal is a product decision and `desktopOnly()` does not exist
 * yet. This ratchets what exists so it cannot grow while that is decided.
 */

// ── the scanner ──────────────────────────────────────────────────────────────

/**
 * ⚠ Comments and strings removed before anything is counted. **Fifth instance in
 * this fleet of a scanner fooled by writing that describes it** — a docblock
 * saying *"guarded by `hasTauri()`"* must not satisfy the guard, and
 * `notices.ts` lists `"@tauri-apps/api"` as licence DATA while importing nothing.
 */
export function stripComments(src: string): string {
  const out: string[] = [];
  let state: string | null = null;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    const n = src[i + 1] ?? "";
    if (state === null) {
      if (c === "/" && n === "/") { state = "//"; i++; continue; }
      if (c === "/" && n === "*") { state = "/*"; i++; continue; }
      if (c === '"' || c === "'" || c === "`") { state = c; out.push(c); continue; }
      out.push(c);
      continue;
    }
    if (state === "//") { if (c === "\n") { state = null; out.push("\n"); } continue; }
    if (state === "/*") { if (c === "*" && n === "/") { state = null; i++; } else if (c === "\n") out.push("\n"); continue; }
    out.push(c);
    if (c === "\\") { out.push(src[i + 1] ?? ""); i++; continue; }
    if (c === state) state = null;
  }
  return out.join("");
}

/** The identifiers a file actually IMPORTS from `@tauri-apps/*`. */
export function tauriIdentifiers(stripped: string): string[] {
  const ids = new Set<string>();
  for (const m of stripped.matchAll(
    /import\s+(type\s+)?\{([^}]*)\}\s*from\s*["']@tauri-apps\/[^"']+["']/g,
  )) {
    if (m[1]) continue; // a type-only import calls nothing
    for (const raw of m[2]!.split(",")) {
      const part = raw.trim();
      if (!part || part.startsWith("type ")) continue;
      ids.add(part.split(" as ").pop()!.trim());
    }
  }
  // ⚠ Dynamic too — `const { relaunch } = await import("@tauri-apps/…")` is how
  //   App.tsx, quitCommand.ts and draftUpdaterHost.ts reach the API, and a
  //   census that only read static imports would miss three of the eight files.
  for (const m of stripped.matchAll(
    /(?:const|let|var)\s*\{([^{}]*)\}\s*=\s*await\s+import\(\s*["']@tauri-apps\/[^"']+["']\s*\)/g,
  ))
    for (const raw of m[1]!.split(",")) {
      const part = raw.trim();
      if (part) ids.add(part.split(":").pop()!.trim());
    }
  return [...ids];
}

const GUARD = /\b(hasTauri|isTauri)\(\)/;

const openingBrace = (s: string, from: number): number => {
  let depth = 0;
  for (let j = from - 1; j >= 0; j--) {
    const c = s[j];
    if (c === "}") depth++;
    else if (c === "{") {
      if (depth === 0) return j;
      depth--;
    }
  }
  return -1;
};

/** The text back to the previous `;`, `{` or `}` — a block's own heading. */
const heading = (s: string, open: number): string => {
  let j = open - 1;
  while (j >= 0 && s[j] !== ";" && s[j] !== "{" && s[j] !== "}") j--;
  return s.slice(j + 1, open);
};

/** A block's body up to `to`, with every CLOSED nested `{…}` group removed. */
const ownLevel = (s: string, open: number, to: number): string => {
  let depth = 0;
  const out: string[] = [];
  for (let k = open + 1; k < to; k++) {
    const c = s[k]!;
    if (c === "{") { depth++; continue; }
    if (c === "}") { depth = Math.max(0, depth - 1); continue; }
    if (depth === 0) out.push(c);
  }
  return out.join("");
};

/**
 * Is the call at `at` guarded?
 *
 * ⛔⛔ **WALKS OUTWARD through every enclosing block, and that is a correction to
 * the rule as it reached me.** "The enclosing block's heading plus its own
 * level" is right about *one* level and wrong about the common case: in
 * `setSpellChecking` the guard is in the FUNCTION body while the call sits
 * inside a `try {`, so a single-level reading calls a correctly guarded call
 * unguarded. **Measured: single-level reports 31 offenders, outward reports 19
 * — twelve false positives, including every call in `print.ts`,
 * `licensing/draftHost.ts` and `draftUpdaterHost.ts`.**
 *
 * ⚠ Walking outward does NOT re-open the two near-misses it was designed
 * against, because at every level the closed nested groups are removed: a
 * sibling method's body and a previous function's body are both closed groups,
 * so neither is ever in view. Pinned in the fixtures below.
 */
export function isChecked(stripped: string, at: number): boolean {
  let pos = at;
  const parts: string[] = [];
  for (;;) {
    const open = openingBrace(stripped, pos);
    if (open < 0) break;
    parts.push(heading(stripped, open), ownLevel(stripped, open, pos));
    pos = open;
  }
  return GUARD.test(parts.join(" "));
}

export interface Call {
  readonly file: string;
  readonly id: string;
  readonly line: number;
  /** The Rust command the call names, e.g. `list_dir`. */
  readonly cmd: string;
}

/**
 * ⛔⛔ **KEYED BY THE RUST COMMAND, NOT `file:identifier` — Redline's scheme
 * cannot address Draft's shape.** Their key assumes a file has a handful of
 * distinct bindings; `src/ipc/commands.ts` has **eleven unguarded calls and one
 * identifier**, all of them `invoke`, so `commands.ts:invoke` names all eleven
 * at once and an exemption for one would silently cover the other ten.
 *
 * ⚠ The command string is the stable, meaningful name — it survives a reorder,
 * a rename of the wrapper function, and a line shift, none of which a line
 * number does.
 */
const SAFE: Record<string, string> = {
  "install_source":
    "Decided 2026-09-14: a browser has no install source, and this ALREADY returns " +
    "the right browser answer — it narrows anything unrecognised to `unknown`, " +
    "and `unknown` is the value that WITHHOLDS the update button. Wrapping it in " +
    "desktopOnly() would replace a correct answer with a refusal.",
};

export function census(dir = "src"): {
  files: string[];
  calls: Call[];
  /** Unguarded AND not exempt — the work list. */
  unchecked: Call[];
  /** Unguarded before `SAFE` is applied — what the exemptions are checked against. */
  unguarded: Call[];
} {
  const files: string[] = [];
  const calls: Call[] = [];
  const unchecked: Call[] = [];
  const unguarded: Call[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) { if (name !== "node_modules") walk(p); continue; }
      if (!/\.tsx?$/.test(p) || p.includes(".test.")) continue;
      const stripped = stripComments(readFileSync(p, "utf8"));
      if (!stripped.includes("@tauri-apps")) continue;
      const ids = tauriIdentifiers(stripped);
      if (!ids.length) continue; // mentions the package, imports nothing
      files.push(p);
      for (const id of ids)
        for (const m of stripped.matchAll(new RegExp(`\\b${id}\\s*[(<]`, "g"))) {
          const after = stripped.slice(m.index, m.index + 200);
          const call = {
            file: p,
            id,
            line: stripped.slice(0, m.index).split("\n").length,
            cmd: /["']([a-z0-9_]+)["']/.exec(after)?.[1] ?? "",
          };
          calls.push(call);
          if (!isChecked(stripped, m.index)) {
            unguarded.push(call);
            if (!(call.cmd in SAFE)) unchecked.push(call);
          }
        }
    }
  };
  walk(dir);
  return { files, calls, unchecked, unguarded };
}

// ── the assertions ───────────────────────────────────────────────────────────

/**
 * ⛔⛔ **FLOORS FIRST, because an empty scan passes every other assertion here.**
 *
 * ⚠ And the floors I was handed were both wrong, in opposite directions, because
 * both came from a `grep` over raw text:
 *
 * ```
 *   population   given 10   real 8    notices.ts lists the package as licence
 *                                     DATA, UpdatesSettingsView only mentions it
 *   calls        given 23   real 62   `grep "invoke("` cannot see `invoke<T>(`
 * ```
 *
 * **A floor taken by mention over-counts the population and under-counts the
 * work.** These are measured on stripped source, through real imports.
 */
const FILES_FLOOR = 8;
const CALLS_FLOOR = 62;

/**
 * ⛔⛔ **ZERO, and that changes what this assertion IS.** While work remained it
 * was a ceiling that may only fall — 19, then 11. At zero it stops being a
 * ratchet and becomes an **invariant**: every call into a Tauri binding in
 * `src/` is behind `hasTauri()` or exempt with a reason.
 *
 * ⚠ So a failure here is no longer "the number drifted". It is **a new
 * unguarded call**, and a browser build throws `Cannot read properties of
 * undefined (reading 'invoke')` on first use of whatever added it.
 */
const UNCHECKED_CEILING = 0;

describe("⛔ the desktop-only census", () => {
  const { files, calls, unchecked } = census();

  it("⛔ the scan reaches the population at all", () => {
    expect(files.length, "no Tauri importer found — the scanner is blind").toBeGreaterThanOrEqual(
      FILES_FLOOR,
    );
    expect(calls.length, "no calls found — every assertion below would pass").toBeGreaterThanOrEqual(
      CALLS_FLOOR,
    );
  });

  it(`⛔ no more than ${UNCHECKED_CEILING} Tauri calls are unguarded`, () => {
    const by = new Map<string, number>();
    for (const u of unchecked) by.set(u.file, (by.get(u.file) ?? 0) + 1);
    expect(
      unchecked.length,
      unchecked.length > UNCHECKED_CEILING
        ? `an UNGUARDED Tauri call was added — a browser build throws on first use. ` +
          `${[...by].map(([f, n]) => `${f}:${n}`).join(", ")}`
        : `⚠ down to ${unchecked.length}. Lower UNCHECKED_CEILING by hand so it stays measured.`,
    ).toBe(UNCHECKED_CEILING);
  });

  /**
   * ⛔⛔ **AN EXEMPTION THAT NO LONGER MATCHES AN UNGUARDED CALL IS DECORATION**
   * — it reads as a considered decision while covering nothing, and the call it
   * was written for can regress underneath it. ⚠ Two of Redline's three initial
   * exemptions were stale on day one.
   */
  it("⛔ every SAFE entry still names a call that is actually unguarded", () => {
    const unguardedCmds = new Set(census().unguarded.map((c) => c.cmd));
    const stale = Object.keys(SAFE).filter((k) => !unguardedCmds.has(k));
    expect(
      stale,
      "these exemptions match no unguarded call — either the call was guarded " +
        "(delete the entry) or it was renamed (fix the key). If ALL of them are " +
        "listed, suspect the scanner before the registry",
    ).toEqual([]);
  });

  /**
   * ⚠ This used to assert that `listDir` and `userPlaces` were AMONG the
   * offenders — a signpost while the count was 19, and false the moment the
   * count reached zero. **Replaced rather than deleted**, because the useful
   * half was naming the file that carries the most risk, and that is still
   * true: `src/ipc/commands.ts` holds ten of the eleven calls fixed today.
   */
  it("⚠ the scan still reaches commands.ts, which carries most of the surface", () => {
    expect(
      calls.filter((c) => c.file.endsWith("ipc/commands.ts")).length,
      "if commands.ts stops being scanned, the invariant above goes green blind",
    ).toBeGreaterThan(20);
  });
});

describe("⛔ the detector, against the shapes it was built to get wrong", () => {
  const offenders = (src: string) => {
    const s = stripComments(src);
    return [...s.matchAll(/\binvoke\s*[(<]/g)].filter((m) => !isChecked(s, m.index)).length;
  };

  /** ⛔ Near-miss (b): a sibling method's guard must not cover this one. */
  it("⛔ an unchecked method BELOW a checked one is exactly one offender", () => {
    expect(
      offenders(`
        const host = {
          async a() { if (!hasTauri()) return []; return await invoke("a"); },
          async b() { return await invoke("b"); },
        };
      `),
      "a scan of the enclosing object literal's whole body sees the sibling's guard",
    ).toBe(1);
  });

  /** ⛔ Near-miss (a): a fixed look-back reaches the previous function. */
  it("⛔ the PREVIOUS function's guard does not cover the next one", () => {
    expect(
      offenders(`
        export async function a() { if (!hasTauri()) return []; return await invoke("a"); }
        export async function b() { return await invoke("b"); }
      `),
      "a fixed character look-back before `{` reaches back into a()",
    ).toBe(1);
  });

  /**
   * ⛔⛔ The correction: a guard in an ENCLOSING block covers a call nested
   * inside a `try`. This is `setSpellChecking`'s actual shape, and a
   * single-level reading reports it as an offender.
   */
  it("⛔ a guard in the enclosing function covers a call inside a try", () => {
    expect(
      offenders(`
        export async function a() {
          if (!hasTauri()) return { enabled: false };
          try { return await invoke("a"); } catch { return { enabled: false }; }
        }
      `),
      "walking only one level out calls a correctly guarded call unguarded",
    ).toBe(0);
  });

  /** ⚠ And prose must not satisfy it. */
  it("⚠ a comment SAYING hasTauri() does not guard anything", () => {
    expect(
      offenders(`
        export async function a() {
          // guarded by hasTauri() upstream
          return await invoke("a");
        }
      `),
      "a docblock is not a check",
    ).toBe(1);
  });
});
