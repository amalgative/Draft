/**
 * §18.3's phase colouring — turning Manage's schedule status into linework.
 *
 * > §18.3: *"A Build phase and a Manage phase are the same thing, or colouring a model by
 * > schedule status is a lie."*
 *
 * ⚠⚠ **The colouring resolves to `ResolvedGraphics`, the shape `applyViewGraphics` already
 * applies.** A parallel "schedule colour" path down to the linework would be a second applier for
 * the same job, and `phaseFilter.ts` already records why that is refused: *"a second override type
 * would need a second applier, and the two would drift."* This produces the same map a view's own
 * overrides produce, so everything downstream — plotting, export, the canvas — colours without
 * knowing schedule status exists.
 *
 * ## ⚠⚠ An element the document never mentions is UNKNOWN, and unknown is not a colour of work
 *
 * §18.3's clause is about not lying, and the one way this could is by letting an element Manage
 * has never heard of fall through to *not started* — a schedule claim about work that has no
 * schedule. So `NOT_IN_DOCUMENT` is a status of its own, it is what an unmatched element gets,
 * and `SCHEDULE_COLOURS` gives it a colour that reads as *no information* rather than as a stage
 * of work. ⚠ A caller may also choose to leave it alone entirely — see `colourUnknown`.
 *
 * ## ⚠ A LINK beats a PHASE, and that is the whole precedence rule
 *
 * A link names elements outright; a phase names a stage that many elements share. When both
 * speak for one element the narrower one is right — the same reasoning §11.4 gives for an
 * element-level override beating a category-wide one. ⚠ It matters in practice: a phase entry
 * spans its earliest start to its latest finish, so an element whose own work finished early
 * would otherwise be coloured by the tail of everything around it.
 */

import type { ElementModel } from "../element/model";
import { phasesOf } from "../element/phase";
import type { ResolvedGraphics } from "./query";
import {
  NOT_IN_DOCUMENT,
  statusAt,
  type ColourStatus,
  type ScheduleStatusDocument,
} from "../io/scheduleStatus";

/**
 * §18.3's four states, as linework.
 *
 * ⚠ **`unknown` is grey and unmistakable.** Picking a fourth work-like colour would put "we have
 * no schedule for this" one glance away from "not started", which is the confident lie this
 * feature exists to avoid.
 */
export const SCHEDULE_COLOURS: Readonly<Record<ColourStatus, string>> = {
  complete: "#2f7d32",
  inProgress: "#e08b00",
  notStarted: "#3a6fb0",
  [NOT_IN_DOCUMENT]: "#9a9a9a",
};

export interface ScheduleColouringOptions {
  /**
   * The date the model is coloured AT — §18.3's 4D scrub is this parameter moving.
   *
   * ⚠ **Defaults to the document's `dataDate` and NOT to today.** A document may carry none
   * (`dataDate: null` means the sheet recorded no progress), and substituting today's date would
   * present Build's assumption as the schedule's own claim.
   */
  readonly date?: string;
  /** Colour elements the document never mentions. ⚠ Off leaves them as the model draws them. */
  readonly colourUnknown?: boolean;
}

export interface ScheduleColouring {
  readonly graphics: Map<string, ResolvedGraphics>;
  /** Per element id, what it was judged to be — so a surface can say why, not just show it. */
  readonly statuses: Map<string, ColourStatus>;
  /** ⚠ The date actually used, after the `dataDate` fallback. Null when there was none. */
  readonly date: string | null;
  /** Entry keys naming a phase or link this model does not have. ⚠ Reported, never guessed at. */
  readonly unmatchedKeys: string[];
  /**
   * Elements two different LINKS both claim, with different answers.
   *
   * ⚠⚠ **Nothing stops two quantity links naming the same wall** — "all walls" and "ground floor
   * walls" is an ordinary pair to author — and when their rows are at different stages the
   * element's colour comes down to which entry was written last. That is document order, which is
   * sorted by link id, which means **an arbitrary key decides what a drafter sees**.
   *
   * ⚠ Reported rather than resolved, because there is no honest rule here: neither link is
   * narrower than the other and Build cannot know which row a person meant. A surface that shows
   * this can say "two schedule rows disagree about this wall"; one that does not at least is not
   * *silently* wrong. ⚠ An element claimed twice with the SAME status is not contested — two rows
   * agreeing is not a conflict.
   */
  readonly contestedElementIds: string[];
}

/**
 * Resolve a schedule-status document against a model.
 *
 * ⚠ **With no date there is nothing to colour**, and this returns an empty colouring rather than
 * choosing one. Every entry's status is a question about a moment; without a moment the honest
 * answer is that Build cannot say, and a grey model is a better report of that than a confident
 * one drawn at today's date.
 */
export function resolveScheduleColouring(
  model: ElementModel,
  document: ScheduleStatusDocument,
  options: ScheduleColouringOptions = {},
): ScheduleColouring {
  const date = options.date ?? document.dataDate;
  const statuses = new Map<string, ColourStatus>();
  const graphics = new Map<string, ResolvedGraphics>();
  const unmatchedKeys: string[] = [];

  const contested = new Set<string>();

  if (date === null) {
    return { graphics, statuses, date: null, unmatchedKeys: [], contestedElementIds: [] };
  }

  // ⚠ A phase name is matched CASE-SENSITIVELY and exactly. §18.3's shared vocabulary is the
  // string itself; a fuzzy match here would quietly pair "Substructure" with "substructure" and
  // make the colouring right by accident in the one place the spec asks for it to be right on
  // purpose. A near-miss is reported as unmatched, which is how a drafter learns to fix it.
  const phaseIdByName = new Map<string, string>();
  for (const phase of model.phases()) phaseIdByName.set(phase.name, phase.id);

  const elementsByPhaseId = new Map<string, string[]>();
  for (const element of model.elements()) {
    // ⚠ `created`, not `demolished`. A schedule row is the work that BRINGS a thing into being;
    // an element's demolition phase is a different piece of work, and colouring by it would
    // report the wrong task's progress on the wall being taken down.
    const created = phasesOf(element).created;
    if (created === undefined) continue;
    const list = elementsByPhaseId.get(created) ?? [];
    list.push(element.id);
    elementsByPhaseId.set(created, list);
  }

  const elementIdsByLinkId = new Map<string, readonly string[]>();
  for (const link of model.quantityLinks()) elementIdsByLinkId.set(link.id, link.elementIds);

  // ⚠ PHASES FIRST, then links — so a link entry overwrites the phase's answer for the elements
  // it names. See the header: the narrower key wins, and writing them in this order IS that rule.
  for (const entry of document.entries.filter((e) => e.kind === "phase")) {
    const phaseId = phaseIdByName.get(entry.key);
    if (phaseId === undefined) {
      unmatchedKeys.push(entry.key);
      continue;
    }
    for (const elementId of elementsByPhaseId.get(phaseId) ?? []) {
      statuses.set(elementId, statusAt(entry, date, document.dataDate));
    }
  }

  // ⚠ Tracked separately from `statuses`, because a phase having already spoken for an element is
  // NOT a conflict — a link beating a phase is the precedence rule. Only link-versus-link is.
  const claimedByLink = new Map<string, string>();
  for (const entry of document.entries.filter((e) => e.kind === "link")) {
    const elementIds = elementIdsByLinkId.get(entry.key);
    if (elementIds === undefined) {
      unmatchedKeys.push(entry.key);
      continue;
    }
    const status = statusAt(entry, date, document.dataDate);
    for (const elementId of elementIds) {
      const already = claimedByLink.get(elementId);
      // ⚠ Only a DISAGREEMENT is contested. Two links covering one wall and reporting the same
      // stage is two rows agreeing, and flagging it would train people to ignore the flag.
      if (already !== undefined && already !== status) contested.add(elementId);
      claimedByLink.set(elementId, status);
      statuses.set(elementId, status);
    }
  }

  if (options.colourUnknown) {
    for (const element of model.elements()) {
      if (!statuses.has(element.id)) statuses.set(element.id, NOT_IN_DOCUMENT);
    }
  }

  for (const [elementId, status] of statuses) {
    graphics.set(elementId, { lineColor: SCHEDULE_COLOURS[status] });
  }

  // ⚠ Deduped: one missing phase named by three entries is one thing to fix, not three.
  return {
    graphics,
    statuses,
    date,
    unmatchedKeys: [...new Set(unmatchedKeys)],
    contestedElementIds: [...contested],
  };
}

export interface Schedule4DSummary {
  readonly total: number;
  readonly complete: number;
  readonly inProgress: number;
  readonly notStarted: number;
  readonly unknown: number;
  readonly percentComplete: number;
  readonly idsByStatus: Readonly<Record<ColourStatus, string[]>>;
}

/** Summarize element counts, completion %, and element IDs grouped by 4D status. */
export function summarize4DStatus(
  model: ElementModel,
  document: ScheduleStatusDocument,
  options: ScheduleColouringOptions = {},
): Schedule4DSummary {
  const colouring = resolveScheduleColouring(model, document, {
    ...options,
    colourUnknown: true,
  });
  const idsByStatus: Record<ColourStatus, string[]> = {
    complete: [],
    inProgress: [],
    notStarted: [],
    [NOT_IN_DOCUMENT]: [],
  };
  for (const el of model.elements()) {
    const status = colouring.statuses.get(el.id) ?? NOT_IN_DOCUMENT;
    idsByStatus[status].push(el.id);
  }
  const complete = idsByStatus.complete.length;
  const inProgress = idsByStatus.inProgress.length;
  const notStarted = idsByStatus.notStarted.length;
  const unknown = idsByStatus[NOT_IN_DOCUMENT].length;
  const total = complete + inProgress + notStarted + unknown;
  const percentComplete = total > 0 ? Math.round((complete / total) * 100) : 0;
  return {
    total,
    complete,
    inProgress,
    notStarted,
    unknown,
    percentComplete,
    idsByStatus,
  };
}
