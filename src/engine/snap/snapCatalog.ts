import { DEFAULT_SNAPS, type SnapKind } from "./snap";
import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";

/**
 * The one place a snap type's NAME and its explanation live (spec.md §2.5).
 *
 * ⚠⚠ **There were two lists and they had already drifted.** `OSNAPS` called
 * `center` **"Center"** and Settings called it **"Center"** — and the OSNAPS
 * label is the KEYWORD a drafter types, so the panel was teaching a spelling the
 * prompt would not accept. Nothing was broken enough to notice.
 *
 * ⚠ Worse, the settings panel was MISSING two kinds entirely (`apparent`,
 * `extension`) until 2026-08-20, because a second list is a second thing to
 * forget. The status bar's right-click toggles would have been a THIRD copy,
 * which is what prompted this.
 *
 * ⚠ **ORDER is deliberately not here.** Each surface keeps its own — the prompt
 * reads in §2.5's tier order, the panel in the engine's — because that is a
 * presentation choice, and forcing one would have been the wrong lesson to draw
 * from a drift in the NAMES. What must not vary is what a thing is called.
 */
export interface SnapTypeInfo {
  /** ⚠ Also the KEYWORD `OSNAPS` accepts, so it is what a drafter types. */
  readonly label: string;
  /** What it finds, in a sentence that does not restate the label. */
  readonly hint: string;
}

export const SNAP_CATALOG: Record<SnapKind, SnapTypeInfo> = new Proxy(
  {} as Record<SnapKind, SnapTypeInfo>,
  {
    /**
     * ⚠⚠ **A Proxy, because these strings are now LANGUAGE-DEPENDENT and this
     * export is read as a plain object from a dozen call sites.** A frozen
     * object built at import would pin every label to whatever the language was
     * when the module first loaded — the exact "captured at import" trap
     * `t.ts` warns about, and invisible until somebody switched language.
     *
     * ⚠ The alternative was changing every call site to a function. That is the
     * cleaner end state and it is where this should go; it is not a change to
     * make in the same commit as the seam itself.
     */
    get: (_target, prop: string) => {
      const kind = prop as SnapKind;
      if (!SNAP_ENGINE_ORDER.includes(kind)) return undefined;
      return {
        get label() {
          return t(`snap.${kind}.label` as StringKey);
        },
        get hint() {
          return t(`snap.${kind}.hint` as StringKey);
        },
      };
    },
    ownKeys: () => [...SNAP_ENGINE_ORDER],
    getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
  },
);

/**
 * §2.5's TIER order — what `OSNAPS` prompts with and what the status bar lists.
 *
 * ⚠ Intersection and Apparent sit high because they are the ones a drafter
 * reaches for deliberately; Nearest is last because it matches nearly
 * everywhere and reads as noise beside the rest.
 */
export const SNAP_TIER_ORDER: readonly SnapKind[] = [
  "endpoint",
  "intersection",
  "apparent",
  "midpoint",
  "center",
  // Beside Centre, which is the only other snap that answers with a point the
  // curve is not drawn through.
  "gcenter",
  "quadrant",
  "node",
  "insert",
  "perpendicular",
  "tangent",
  // Beside the other two that measure from the command's previous point.
  "parallel",
  "extension",
  "nearest",
];

/** The engine's own declaration order, which the settings panel reads in. */
export const SNAP_ENGINE_ORDER = Object.keys(DEFAULT_SNAPS) as readonly SnapKind[];
