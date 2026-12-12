import { t } from "../i18n/t";

/**
 * POINT FILTERS (spec.md §16.2).
 *
 * "`.x`, `.y`, `.z`, `.xy`, `.xz`, `.yz` compose ONE point out of ordinates taken
 * from several. Typed at any point prompt, they name the axes to TAKE from the
 * next point; the prompt then asks for the ones they did not name."
 *
 * The gesture they exist for is `.x`, snap to one line's endpoint, then snap to
 * another for the rest: a point *directly below this and level with that*, which
 * no single snap can express.
 *
 * ⚠ **This module is the STATE MACHINE and nothing else.** It holds no session,
 * no drawing and no frame — it is handed ordinates in UCS coordinates and says
 * either "still need these" or "here is the point". The session owns converting
 * a world pick into the UCS and back again (§16.3), which is where that
 * conversion already lives for every other kind of typed coordinate.
 */

export type Axis = "x" | "y" | "z";

const AXES: readonly Axis[] = ["x", "y", "z"];

/** What has been collected and what is still wanted. */
export interface FilterState {
  /** The ordinates taken so far, in UCS coordinates. */
  got: Partial<Record<Axis, number>>;
  /** The axes the CURRENT step will take from the next point it is given. */
  taking: readonly Axis[];
  /** Everything still outstanding, including what `taking` is about to supply. */
  need: readonly Axis[];
}

/**
 * Read a filter token, or null.
 *
 * ⚠ **STRICT, and `.5,3` is why.** A dot followed by digits is a NUMBER — that
 * has meant (0.5, 3) since §1.1 — so a filter is a dot followed by one or two of
 * `x`, `y`, `z` and nothing else. A loose check here would silently turn a
 * coordinate a drafter has typed for years into an unknown filter.
 *
 * ⚠ **And no repeats**: `.xx` names one axis twice, which is either a typo or a
 * misunderstanding, and taking it as `.x` would teach the misunderstanding.
 */
export function parseFilter(raw: string): Axis[] | null {
  const s = raw.trim().toLowerCase();
  if (!/^\.[xyz]{1,2}$/.test(s)) return null;
  const axes = [...s.slice(1)] as Axis[];
  if (axes.length === 2 && axes[0] === axes[1]) return null;
  // Normalised to x, y, z order so `.yx` and `.xy` are one state rather than two
  // that print differently.
  return AXES.filter((a) => axes.includes(a));
}

/**
 * Arm a filter at a fresh point prompt.
 *
 * ⚠ **The complement is always outstanding, INCLUDING Z** (spec.md §16.2). `.xy`
 * could take X and Y and stop — a point with no Z is a legal answer — and then
 * `.xy` would mean exactly what picking the point means, which is a keystroke
 * that does nothing. Naming two axes IS saying the third comes from elsewhere.
 */
export const startFilter = (taking: readonly Axis[]): FilterState => ({
  got: {},
  taking,
  need: AXES,
});

/**
 * Arm a further filter at a follow-up prompt, narrowing what this step takes.
 *
 * Only the axes still outstanding can be taken: at `(need YZ)` a `.x` names an
 * ordinate already in hand, and honouring it would overwrite what the drafter
 * just supplied with a value from somewhere else.
 */
export function narrowFilter(state: FilterState, taking: readonly Axis[]): FilterState | string {
  const useful = taking.filter((a) => state.need.includes(a));
  if (!useful.length) {
    return t("filter.point.alreadyHave", {
      have: taking.map((a) => a.toUpperCase()).join(" and "),
      need: label(state.need),
    });
  }
  return { ...state, taking: useful };
}

/** What a supplied point contributes, and what is left (spec.md §16.2). */
export type FilterStep =
  | { kind: "need"; state: FilterState; prompt: string }
  | { kind: "done"; point: { x: number; y: number; z?: number } };

/**
 * Feed one answer in — a pick, a typed coordinate, or a bare Z.
 *
 * `z` is optional because a plan pick and a 2D coordinate state none, which is
 * §16.2's "an absent Z means the input did not say" and is left absent here for
 * the same reason: a filter is a way of ANSWERING a point prompt, not a licence
 * to invent an ordinate the drafter never gave.
 */
export function feedFilter(
  state: FilterState,
  at: { x: number; y: number; z?: number },
): FilterStep {
  const got = { ...state.got };
  for (const a of state.taking) {
    const v = a === "z" ? at.z : at[a];
    // A step that asked for Z and was handed a point without one takes nothing
    // for Z — and then falls out below as "no longer needed", because an absent
    // Z is a complete answer.
    if (v !== undefined) got[a] = v;
  }
  const need = state.need.filter((a) => got[a] === undefined);

  // ⚠ **"Not asked for Z yet" and "asked, and told none" are DIFFERENT**, and
  // telling them apart is the whole of this branch.
  //
  // §16.2 says the complement is always asked for, including Z — so `.xy` has to
  // prompt rather than finish, or it would mean exactly what picking the point
  // means. But a Z prompt is not a DEMAND: a drafter who answers it with a plan
  // pick has said "no elevation", and §16.2's absent-Z rule says that is a
  // complete answer. So the composition finishes when nothing is outstanding, or
  // when the only outstanding axis is a Z this step already asked for.
  const askedForZ = state.taking.includes("z");
  const done = !need.length || (need.length === 1 && need[0] === "z" && askedForZ);
  if (done) {
    return {
      kind: "done",
      point: { x: got.x ?? 0, y: got.y ?? 0, ...(got.z === undefined ? {} : { z: got.z }) },
    };
  }
  const next: FilterState = { got, taking: need, need };
  return { kind: "need", state: next, prompt: t("filter.point.need", { need: label(need) }) };
}

/** `YZ`, `X`, `XZ` — what a prompt calls the outstanding axes. */
export function label(axes: readonly Axis[]): string {
  return axes.map((a) => a.toUpperCase()).join("");
}
