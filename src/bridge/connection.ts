import type { AccessRecord } from "./geometry";

/**
 * What a bridge CONNECTION did, as distinct from what it read.
 *
 * ⚠⚠ **A SEPARATE RECORD FROM `accessRecord`, and the separation is the point.**
 * That one answers *"what did it look at?"* and deliberately excludes refusals —
 * putting a rejected read in a list of what was read inverts its meaning. This
 * one answers a different question: **"what tried?"** A connection that dialled
 * in and was refused is not an access, and it is exactly what a drafter wants to
 * know about.
 */
export interface ConnectionEvent {
  readonly seq: number;
  readonly at: number;
  /** The endpoint the drafter configured — see `connectionId` below. */
  readonly connectionId: string;
  readonly kind: "opened" | "closed" | "refused" | "malformed";
  /** Why, for a refusal. A code, never prose — the consumer is a program. */
  readonly reason?: "not-consented" | "bad-frame" | "unknown-tool";
}

let seq = 0;
const events: ConnectionEvent[] = [];
/** §10.4 caps its log at 1,000; this caps for the same reason and the same way. */
const CAP = 1000;

/**
 * ⚠⚠ **WHAT THE SENTENCE ABOVE MEANS FOR CONSENT, WHICH IT DID NOT SAY.**
 *
 * `connectionId` being the endpoint rather than an identity was written here and
 * was correct all along. **The consequence was never drawn out: geometry consent
 * is keyed on this id, so an approval is not "this client may read" — it is
 * "whatever is listening on this address may read."** A different AI client
 * started later on the same port would inherit the previous one's approvals
 * without being asked about.
 *
 * ⚠ **`useMcpBridge` revokes on the endpoint changing for exactly this reason**,
 * so consent never outlives the connection it was granted to. **That effect
 * reads as tidiness and is not; removing it reopens this.**
 *
 * ⚠ A threat model that states a fact and not its implication is a document that
 * reads as covering the case.
 */
export function noteConnection(e: Omit<ConnectionEvent, "seq" | "at">): void {
  events.push({ seq: ++seq, at: Date.now(), ...e });
  if (events.length > CAP) events.shift();
}

/** Everything that has tried. Newest last. */
export function connectionRecord(): readonly ConnectionEvent[] {
  return events.map((e) => ({ ...e }));
}

/** ⚠ For tests. */
export function resetConnectionRecord(): void {
  events.length = 0;
  seq = 0;
}

/**
 * ⚠⚠⚠ **THE THREAT MODEL, STATED AS A LIMIT RATHER THAN LEFT AS A CLAIM.**
 *
 * The MCP bridge works by the app **dialling OUT** to a WebSocket server on
 * `127.0.0.1` — a webview cannot host a server, but it can dial one. That
 * arrangement is Redline's and Sequence's, adopted rather than invented.
 *
 * ⚠ **Their choice is not evidence about Draft's threat model.** They made it
 * for their own products. What follows is Draft's, written down because an
 * unstated limit is a claim and a stated one is a result.
 *
 * **WHAT THIS IS NOT DEFENDING AGAINST, explicitly:**
 *
 * - ⚠⚠ **A local WebSocket is NOT an authentication boundary.** Any process on
 *   this machine can listen on the port the drafter configured, and Draft cannot
 *   tell one from another. `connectionId` is **the endpoint the drafter typed**,
 *   not an identity anybody verified — so consent granted to "the MCP server"
 *   is consent granted to whatever is answering on that port.
 * - **A hostile local process.** Anything able to run a listener on this machine
 *   can already read the drafter's `.amdr` files directly. The bridge does not
 *   widen that, and it is not a reason to treat the bridge as safe.
 * - **Transport confidentiality.** Loopback, unencrypted, by design.
 *
 * **WHAT IT DOES DEFEND, and these are the parts that are real:**
 *
 * - **Geometry never leaves without a per-(client, drawing) approval**, default
 *   off, absent-means-no by construction — see `geometry.ts`.
 * - **Every read is recorded** and every connection ATTEMPT is recorded here,
 *   so *"what did it look at"* and *"what tried"* both have answers.
 * - **A driver can only run registry commands**, so its reach is the command
 *   line's reach and its work is undoable in one step.
 * - **Nothing happens until the drafter turns it on.** The bridge dials nowhere
 *   until an endpoint is configured.
 *
 * ⚠ **The honest summary: this is a convenience seam on a machine the drafter
 * already controls, with consent and a record over the one thing that leaves —
 * geometry. It is not a security boundary and no comment here should imply it
 * is.**
 */
export const THREAT_MODEL_IS_DOCUMENTED = true;

/** ⚠ Re-exported so a reader of the record finds both halves in one place. */
export type { AccessRecord };
