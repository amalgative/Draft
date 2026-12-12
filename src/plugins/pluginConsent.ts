import { PLUGIN_ID_RE } from "./pluginFolder";

/**
 * May this plugin read the drawing — and is it still the plugin you approved?
 *
 * ⚠⚠ **THE ANSWER IS NOT A BOOLEAN, AND THAT IS THE WHOLE DESIGN.** A gate that
 * returns yes/no forces every caller to word its prompt as *"a new plugin wants
 * to read your drawing"*, because a `false` carries no history. **The truth is
 * often *"this one CHANGED since you approved it"*, which is a different fact
 * about the drafter's own past** — so `ConsentState` is the vocabulary and there
 * is deliberately no `pluginApproved(): boolean` to reach for instead.
 *
 * ⚠ **Keyed by the plugin's id AND its source hash** (`PHASE6F_PLUGIN_EXECUTION.md` (removed 2026-10-27; in git history)
 * §5.4). An id is a FILENAME (`pluginFolder.ts`), so an approval keyed on the id
 * alone is consent to whatever that filename contains from now on, inherited by
 * anything able to write it.
 *
 * ⚠⚠ **Exactly the licence gate's rule, one floor down.** `licensing/core/gate.ts`
 * re-asks when the agreement's `sha256` changes and calls that *"the whole reason
 * acceptance is recorded against a hash rather than a version string"*. **Same
 * sentence, same reason, different subject.**
 */

/* ── a plugin's identity on the read path ─────────────────────────────── */

/**
 * ⚠⚠ **A plugin reads through the SAME `connectionId` parameter a socket does**,
 * and that is a security decision rather than a convenience. 6f's own warning
 * was that *"a plugin has no `connectionId`, so the path of least resistance is
 * that the consent check simply never runs — security by oversight,
 * indistinguishable in the code from security by choice"*. **Routing plugins
 * through the three checks that already exist makes a forgotten second gate
 * impossible, because there is no second gate.**
 *
 * ⚠ A network client cannot masquerade: `connectionId` is *the endpoint the
 * drafter typed* (`bridge/connection.ts`), never anything the client sends, and
 * a URL cannot be spelled `plugin.something`.
 */
export const PLUGIN_CONNECTION_PREFIX = "plugin.";

/** The read-path identity of a plugin. ⚠ No trailing dot — that form is a COMMAND id. */
export const connectionIdFor = (pluginId: string): string =>
  `${PLUGIN_CONNECTION_PREFIX}${pluginId}`;

/**
 * The plugin behind a connection id, or null if it is not a well-formed one.
 *
 * ⚠⚠ **NULL FOR A MALFORMED ONE TOO, and the caller must not then fall through
 * to the network store.** `plugin.a.b` is not a plugin id — ids carry no dot —
 * and treating it as an ordinary connection would ask the wrong map a question
 * it can only answer by absence today and might answer differently later.
 */
export function pluginIdOf(connectionId: string): string | null {
  if (!connectionId.startsWith(PLUGIN_CONNECTION_PREFIX)) return null;
  const id = connectionId.slice(PLUGIN_CONNECTION_PREFIX.length);
  return PLUGIN_ID_RE.test(id) ? id : null;
}

/**
 * What Draft knows about this plugin's standing.
 *
 * ⚠ `"changed"` is the member that has to exist. Collapsing it into `"new"`
 * would be lossless to the CODE and a lie to the drafter.
 */
export type ConsentState = "new" | "changed" | "approved";

/**
 * ⚠⚠ **ONE approved hash per plugin, not a set.** *"This plugin, as it is now,
 * is approved"* is the sentence a drafter would say; a growing list of
 * historical hashes is something nobody asked for, cannot inspect, and would
 * make `revoke` ambiguous about which of them it took away.
 */
const approved = new Map<string, string>();

/**
 * The hash of the source each RUNNING plugin was loaded from.
 *
 * ⚠ Separate from `approved` on purpose: one is the drafter's decision and
 * outlives the session, the other is a fact about this launch. **Comparing them
 * is what makes a changed file ask again**, and a plugin that is not loaded has
 * no hash to compare, which is a `false` and never a `true`.
 */
const loaded = new Map<string, string>();

/**
 * Told whenever an approval CHANGES, so the file can follow.
 *
 * ⚠ Injected rather than imported, because writing the file needs Tauri and
 * anything behind `hasTauri()` is invisible to both vitest and the preview.
 * The rule lives here; the IO lives in `pluginConsentStore.ts`.
 */
let onChanged: (() => void) | null = null;

/** Install the sink that persists a change. ⚠ `null` detaches it, for tests. */
export function onConsentChanged(fn: (() => void) | null): void {
  onChanged = fn;
}

/** Note the source a plugin was loaded from. ⚠ Its HASH, never its text. */
export function noteLoaded(pluginId: string, hash: string): void {
  loaded.set(pluginId, hash);
}

/** A plugin stopped. ⚠ Its APPROVAL is untouched — stopping is not revoking. */
export function forgetLoaded(pluginId: string): void {
  loaded.delete(pluginId);
}

/** The hash a running plugin was loaded from, or null. */
export const loadedHash = (pluginId: string): string | null => loaded.get(pluginId) ?? null;

/**
 * Where this plugin stands, given the source actually loaded.
 *
 * ⚠ The hash is a PARAMETER rather than read from `loaded`, so the question can
 * be asked about a file before it is run — which is what an installer-less
 * "install" would need, and what a settings list showing a stale approval needs.
 */
export function consentState(pluginId: string, sourceHash: string): ConsentState {
  const held = approved.get(pluginId);
  if (held === undefined) return "new";
  return held === sourceHash ? "approved" : "changed";
}

/**
 * Record the drafter's approval of this exact source.
 *
 * ⚠⚠ **Refuses an empty hash**, because `sourceHash()` answers `null` where
 * SubtleCrypto is missing and a caller that coerced that to `""` would approve
 * every plugin at once — every unhashable file would then compare equal. **A
 * gate that cannot compute its key must fail closed.**
 */
export function approvePlugin(pluginId: string, sourceHash: string): boolean {
  if (!pluginId || !sourceHash) return false;
  approved.set(pluginId, sourceHash);
  onChanged?.();
  return true;
}

/**
 * Withdraw this plugin's approval.
 *
 * ⚠ A drafter who can approve and not withdraw has made a decision they cannot
 * take back, which is not consent — `geometry.ts`'s `revokeDrawing` carries the
 * same note, and **a persisted record they can see and cannot clear is worse
 * than one they cannot see.**
 */
export function revokePlugin(pluginId: string): void {
  approved.delete(pluginId);
  onChanged?.();
}

/** ⚠ For tests, and for a drafter clearing every plugin at once. */
export function revokeAllPlugins(): void {
  approved.clear();
  onChanged?.();
}

/** One row of what the drafter has approved. */
export interface PluginApproval {
  readonly pluginId: string;
  readonly hash: string;
  /**
   * ⚠ Whether this approval currently applies to something running. A plugin
   * approved months ago whose file has since been deleted is still listed —
   * **an approval nobody can see is one nobody can revoke.**
   */
  readonly loaded: boolean;
}

/** Everything the drafter has approved, for `AIACCESS` to show and revoke. */
export function pluginApprovals(): readonly PluginApproval[] {
  return [...approved]
    .map(([pluginId, hash]) => ({ pluginId, hash, loaded: loaded.get(pluginId) === hash }))
    .sort((a, b) => a.pluginId.localeCompare(b.pluginId));
}

/**
 * May this RUNNING plugin read the drawing?
 *
 * ⚠⚠ **ABSENCE IS NO IN EVERY DIRECTION.** Not loaded, not approved, approved
 * against different bytes — all one answer. `geometry.ts` states the same rule
 * about its own pair and it matters more here, because the two maps are filled
 * at different moments and a fallback in the granting direction would be
 * invisible until the day it mattered.
 */
export function pluginMayRead(pluginId: string): boolean {
  const hash = loaded.get(pluginId);
  if (hash === undefined) return false;
  return consentState(pluginId, hash) === "approved";
}

/* ── the gate's own report that it refused ────────────────────────────── */

/**
 * ⚠⚠ **HOW THE PROMPT KNOWS TO ASK, and it is NOT a list of read verbs.**
 *
 * §5.3 asks the drafter at a plugin's first READ. The obvious implementation —
 * "if the frame is `draft_summary`, `draft_stubs` or `draft_entities`" — is an
 * enumeration that rots: **tier 2 added a third reader after tiers 1 and 3 were
 * built, and a fourth would silently stop prompting.** Parsing the reply for a
 * refusal is no better, because it makes the prompt depend on the wire shape.
 *
 * **So the GATE says so.** `mayRead` records the plugin it turned away, the host
 * asks after the frame is answered, and **a reader added tomorrow gets the
 * prompt for free because it calls the same gate.**
 *
 * ⚠ Keyed by plugin, so two plugins refused at once do not consume each other's
 * signal. Read-and-clear: a refusal answered is a refusal spent.
 */
const refusedRead = new Set<string>();

/** ⚠ Called by the gate, never by a caller deciding it was probably a read. */
export function noteReadRefused(pluginId: string): void {
  refusedRead.add(pluginId);
}

/** Whether this plugin was turned away since the last time anyone asked. */
export function takeReadRefusal(pluginId: string): boolean {
  return refusedRead.delete(pluginId);
}

/* ── persistence ──────────────────────────────────────────────────────────
 *
 * ⚠ It was ruled that approvals PERSIST across launches (2026-09-06), on the
 * argument that the hash key is what makes persistence safe: **an approval
 * cannot outlive the code it was granted to.** The alternative — asking every
 * launch — is the pattern that trains a drafter to click through, and then the
 * one prompt that matters is dismissed the same way.
 *
 * ⚠⚠ Serialising is kept PURE and separate from the IPC that writes it, because
 * anything behind `hasTauri()` is invisible to both vitest and the preview and
 * this repo has shipped an unclosable app through exactly that gap.
 */

/** ⚠ Written into the file so a later shape can be recognised rather than guessed. */
export const CONSENT_SCHEMA = 1;

/** What the file holds. ⚠ `loaded` is NOT in it — that is a fact about a launch. */
export function serializeConsent(): string {
  const out: Record<string, string> = {};
  for (const { pluginId, hash } of pluginApprovals()) out[pluginId] = hash;
  return JSON.stringify({ schema: CONSENT_SCHEMA, approved: out }, null, 2) + "\n";
}

/**
 * Replace the approvals with a file's contents. Returns how many were taken.
 *
 * ⚠⚠ **A FILE THAT WILL NOT PARSE GRANTS NOTHING, and must not throw either.**
 * A corrupt store that crashed the load would take the app down; one that was
 * silently trusted would be a grant. **Empty is the safe reading of damage**,
 * and it costs a drafter a re-approval they can see the reason for.
 *
 * ⚠ Every entry is checked individually — a file with one good row and one
 * malformed one keeps the good row, because discarding it would silently revoke
 * an approval the drafter did make.
 */
export function loadConsent(json: string | null): number {
  /**
   * ⚠⚠ **A LOAD NEVER FIRES THE SINK, and that is not tidiness.** A file that
   * failed to parse leaves this empty; writing that back would turn a corrupt
   * file the drafter could still recover into an empty one they cannot. **The
   * reader must never be able to destroy what it could not read.**
   */
  approved.clear();
  if (!json) return 0;
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return 0;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return 0;
  const rows = (parsed as { approved?: unknown }).approved;
  if (!rows || typeof rows !== "object" || Array.isArray(rows)) return 0;
  let taken = 0;
  for (const [pluginId, hash] of Object.entries(rows as Record<string, unknown>)) {
    // ⚠ `approvePlugin` and not `approved.set`, so the empty-hash refusal above
    // guards the FILE too. A hand-edited `"foo": ""` would otherwise approve
    // every unhashable plugin, which is the one shape that must not get in.
    if (typeof hash === "string" && approvePlugin(pluginId, hash)) taken++;
  }
  return taken;
}

/* ── hashing ──────────────────────────────────────────────────────────── */

/**
 * The SHA-256 of a plugin's source, as lowercase hex — or null.
 *
 * ⚠⚠ **NULL WHERE SUBTLECRYPTO IS ABSENT, AND THE CALLER MUST FAIL CLOSED.**
 * `crypto.subtle` needs a secure context; Tauri's webview should qualify, but
 * **that is a claim about a path neither vitest nor the browser preview runs**,
 * and this repo has been wrong about exactly that before. **So the failure is
 * given a name instead of an assumption**: no hash means no approval, which is
 * a plugin that cannot read and a drafter who can be told why.
 */
export async function sourceHash(source: string): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  try {
    const bytes = new TextEncoder().encode(source);
    const digest = await subtle.digest("SHA-256", bytes);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    // ⚠ A digest that rejects is the same situation as one that is missing.
    return null;
  }
}
