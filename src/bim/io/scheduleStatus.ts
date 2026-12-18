/**
 * §18.3's phase colouring — **the schedule-status document coming IN from Manage.**
 *
 * > §18.3: *"Phases are shared vocabulary (§15.1). A Build phase and a Manage phase are the same
 * > thing, or colouring a model by schedule status is a lie."*
 *
 * ⚠⚠ **VENDORED from `amalgative_manage` (`src/model/scheduleStatus.ts`) — `plan.md` D19 there.**
 * This is `quantityLink.ts`'s MIRROR and the family's first coupling running **Manage → Build**.
 * Same discipline, opposite direction: *the product that AUTHORS a shape owns it*, and §18.3
 * fixes which — *"Build owns the quantity, because it is derived from geometry; **Manage owns the
 * duration and the cost**"*. A status is made of dates, so it starts in Manage and arrives here.
 *
 * ⚠ **Do not add a field here to suit Build.** That produces a reader validating documents nobody
 * writes — `quantityLink.ts`'s warning, pointing the other way. A change starts in Manage.
 *
 * ## ⚠⚠ It carries DATES, and `status` is a convenience — this is what makes the 4D scrub possible
 *
 * A status is computed **at** a date; §18.3's 4D scrub is a date **slider**. A document carrying
 * only "this phase is in progress" could colour the one date Manage picked and no other. So every
 * entry carries its dates and `statusAt` derives the status at whatever date the slider says.
 *
 * ⚠⚠ **`statusAt` is part of the coupling and must stay byte-identical with Manage's**, comments
 * included. If Build derived the status its own way, a scrub and a colouring over the same
 * document would disagree about the same wall — and §18.3's *"or colouring a model by schedule
 * status is a lie"* would have arrived by the one route nobody was watching.
 *
 * ⚠⚠ **The drift test for this coupling lives in MANAGE, and cannot live here.** Reading a
 * sibling repo needs `node:fs`, and this app's tsconfig has no Node types — correctly, as
 * `issue.test.ts` records: *"nothing in a browser app should read a file"*, and `npm run build`
 * runs `tsc` over the tests. Vite's `?raw` cannot reach outside the project root. So
 * `amalgative_manage/src/model/scheduleStatus.drift.test.ts` is the ONLY guard on this file, the
 * same way coupling (8)'s only guard is also over there. ⚠ **A change made here is invisible to
 * every test in this repo** — run Manage's suite after touching it.
 *
 * ⚠ **`percentComplete` does NOT feed the status**, and that is Manage's decision, not an
 * omission: a percentage has no date attached, so using it would report the same partial progress
 * at every point on the slider. Label with it; never colour by it.
 */

import { z } from "zod";

/** ⚠ Manage's engine vocabulary, unchanged. See `NOT_IN_DOCUMENT` for what is missing and why. */
export const SCHEDULE_STATUSES = ["notStarted", "inProgress", "complete"] as const;
export type ScheduleStatus = (typeof SCHEDULE_STATUSES)[number];

/**
 * ⚠⚠ **"Unknown" is BUILD's, and is deliberately not in the document.** An entry that exists
 * always has a status; *unknown* is what this repo produces for an element the document never
 * mentions. §18.3's rule is that the colouring must not lie, and the one way it could is by
 * letting an element Manage has never heard of fall through to `notStarted` — which is a
 * schedule claim about work that has no schedule.
 */
export const NOT_IN_DOCUMENT = "unknown" as const;
export type ColourStatus = ScheduleStatus | typeof NOT_IN_DOCUMENT;

/** What an entry's `key` names. */
export const STATUS_ENTRY_KINDS = ["phase", "link"] as const;
export type StatusEntryKind = (typeof STATUS_ENTRY_KINDS)[number];

/** ⚠ Manage owns this number. A mismatch is reported, never fixed. */
export const SCHEDULE_STATUS_SCHEMA_VERSION = 1;

/** One thing Manage can say a schedule status about (§18.3). */
export interface ScheduleStatusEntry {
  readonly kind: StatusEntryKind;
  /** A §15.1 phase NAME, or one of this model's quantity-link ids. */
  readonly key: string;
  readonly start: string;
  readonly finish: string;
  readonly actualStart: string | null;
  readonly actualFinish: string | null;
  readonly percentComplete: number;
  /** ⚠ `statusAt(entry, dataDate)` — carried for a reader that never slides. */
  readonly status: ScheduleStatus;
}

export interface ScheduleStatusDocument {
  readonly schemaVersion: number;
  readonly project: { readonly name: string; readonly number: string };
  /** ⚠ Null when the sheet recorded no data date. Build must NOT substitute today. */
  readonly dataDate: string | null;
  readonly entries: readonly ScheduleStatusEntry[];
}

export const ScheduleStatusEntrySchema = z
  .object({
    kind: z.enum(STATUS_ENTRY_KINDS),
    key: z.string().min(1),
    start: z.string().min(1),
    finish: z.string().min(1),
    actualStart: z.string().nullable(),
    actualFinish: z.string().nullable(),
    percentComplete: z.number().min(0).max(100),
    status: z.enum(SCHEDULE_STATUSES),
  })
  .strict();

export const ScheduleStatusDocumentSchema = z
  .object({
    schemaVersion: z.number().int().positive(),
    project: z.object({ name: z.string(), number: z.string() }).strict(),
    dataDate: z.string().nullable(),
    entries: z.array(ScheduleStatusEntrySchema),
  })
  .strict();

/**
 * The status of one entry at one date — **the whole of the colouring, and of the scrub.**
 *
 * ⚠⚠ **Byte-identical with Manage's `statusAt`, deliberately.** See the header.
 *
 * ⚠ **An ACTUAL beats the plan, and its absence does not.** A row with an actual start has begun
 * whatever the plan said; a row with none has not necessarily failed to begin — §4.7 there lets a
 * sheet track no actuals at all.
 *
 * ⚠ **A recorded actual in the FUTURE of `date` means `notStarted` at `date`.** Reading the
 * planned start instead would colour work as under way before it started.
 *
 * ⚠ Dates are `YYYY-MM-DD` and compared as STRINGS — correct for this format, and it keeps a
 * timezone out of a question that has none.
 */
export function statusAt(
  entry: Pick<ScheduleStatusEntry, "start" | "finish" | "actualStart" | "actualFinish">,
  date: string,
  dataDate: string | null,
): ScheduleStatus {
  if (entry.actualFinish !== null && date >= entry.actualFinish) return "complete";
  // ⚠ Both arms, so a started row never falls through to the plan: a row whose actual start is
  // after `date` had NOT started then, and the planned start must not answer for it.
  if (entry.actualStart !== null) return date >= entry.actualStart ? "inProgress" : "notStarted";
  // ⚠⚠ **Nothing is reported, and `date` is not in the future — so nothing has STARTED.** Up to
  // the data date the schedule reports; past it, it projects. Letting the plan answer here is
  // what made a row with 0% and no actual start read as under way on the very day it was
  // supposed to begin, contradicting the engine that produced its dates.
  if (dataDate === null || date <= dataDate) return "notStarted";
  if (date < entry.start) return "notStarted";
  // ⚠ `>=` on the finish, not `>`: a task is done at the end of its finish date, and `>` leaves
  // a one-day band where a finished task colours as in progress on the day it finished.
  if (date >= entry.finish) return "complete";
  return "inProgress";
}

export type ScheduleStatusReadResult =
  | { readonly document: ScheduleStatusDocument; readonly warning: string | null }
  | { readonly refused: string };

/**
 * Read a document Manage wrote.
 *
 * ⚠ A version mismatch is reported and the document is still read; one that does not parse is
 * refused outright. `readQuantityLinkDocument`'s rule in the other direction, and for its reason:
 * a model confidently coloured from half a schedule is worse than an uncoloured one.
 */
export function readScheduleStatusDocument(text: string): ScheduleStatusReadResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { refused: "That file is not a schedule-status document (it is not JSON)." };
  }
  const parsed = ScheduleStatusDocumentSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      refused:
        "That file is not a schedule-status document Build understands — " +
        `${parsed.error.issues[0]?.path.join(".") || "(root)"}: ${parsed.error.issues[0]?.message}`,
    };
  }
  const doc = parsed.data;
  const warning =
    doc.schemaVersion === SCHEDULE_STATUS_SCHEMA_VERSION
      ? null
      : `This file was written for schedule-status schema ${doc.schemaVersion}; Build reads ` +
        `${SCHEDULE_STATUS_SCHEMA_VERSION}. It was read anyway — the shape matched — but a newer ` +
        "Manage may mean something by a field this version ignores.";
  return { document: doc, warning };
}
