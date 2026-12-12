// @ts-expect-error no @types/node in this app tsconfig; the same directive and the same
// reason as `siblingRepos.ts`. ⚠ This file is also imported by the generators in `tools/`
// (node runs the `.ts` directly), so it may import NOTHING that needs vitest.
import { existsSync, readFileSync } from "node:fs";

declare const process: { env: Record<string, string | undefined> };

/**
 * **Where Draft's PRIVATE test data lives: the one root every real-drawing test reads.**
 *
 * ## Why there is a root at all
 *
 * Draft 0.6.6 is published as open source (decided 2026-10-10). Its tests were written
 * against real drawings from real jobs, and those drawings carry real people's names,
 * addresses and contact details, so neither the drawings nor the extracts cut out of
 * them can be published. The ruling was **move them out and let the tests skip**: the
 * files live OUTSIDE the repository, the tests that read them run when they are present, and they
 * SKIP — with a reason that names this root — when they are not.
 *
 * ## The layout under the root
 *
 * | path | what |
 * |---|---|
 * | `CAD/`, `Mesh/`, `PDF/` | the original source drawings, which were always outside the repo |
 * | `library/` | the library model's full-size saves — DXF R2010, R2013, R2018 (10–15 MB each, which `dxfSolidsLibrary.test.ts` reads) and the DWGs they were cut beside; the repository holds only a subset (`fixtures/dxf-3d/`). And, since 2026-10-18, `library-sketch-AC1021.dwg`, the 2007 save that left `fixtures/dwg/` — the suite's only R2007 drawing (`fixtures/dwg/PROVENANCE.md`). ⚠ NOT under `CAD/`: the corpus walks there hold every drawing to R2010+, and the 2000, 2004 and 2007 saves are older |
 * | `draft-fixtures/` | the JSON and DXF extracts that used to sit in `fixtures/`, same file names |
 * | `draft-fixtures/private-names.json` | the real names behind the invented ones in the source (see `realName`), and the strings `realDrawingsOut.test.ts` forbids |
 *
 * ## ⚠ Setting it
 *
 * `AMDR_PRIVATE_FIXTURES=/some/folder` points every test at another root. Unset, it is
 * `$HOME/Dev/Test files` — the folder the corpus tests already read before this file
 * existed, so the machine that always ran them still runs all of them. Pointing it at
 * an empty directory is how to see what a public clone sees: every reader skips.
 */
export const PRIVATE_FIXTURES_ENV = "AMDR_PRIVATE_FIXTURES";

/** The root's folder for the extracts that used to be in `fixtures/`. */
export const EXTRACTS_DIR = "draft-fixtures";

/** `$HOME`-relative default, used when `AMDR_PRIVATE_FIXTURES` is unset or empty. */
export const DEFAULT_ROOT_UNDER_HOME = "Dev/Test files";

/** The private root, without a trailing slash. */
export function privateRoot(): string {
  const set = process.env[PRIVATE_FIXTURES_ENV];
  if (set !== undefined && set.trim() !== "") return set.replace(/\/+$/, "");
  return `${(process.env.HOME ?? "").replace(/\/+$/, "")}/${DEFAULT_ROOT_UNDER_HOME}`;
}

interface PrivateNames {
  /** invented spelling → the real spelling it stands for. */
  names?: Record<string, string>;
  /** extra strings `realDrawingsOut.test.ts` forbids anywhere in the tree. */
  forbidden?: string[];
}

let cached: { root: string; data: PrivateNames } | null = null;

/** `draft-fixtures/private-names.json`, or an empty record when the root does not hold it. */
export function privateNames(): PrivateNames {
  const root = privateRoot();
  if (cached?.root === root) return cached.data;
  const path = `${root}/${EXTRACTS_DIR}/private-names.json`;
  let data: PrivateNames = {};
  if (existsSync(path)) data = JSON.parse(readFileSync(path, "utf8")) as PrivateNames;
  cached = { root, data };
  return data;
}

/**
 * **The real spelling of a name the source writes in its invented form.**
 *
 * The source never names the real job, client or firm; it writes an INVENTED stand-in
 * (`6200-004 GUEST ROOM`, `FENWICK`), and this swaps each stand-in for the real
 * spelling listed in `private-names.json`. A test that opens a corpus file by name, or
 * compares a value a real drawing holds, goes through here.
 *
 * ⚠ Without the private root it returns its argument unchanged — so the path it builds
 * names a file that does not exist, and the test that needs it SKIPS rather than
 * comparing the real drawing against an invented name and failing.
 */
export function realName(invented: string): string {
  let out = invented;
  for (const [fake, real] of Object.entries(privateNames().names ?? {})) out = out.split(fake).join(real);
  return out;
}

/**
 * The invented name of the real job the corpus is mostly drawn from — a residential
 * set, AC1024, whose `.dwg` and the reference application's `.dxf` export of it
 * are both in `CAD/`. Use `realName(JOB)` to open it.
 */
export const JOB = "6200-004 GUEST ROOM";

/** Absolute path of `rel` under the private root, with invented names made real. */
export function privatePath(rel: string): string {
  return `${privateRoot()}/${realName(rel)}`;
}

/**
 * Absolute path of `rel` under `$HOME` — for the few real inputs that live in somebody
 * else's tree rather than under the private root (an application's install, another
 * project's checkout).
 *
 * ⚠ It exists so no test spells a home directory out: a literal `/home/<login>/…`
 * names the machine's user and works on no other machine. `fixtureRegistry.test.ts`
 * reads a call to it as a declaration, spelt `~/rel`, which is how `tools/fixtures.json`
 * spells the same root.
 */
export function homePath(rel: string): string {
  return `${(process.env.HOME ?? "").replace(/\/+$/, "")}/${rel}`;
}

/** Absolute path of a file in the corpus folder `CAD/`. */
export function corpusPath(name = ""): string {
  return privatePath(`CAD/${name}`);
}

/** Absolute path of an extract that used to live at `fixtures/<name>`. */
export function extractPath(name: string): string {
  return privatePath(`${EXTRACTS_DIR}/${name}`);
}

/**
 * Why `paths` cannot be read, or `null` when every one exists.
 *
 * ⚠ The message names the ROOT and the variable that moves it, because "file not found"
 * on a path a reader has never heard of explains nothing.
 */
export function privateAbsence(paths: readonly string[]): string | null {
  const missing = paths.filter((p) => !existsSync(p));
  if (missing.length === 0) return null;
  const root = privateRoot();
  const shown = missing.map((p) => (p.startsWith(`${root}/`) ? p.slice(root.length + 1) : p));
  return (
    `private fixtures absent under ${root} (${shown.slice(0, 3).join(", ")}` +
    `${shown.length > 3 ? `, +${shown.length - 3} more` : ""}) — set ${PRIVATE_FIXTURES_ENV} ` +
    `to the folder that holds them; see fixtures/dwg/PROVENANCE.md`
  );
}
