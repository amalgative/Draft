import { t } from "../i18n/t";
import { readTextFile } from "../ipc/commands";
import { setPluginRegistrar } from "../bridge/protocol";
import type { BridgeContext, DispatchResult } from "../bridge/protocol";
import { pluginBootstrap, workerChannel, type PluginChannel } from "./pluginChannel";
import { forgetLoaded, noteLoaded, sourceHash, connectionIdFor } from "./pluginConsent";
import { auditPluginSource } from "./pluginManifest";
import { registerPluginCommand, withdrawPluginCommands } from "./pluginCommands";
import type { PluginCandidate } from "./pluginFolder";
import { pluginConsentAsk } from "./pluginConsentPrompt";
import { hostPlugin, type PluginSession } from "./pluginSession";

/**
 * From a file in the folder to a running plugin — the step that gives every
 * other piece of 6f a caller.
 *
 * ⚠⚠ **BEFORE THIS FILE, `hostPlugin`, `workerChannel`, `pluginBootstrap`,
 * `registerPluginCommand` AND `withdrawPluginCommands` HAD NO CALLER ANYWHERE IN
 * `src/`.** Five complete, correct, tested pieces and nothing that ran them —
 * the `startBridge` shape five times over. **A feature is not the sum of its
 * parts; it is the thing that calls them.**
 *
 * ⚠ The IO is INJECTED rather than imported into the decisions, because reading
 * a file and constructing a `Worker` are both absent from vitest and from the
 * browser preview. `defaultLoaderIo` is the only thing here that touches either,
 * and it decides nothing.
 */

/** Why a plugin did not start. ⚠ A code — the consumer is a panel that translates it. */
export type LoadRefusal =
  | "refused-by-folder"
  | "unreadable"
  | "empty"
  | "unsafe-source"
  | "unhashable"
  | "already-running";

export interface LoadResult {
  readonly pluginId: string;
  readonly session: PluginSession | null;
  readonly refusal: LoadRefusal | null;
}

/** Everything the loader needs from the world. */
export interface LoaderIo {
  /** ⚠ Rejects for a file that vanished between the listing and the load. */
  readSource(path: string): Promise<string>;
  hash(source: string): Promise<string | null>;
  channelFor(source: string): PluginChannel;
  /** What a plugin may ask Draft to do. ⚠ Absent means it can be spoken to and cannot speak. */
  context?: () => BridgeContext;
  /**
   * Ask the drafter whether this plugin may read. ⚠ Overridable so the suite can
   * answer without a command line; the default runs §5.3's prompt through the
   * session the context already carries.
   */
  ask?: (pluginId: string) => Promise<boolean>;
}

/** The real one. ⚠ The ONLY place a `Worker` or a file read happens. */
export const defaultLoaderIo = (context?: () => BridgeContext): LoaderIo => ({
  readSource: (path) => readTextFile(path),
  hash: (source) => sourceHash(source),
  channelFor: (source) => workerChannel(pluginBootstrap(source)),
  context,
});

interface Running {
  readonly session: PluginSession;
  readonly hash: string;
}

const running = new Map<string, Running>();

/** What is running now, by id. */
export const runningPlugins = (): readonly string[] => [...running.keys()].sort();

/** The session for a running plugin, or null. */
export const pluginSessionFor = (pluginId: string): PluginSession | null =>
  running.get(pluginId)?.session ?? null;

const no = (pluginId: string, refusal: LoadRefusal): LoadResult => ({
  pluginId,
  session: null,
  refusal,
});

/**
 * Start one plugin.
 *
 * ⚠⚠ **THE HASH IS TAKEN BEFORE THE WORKER IS BUILT, and the two are the same
 * bytes.** Hashing the file and then re-reading it to run would be two reads of
 * something a drafter's editor may be writing between them — **the approval
 * would then be recorded against source that never ran.**
 *
 * ⚠ **An unhashable plugin does not start at all.** Consent is keyed on the
 * hash, so a plugin without one could never be approved and would run
 * permanently unable to read — a broken state that looks like a bug in the
 * plugin. **Refusing is the honest version of the same outcome.**
 */
export async function loadPlugin(
  candidate: PluginCandidate,
  io: LoaderIo,
): Promise<LoadResult> {
  const id = candidate.id;
  // ⚠ Defensive: `acceptedOf` exists, but `classifyFolder` returns REFUSED
  // entries too and a caller handing over the whole list must not run them.
  if (candidate.refusal !== null || !id) return no(id, "refused-by-folder");
  if (running.has(id)) return no(id, "already-running");
  /**
   * ⚠ Installed HERE rather than as an import side effect, so the verb exists
   * exactly when a plugin does. Idempotent — the second load overwrites the
   * first with the same function.
   */
  setPluginRegistrar(registerFromFrame);

  let source: string;
  try {
    source = await io.readSource(candidate.path);
  } catch {
    // ⚠ A file listed a moment ago and gone now is an ordinary Tuesday.
    return no(id, "unreadable");
  }
  if (!source.trim()) return no(id, "empty");
  if (!auditPluginSource(source).safe) return no(id, "unsafe-source");

  const hash = await io.hash(source);
  if (!hash) return no(id, "unhashable");

  noteLoaded(id, hash);
  const pluginContext = io.context
    ? () => ({ ...io.context!(), connectionId: connectionIdFor(id) })
    : undefined;
  const session = hostPlugin(id, io.channelFor(source), pluginContext, askerFor(id, io));
  running.set(id, { session, hash });
  return { pluginId: id, session, refusal: null };
}

/* ── the one verb a bridge client never needed, over the wire ──────────── */

/** A string parameter, or null. ⚠ `params` arrived from a worker: assume nothing. */
function str(params: unknown, key: string): string | null {
  if (typeof params !== "object" || params === null || Array.isArray(params)) return null;
  const v = (params as Record<string, unknown>)[key];
  return typeof v === "string" ? v : null;
}

/**
 * `draft_register_command`, answered for a running plugin.
 *
 * ⚠⚠ **THE PLUGIN ID COMES FROM THE CONNECTION, NEVER FROM THE PARAMS.** The
 * dispatcher derives it from `ctx.connectionId`, so a plugin cannot claim
 * another's prefix by asking to — **the namespacing rule is enforced by where
 * the identity comes from, not by checking a field the caller controls.**
 *
 * ⚠ A refusal is `ok: true` carrying `registered: false`, exactly as a refused
 * geometry read is `ok: true` carrying `allowed: false`. **`ok: false` is for a
 * frame the bridge could not make sense of; being told no is an answer.**
 */
export function registerFromFrame(pluginId: string, params: unknown): DispatchResult {
  const id = str(params, "id");
  const title = str(params, "title");
  if (!id || !title) return { ok: false, error: { code: "bad-params", detail: "id, title" } };
  const rawAliases =
    typeof params === "object" && params !== null && !Array.isArray(params)
      ? (params as Record<string, unknown>).aliases
      : undefined;
  // ⚠ EVERY element, not just the array. One non-string would otherwise reach
  // the register as whatever it is, and aliases are what a drafter types.
  if (rawAliases !== undefined && (!Array.isArray(rawAliases) || rawAliases.some((a) => typeof a !== "string"))) {
    return { ok: false, error: { code: "bad-params", detail: "aliases" } };
  }
  const aliases = (rawAliases ?? []) as string[];

  const res = registerPluginCommand(pluginId, {
    id,
    title,
    aliases,
    async run(ctx) {
      const session = pluginSessionFor(pluginId);
      if (!session) {
        /**
         * ⚠⚠ **Reachable only in a race, and refused rather than ignored.**
         * `stopPlugin` withdraws the command before terminating the worker, so
         * a live command with a dead plugin should not exist — **"should not
         * exist" is how the reachable-and-dead defects in this project have all
         * begun**, and a command that silently did nothing would be the worst
         * of them.
         */
        ctx.refuse(t("plugins.invoke.refuse.gone", { plugin: pluginId }));
        return;
      }
      /**
       * ⚠ The plugin's answer is AWAITED and then discarded. Echoing it would
       * put plugin-authored text on a drafter's command line in whatever
       * language the author wrote — the i18n seam this repo has defended nine
       * times. What a plugin can SAY is a separate decision, not made here.
       */
      await session.ask(JSON.stringify({ t: "invoke", command: id }));
    },
  });
  return { ok: true, value: { registered: res.ok, refusal: res.refusal, heldBy: res.heldBy } };
}

/**
 * How this plugin gets its consent question asked.
 *
 * ⚠⚠ **`undefined` WHEN THERE IS NOWHERE TO ASK, and that refuses rather than
 * grants.** A plugin with no context cannot drive Draft at all, so a read it
 * cannot make needs no prompt — but the shape matters more than the case: **a
 * missing asker must never mean "allowed by default"**, which is the gate never
 * firing dressed as a convenience.
 */
function askerFor(pluginId: string, io: LoaderIo): (() => Promise<boolean>) | undefined {
  if (io.ask) return () => io.ask!(pluginId);
  const context = io.context;
  if (!context) return undefined;
  return async () => {
    let allowed = false;
    // ⚠ `session.run` answers a refusal rather than throwing — a shell drawing
    // or an unavailable command leaves `allowed` false, which is the safe half.
    await context().session.run(pluginConsentAsk(pluginId, (a) => (allowed = a)));
    return allowed;
  };
}

/**
 * Stop one plugin and take its commands with it.
 *
 * ⚠⚠ **WITHDRAW FIRST, TERMINATE SECOND, and the order is the whole point.**
 * Terminating first leaves a window in which a command is still on the register
 * and the worker that answers it is already dead — **the command line would
 * offer it, the ribbon would draw it, and running it would reach nothing.**
 * Withdrawing first leaves the opposite window, in which the worker is alive and
 * unreachable, which is invisible and harmless.
 *
 * ⚠ The APPROVAL is untouched. Stopping is not revoking — a drafter who closes
 * a plugin has not withdrawn their consent to it.
 */
export function stopPlugin(pluginId: string): number {
  const held = running.get(pluginId);
  if (!held) return 0;
  const gone = withdrawPluginCommands(pluginId);
  held.session.stop();
  running.delete(pluginId);
  forgetLoaded(pluginId);
  return gone;
}

/** Stop everything. ⚠ For a folder change, and for a test that must not leak a worker. */
export function stopAllPlugins(): void {
  for (const id of runningPlugins()) stopPlugin(id);
}

/**
 * Start every plugin the folder accepted.
 *
 * ⚠ **Sequential rather than `Promise.all`.** Two plugins registering the same
 * alias must get a determinate answer — first one wins, second is refused and
 * told whose it is — and a parallel load makes which of them is "first" depend
 * on how fast their files happen to read.
 */
export async function loadPlugins(
  candidates: readonly PluginCandidate[],
  io: LoaderIo,
): Promise<readonly LoadResult[]> {
  const out: LoadResult[] = [];
  for (const c of candidates) out.push(await loadPlugin(c, io));
  return out;
}
