/**
 * **Are two paths the same file, and does an open document already hold one?**
 *
 * ⛔⛔ **Why this exists.** Opening one `.amdr` twice produced two independent
 * tabs on one path, with no refusal and no notice, and **the second tab to SAVE
 * silently destroyed the first one's saved work** — measured 2026-09-10 against
 * the SQLite container rather than the app's own view: a 22-entity drawing, one
 * line drawn and saved from each of two tabs, and the file came back with
 * **23 entities, not 24**. There is a worse door: `SAVE AS` onto a path another
 * tab holds *creates* the collision, and its only warning is a generic
 * *"already exists. Replace it?"* that says nothing about the file being open.
 *
 * ⚠⚠ **A PURE PREDICATE ON PURPOSE, and for `ownsPath`'s reason.**
 * `openDrawingAt` cannot be reached from `vitest` — `amdrRead` returns null
 * without Tauri — so an invariant written inline there is untestable, and this
 * is a defect the suite could not see in the first place. The decision lives
 * here where a test can reach it; only the enforcement is inline.
 *
 * ⚠ **And enforced where the ownership is TAKEN, not on a door.** `ownsPath`
 * records what a route-only fix cost for the `.amdt` overwrite: *"rewriting
 * `openAmdtAt` to call `openDrawingAt` restored the overwrite and no test
 * died."* The doors were enumerated before this was written — chooser, the
 * recent list (`StartScreen.tsx` runs `file.open` with a preselected path), the
 * chooser's **"All files"** filter option, `VOPEN`, and session restore — and
 * **two of them, `openVersionCommand` and `reopenOnLaunch`, call `newDocument()`
 * and `openDrawingAt` directly without going through `openCommand` at all.** A
 * guard on the command would be blind to a restored session, which is the one
 * route that can *recreate* the collision from a previous run.
 */

/**
 * **Lexical normalisation only — and that is a measured limit, not an oversight.**
 *
 * ⛔ **Nothing in this product can resolve a symlink.** `src-tauri` exposes
 * `path_exists`, `parent_dir`, `list_dir` and `read_text_file` and **no
 * `canonicalize`**; nothing in `src/` resolves a path either. Closing that needs
 * a new Rust command, which is a build-surface change and was declined under the
 * freeze — recorded rather than quietly half-built.
 *
 * ⚠⚠ **TWO GAPS, AND THEY ARE NOT THE SAME SIZE.** Keeping them apart, because
 * "lexical normalisation is enough" is true of one and false of the other:
 *
 * - **relative vs absolute — THEORETICAL.** Measured: no door in a Tauri build
 *   delivers a relative path (see `samePath`). Unreachable in the product.
 * - ⛔ **symlinks — LIVE.** Nothing prevents a drafter opening
 *   `~/link-to-plans/x.amdr` and `~/actual/plans/x.amdr`; both are absolute,
 *   both are the same file, and **this predicate answers false.** So that pair
 *   still opens twice and still loses the earlier tab's save. **This guard
 *   narrows the defect; it does not close it**, and a rename would be a claim
 *   that it did.
 *
 * ⚠ **Case-SENSITIVE, deliberately.** Linux is case-sensitive: `Plan.amdr` and
 * `plan.amdr` are two files and must stay two tabs. `toLowerCase()` would make
 * matching easier and would bridge *display* to *identity* — it holds only until
 * two spellings mean two things, and here they already do. Note `pathExtension`
 * *does* lowercase, and should: an extension is a closed keyword set, not a name.
 *
 * ⚠ A trailing slash is stripped because a drawing path never names a directory;
 * the root `/` keeps its slash so it does not normalise to the empty string.
 */
export function normalisePath(path: string): string {
  const absolute = path.startsWith("/");
  const out: string[] = [];
  for (const segment of path.split("/")) {
    // ⚠ `""` covers both a doubled slash and the empty head of an absolute path.
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (out.length > 0 && out[out.length - 1] !== "..") {
        out.pop();
        continue;
      }
      // ⚠ `/..` is `/` — you cannot climb out of the root. But a RELATIVE path
      // that starts `../` has nothing to pop and that segment is load-bearing,
      // so it survives rather than being dropped.
      if (absolute) continue;
      out.push("..");
      continue;
    }
    out.push(segment);
  }
  return (absolute ? "/" : "") + out.join("/");
}

/**
 * **Do these two paths name one file?**
 *
 * ⚠ **A relative path and an absolute one answer FALSE**, because deciding
 * otherwise needs a working directory this process does not have. That is the
 * conservative direction: it yields today's behaviour — two tabs — rather than
 * wrongly adopting a tab holding a different file.
 *
 * ⚠⚠ **MEASURED 2026-09-10, because "no door delivers that" is the kind of claim
 * this codebase keeps disproving. In a Tauri build every door delivers an
 * ABSOLUTE path**, so this branch is unreachable in the shipped product:
 *
 * - **chooser** — `pickDrawings` → `requestFilePaths`. The in-app chooser
 *   composes `joinPath(dir, leaf)`, so `dir` is the only way in; typing a bare
 *   relative directory into its path bar is **refused outright** — *"No such
 *   file or folder: dataloss-lab"* — and the listing stays on the previous
 *   absolute directory. Driven on `:87`, not read.
 * - **recent list** — `loadRecent()`; all ten entries in `recent.json` absolute.
 * - **session restore** — `pathsToReopen(openDocs())`, so paths a document
 *   already held, which came from one of the two above.
 * - **`VOPEN`** — likewise a path an open document already holds.
 *
 * ⛔ **Without Tauri the paths are TOKENS, not relative paths** (WEB_SCOPE W2 —
 * until then five pickers answered one relative constant, `dev-preview.amdr`,
 * the retired localStorage slot). A browser pick answers `mem:<id>/<name>`, a
 * new id per pick, and a browser SAVE AS answers a new token too.
 *
 * ⚠⚠ **So a file chosen TWICE opens in two tabs** — the two tokens are
 * different strings, and a browser gives no way to know two picks were the
 * same file on the drafter's disk. That is the upload/download model's honest
 * answer: each tab saves by DOWNLOAD, a new file, so the two cannot overwrite
 * each other. ✅ **W3's Chromium handles DO compare entries** — a handle
 * picked again answers the token it already has (`browserHandles.ts`
 * `rememberHandle`, `isSameEntry`), so the lexical comparison here sees one
 * string and adopts the tab. Only uploads (`mem:`) still open twice.
 *
 * ⚠ **What would falsify this:** a new picker that returns a relative path, a
 * platform where `requestFilePaths` does, a file-association or argv door —
 * ✅ **one exists since 2026-10-19 and answers ABSOLUTE paths**: Rust joins a
 * relative argument to the directory of the launch that named it, and folds
 * `.` and `..`, before the page sees it (`src-tauri/src/launch.rs`) — or **a hand-edited `settings.json` whose
 * `reopenAfterUpdate` holds a relative path**, which would flow straight in.
 * That last one is why the branch is written rather than asserted away.
 *
 * ⚠ `null` is never equal to anything, including another `null`: two unsaved
 * drawings both have no path and are emphatically not the same file.
 */
export function samePath(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  /**
   * ⚠⚠ **No explicit relative-vs-absolute check, and a MUTATION is why.** One
   * was written here — `if (a.startsWith("/") !== b.startsWith("/")) return
   * false;` — and replacing it with `if (false)` left all 22 tests passing.
   * It was not untested, it was **redundant**: `normalisePath` preserves the
   * leading slash, so its output starts with `/` exactly when its input did and
   * two paths differing in absoluteness can never compare equal here. A guard
   * that cannot change an outcome claims to prevent something and does not.
   *
   * ⚠ The property now lives in `normalisePath`, where it is real, and is pinned
   * by `samePath("a/plan.amdr", "/a/plan.amdr")` — a pair that compares equal
   * only if absoluteness stops being part of identity.
   */
  return normalisePath(a) === normalisePath(b);
}

/** The least an open document has to expose for the question to be answerable. */
export interface PathHolder {
  readonly id: string;
  readonly filePath: string | null;
  /**
   * The path with symlinks resolved, when the platform could resolve it.
   *
   * ⚠ **Optional, and absent is normal.** `vitest` and the dev browser have no
   * Tauri and so no resolver, and a file that cannot be canonicalised — broken
   * link, permission, not yet created — has none either. Both degrade to the
   * lexical comparison rather than to "different".
   */
  readonly canonical?: string | null;
}

/**
 * **Are these two the same FILE?** — the resolved question, with the lexical one
 * as its fallback.
 *
 * ⛔⛔ **A missing resolution NEVER means "different."** `null` from
 * `canonicalPath` is *"I could not tell"*: a broken symlink, a permission error,
 * a path that does not exist yet, or simply no Tauri. Answering "different"
 * there would open the second tab whose save destroys the first one's work —
 * **turning an error into the data-loss door this exists to close.** So both
 * sides must resolve before the resolved answer is used; otherwise the lexical
 * answer stands, which is exactly the behaviour that shipped before.
 *
 * ⚠ **Resolution is authoritative when present, in BOTH directions.** Two paths
 * that look different and resolve the same are one file (the symlink case this
 * was built for); two that look the same and resolve differently are two. The
 * second is the reason this is not merely `samePath(a,b) || canonicalsEqual`.
 *
 * ⚠ `canonicalize` resolves links and does not fold case, so `Plan.amdr` and
 * `plan.amdr` remain two files on Linux — the property `alpha.amdr` /
 * `Alpha.amdr` guards.
 */
export function sameFile(
  aRaw: string | null | undefined,
  aCanonical: string | null,
  bRaw: string | null | undefined,
  bCanonical: string | null,
): boolean {
  if (!aRaw || !bRaw) return false;
  if (aCanonical && bCanonical) return aCanonical === bCanonical;
  return samePath(aRaw, bRaw);
}

/**
 * **Which open document already holds this path, if any?**
 *
 * ⚠ `exceptId` is required rather than optional, and it matters: by the time
 * this is asked, the caller has **already minted a blank document** for the file
 * it is about to read — `openDrawingAt` adopts into a drawing that must already
 * exist. Without the exclusion the new tab finds itself and every open adopts
 * nothing. Making it required means a caller cannot forget it.
 */
export function idHoldingPath(
  path: string,
  open: readonly PathHolder[],
  exceptId: string,
  /**
   * ⚠ The target's resolved form, when the caller could get one. Omitted in
   * `vitest` and the dev browser, where the whole comparison stays lexical.
   */
  canonical?: string | null,
): string | null {
  for (const document of open) {
    if (document.id === exceptId) continue;
    if (sameFile(document.filePath, document.canonical ?? null, path, canonical ?? null)) {
      return document.id;
    }
  }
  return null;
}
