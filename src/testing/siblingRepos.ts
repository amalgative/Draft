// @ts-expect-error no @types/node in this app tsconfig; the same directive and the same
// reason as `net/versionDrift.test.ts`. ⚠ `node:path` is AVOIDED rather than suppressed —
// paths here are joined with a slash, which is what `new URL(...).pathname` already gives.
import { existsSync, statSync } from "node:fs";
import NAMES from "./siblingNames.json";

/**
 * **Where a sibling checkout actually is, when it goes by more than one name.**
 *
 * ## ⚠⚠ The defect this exists for, which had already been predicted
 *
 * Every cross-repo gate in this repo resolves its sibling by DIRECTORY NAME, and a wrong
 * name makes the gate SKIP — which reads as green. `siblingRepoNames.test.ts` was written
 * to make that loud, and its own header forecast the failure exactly:
 *
 * > *a rename is scheduled: the Editor is likely to become Redline. When it lands, three
 * > byte-identity gates over a PORTABLE library go quietly to skip and drift stops being
 * > detected.*
 *
 * **The rename landed.** `amalgative_editor` is now `amalgative_redline`, and on hosts
 * that spell their checkouts with underscores the three gates naming `"Amalgative
 * Redline"` found nothing. Measured 2026-09-19: `chooserDrift`, `plotDrift` and
 * `printDrift` were all dark on the macOS workspace, so **Draft's byte-identity
 * detection against Redline had stopped running** while the suite stayed green but for
 * the one gate designed to notice.
 *
 * ## ⚠⚠ Why the spellings differ at all, and why neither is "wrong"
 *
 * The Linux host checks out `~/Dev/Amalgative Redline` (a space); this Mac uses
 * `~/Developer/amalgative/amalgative_redline` (an underscore). Both are real working
 * checkouts. A gate that hardcodes either one is correct on one machine and blind on the
 * other, **and blind is the failure that does not announce itself.**
 *
 * ## ⚠ The copies rule, applied
 *
 * `portableDrift.test.ts` had solved this locally with its own `REDLINE_NAMES` list and
 * loop. Copying that into three more files would make FOUR copies of one rule —
 * `CLAUDE.md`: *"when a rule is duplicated, count the copies before fixing one."* So the
 * list and the loop live here once, and `siblingRepoNames.test.ts` polices that no gate
 * goes back to hardcoding a name.
 *
 * ⚠ **The FIRST entry of each list stays the canonical spelling**, because it is what a
 * failure message names when nothing resolves.
 *
 * ## ⛔ The list itself lives in `siblingNames.json`, and that is not taste (2026-10-18)
 *
 * The GATE fetches every sibling before the suite compares against it
 * (`tools/siblingFetch.mjs`), and the gate is a plain node script that cannot import
 * TypeScript. A second copy of the list there would be the copies rule broken in the
 * fix for it: a sibling added here and not there would be compared against a ref
 * nobody fetched, which is exactly the stale-ref defect the fetch exists to close.
 * So both read ONE JSON file, and a sibling added to it is fetched by construction.
 *
 * - `redline` — Amalgative Redline, the PDF editor this repo shares `ui/common` and
 *   print with.
 * - `servers` — the collaboration servers. ⚠ Three spellings are live; see
 *   `net/versionDrift`.
 * - `support` — the support hub; it carries the licensing and updater subtrees, so
 *   their `src/` is one level down.
 */
export const SIBLING_NAMES: { readonly [K in keyof typeof NAMES]: readonly string[] } = NAMES;

export type SiblingKey = keyof typeof SIBLING_NAMES;

/**
 * The first spelling of `key` that is really a directory under `workspace`, or `null`.
 *
 * ⚠ Unreadable is treated as absent: the question this answers is "can a gate read the
 * sibling", and a directory it cannot stat is one it cannot read either.
 */
export function resolveSibling(workspace: string, key: SiblingKey): string | null {
  for (const name of SIBLING_NAMES[key]) {
    const path = `${workspace}${name}`;
    try {
      if (existsSync(path) && statSync(path).isDirectory()) return path;
    } catch {
      /* unreadable is the same as absent for this question */
    }
  }
  return null;
}

/**
 * `resolveSibling`, but always a path — falling back to the CANONICAL spelling so a
 * failure message can say where it looked rather than printing `null/src/...`.
 *
 * ⚠ A caller that needs to know whether the sibling is actually THERE must use
 * `resolveSibling`; this one cannot answer that, by design.
 */
export function siblingPathOrCanonical(workspace: string, key: SiblingKey): string {
  return resolveSibling(workspace, key) ?? `${workspace}${SIBLING_NAMES[key][0]}`;
}
