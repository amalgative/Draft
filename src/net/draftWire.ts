import type { Delta } from "../engine/version/versionLog";

/**
 * §18.5's wire, vendored — **KEEP IN SYNC WITH `amalgative_servers`**
 * (`packages/protocol/src/draft.ts`).
 *
 * ⚠⚠ **Draft is the SOURCE OF TRUTH for what a delta is**, and the server vendors
 * from here rather than the other way round. That direction is the whole seam: the
 * server validates only the invariants it must agree about — an entity has an `id`,
 * a table row has a `kind` and a `name` — and leaves the payload alone, so **adding
 * an entity type here does not need a server deploy**. A wire that understood
 * geometry would put a release train between a new hatch pattern and a drafter.
 *
 * ⚠ **The two repos change in SEPARATE COMMITS**, never one
 * (`amalgative_servers/docs/VERSIONING.md` §10). This file is the second half
 * of that pair; the protocol change lands first, because a client that sends a field
 * the server rejects loses the whole frame, while a server that accepts a field no
 * client sends yet costs nothing.
 *
 * ⚠ **No zod here, and that is not laziness.** The server validates because it takes
 * frames from anywhere; a client validating its own outgoing shape would be checking
 * its own types against themselves. Incoming frames are narrowed at the one place
 * they enter — `DraftTransport.receive` — and anything unrecognised is IGNORED
 * rather than thrown on, because a newer server sending a frame this build has never
 * heard of must not stop a drafter working.
 */

/** The trunk every drawing starts on. Mirrors `DRAFT_TRUNK`. */
export const DRAFT_TRUNK = "main";

/**
 * Mirrors the server's `DRAFT_SCHEMA_VERSION`.
 *
 * ⚠⚠ **THIS NUMBER IS NEVER SENT AND NEVER RECEIVED**, and knowing that is what stops
 * it being read as a safety mechanism. `draftSocket.ts`'s `hello` carries the ROOM's
 * `PROTOCOL_VERSION` and `ROOM_SCHEMA_VERSION`; Draft's own schema version is on no
 * frame in either direction, so nothing at runtime can notice a mismatch. It is a
 * coordination marker between two repos, and its only reader is
 * `versionDrift.test.ts` beside this file. **A gate comparing it is the weakest gate
 * available** — see 1.3.0 below, where both repos held the same number while the wire
 * was broken.
 *
 * ⚠⚠ **1.4.0 REMOVES the id `range` from `draftIds`, the first entry here that takes
 * something away rather than adding it.** The lease was dead — this side received it
 * and dropped it — and `createDrawing` minting a tag removed its last justification.
 * **It breaks against nobody in either direction**, which was bought rather than
 * lucky: this file's parser stopped REQUIRING the field one release earlier, in a
 * Draft-only change, precisely so the server could drop it without a window in which
 * clients silently take no tag. **Readers first, then writers**, whenever a field
 * leaves a frame — the reverse of the ordering the three additions below needed.
 *
 * ⚠⚠ **1.3.0 carries a table row's own HANDLE, `ref`** (§9's sheets), and it is the
 * third field this schema learned only after Draft had shipped it. All four layout
 * commands set it, so **every sheet operation was a push the server dropped whole** —
 * and this side could not tell: `flush` marks work shared ON SEND, so the deltas were
 * never retried and the drafter got a zod error in the status line.
 *
 * ⚠ **1.2.0 carries the SPACE a step happened in** (§9) — a layout id, or absent for
 * model space. Same failure mode as the field before it and a sharper one: against a
 * 1.1.0 server every edit made on a SHEET is rejected whole, and title blocks and
 * viewports live on sheets.
 *
 * ⚠ **1.1.0 is the version that carries §18.3's name-table half.** A 1.0.0 server
 * rejects a delta with `tables` on it — `DraftDeltaSchema` is `.strict()` — and an
 * invalid frame comes back as `bad_message` with the WHOLE push discarded, entity
 * half included. So renaming a layer against an old server does not degrade, it
 * fails.
 *
 * ⚠ **That paragraph used to end "…; `DraftTransport` says so once rather than
 * retrying into the same wall", and there was no such code.** Nothing warned, and
 * nothing could: `DRAFT_TABLES_SINCE_MAJOR`/`_MINOR` and a `carriesTables` predicate
 * sat here with **no caller anywhere in the repo, not even a test**, because the
 * version they would compare against never arrives. They are deleted rather than
 * kept: building the caller means putting this number on the wire and choosing what a
 * client does with an incompatible answer, and nobody has chosen that. A stated gap
 * beats three exports and a sentence describing a feature.
 */
export const DRAFT_SCHEMA_VERSION = "1.4.0";

/** A branch, as the server records it. ⚠ `forkSeq` is this repo's `forkAt`. */
export interface DraftBranch {
  readonly name: string;
  readonly from: string | null;
  readonly forkSeq: number;
  readonly createdAt: number;
  readonly author: string;
}

/** A delta once the room has ordered it. `seq` is the SERVER's, never a client's. */
export interface DraftLogEntry {
  readonly seq: number;
  readonly branch: string;
  readonly delta: Delta;
  /** Which connection pushed it — how a pusher skips its own echo. */
  readonly clientId: string;
}

export type DraftClientMsg =
  | { t: "draftPush"; branch: string; deltas: readonly Delta[] }
  | { t: "draftPull"; branch: string; since: number; limit?: number }
  | { t: "draftBranch"; name: string; from: string; forkSeq: number }
  | { t: "draftIdReq"; count?: number };

export type DraftServerMsg =
  | { t: "draftLog"; branch: string; entries: readonly DraftLogEntry[]; head: number }
  | { t: "draftBranches"; branches: readonly DraftBranch[] }
  | { t: "draftIds"; tag: string }
  | { t: "draftRefused"; reason: string; branch?: string };

/**
 * The alphabet an author tag must match (§18.2).
 *
 * ⚠ **Mirrored from `isAuthorTag`, and the server mirrors it too.** A tag containing
 * a `-` would make Draft parse half of itself as the sequence — a collision that
 * looks like a valid id — so a granted tag is CHECKED here rather than trusted,
 * because a server is a peer and not an authority on this client's id grammar.
 */
export const DRAFT_TAG_PATTERN = /^[a-z0-9]{2,8}$/;

/** A branch record as this repo spells it, from the server's spelling. */
export function branchFromWire(b: DraftBranch): {
  name: string;
  from: string | null;
  forkAt: number;
  createdAt: number;
  author: string;
} {
  return { name: b.name, from: b.from, forkAt: b.forkSeq, createdAt: b.createdAt, author: b.author };
}

/**
 * Narrow an incoming frame, or `null`.
 *
 * ⚠ **Structural rather than exhaustive.** This checks the fields the transport
 * READS and nothing else — a frame carrying an extra field a newer server added is
 * accepted, because rejecting it would make every server upgrade a client outage.
 * The payload halves are not inspected at all: they are this repo's own types coming
 * home, and a client that re-validated its own `Delta` would be asserting its types
 * against themselves.
 */
export function asDraftServerMsg(m: unknown): DraftServerMsg | null {
  if (typeof m !== "object" || m === null) return null;
  const o = m as Record<string, unknown>;
  switch (o.t) {
    case "draftLog":
      return typeof o.branch === "string" &&
        Array.isArray(o.entries) &&
        typeof o.head === "number"
        ? (m as DraftServerMsg)
        : null;
    case "draftBranches":
      return Array.isArray(o.branches) ? (m as DraftServerMsg) : null;
    /**
     * ⚠⚠ **THE TAG IS THE WHOLE FRAME, and requiring `range` here was a live
     * compatibility hazard.** The leased id range is dead — `onIdentity` received it
     * and dropped it, and since `createDrawing` mints a tag there is no UNSCOPED
     * drawing for it to be the backstop of. It is being removed from the server in a
     * second step, and this parse is what makes that step safe: a client that
     * REQUIRED the field would silently drop the whole frame the day the server
     * stopped sending it, take no tag at all, and hand back the collision the tag
     * exists to prevent. There is no schema version on any Draft frame in either
     * direction, so neither half can detect the other's age — the reader has to be
     * the tolerant one.
     *
     * ⚠ A frame that still CARRIES a range is accepted unchanged, which is today's
     * server and every one shipped so far.
     */
    case "draftIds":
      return typeof o.tag === "string" ? (m as DraftServerMsg) : null;
    case "draftRefused":
      return typeof o.reason === "string" ? (m as DraftServerMsg) : null;
    default:
      // ⚠ Not an error. Every editor and Manage frame arrives here too — the
      // discriminator is what separates the three products — and so does anything a
      // newer server has learned to say.
      return null;
  }
}
