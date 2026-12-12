import { bridgeState, describeCommand, listCommands } from "./discovery";
import { readEntities, readStubs, readSummary } from "./geometry";
import { pluginIdOf } from "../plugins/pluginConsent";
import type { BridgeDriver } from "./driver";
import type { AvailabilityState } from "../commands/availability";
import type { CommandSession } from "../commands/session";

/**
 * Slice 3 of the MCP bridge (`plan.md` Phase 6): **the tool surface**, and the
 * dispatcher an MCP server relays to.
 *
 * ⚠⚠ **EVERY DECISION IS ALREADY MADE IN SLICES 1 AND 2. Nothing here branches
 * on anything a person could get wrong.** That is not tidiness: the transport
 * around this — a WebSocket the app dials out on — is the one part of Phase 6
 * that NEITHER vitest NOR the browser preview can reach, and this project has
 * already shipped an unclosable window through a guard both harnesses verified.
 * The only defence available is to make the unreachable part small enough not to
 * matter, which means every coercion, default and refusal lives here or below,
 * where a test can see it.
 *
 * ⚠ **The tools are the BRIDGE's verbs, not the registry's commands.** A manifest
 * with one tool per command would be enormous, would go stale the moment anyone
 * registered a command, and would make discovery a thing the transport had to
 * know about. `draft_list_commands` answers "what can you do" from the live
 * registry instead.
 */

/** One MCP tool, in the shape a server publishes. Plain JSON. */
export interface ToolSpec {
  readonly name: string;
  readonly description: string;
  /** JSON Schema, written literally — see `manifest`. */
  readonly inputSchema: {
    readonly type: "object";
    readonly properties: Readonly<Record<string, { type: string; description: string }>>;
    readonly required: readonly string[];
  };
}

const noParams = { type: "object", properties: {}, required: [] } as const;
const oneString = (name: string, description: string) =>
  ({
    type: "object",
    properties: { [name]: { type: "string", description } },
    required: [name],
  }) as const;

/**
 * The tools, and their schemas written as literal JSON Schema.
 *
 * ⚠ **Literal rather than generated from `zod`.** Generating them would need a
 * second dependency to convert, and these are three properties across eight
 * tools — the conversion would be more code than the schemas. `dispatch` below
 * validates against the same shapes by hand, and `protocol.test.ts` asserts the
 * two agree rather than trusting that they do.
 */
export function manifest(): ToolSpec[] {
  return [
    {
      name: "draft_list_commands",
      description:
        "Every command Draft can run, with its id, aliases, category, and whether a driver can complete it.",
      inputSchema: noParams,
    },
    {
      name: "draft_describe_command",
      description:
        "One command by id or by an alias a drafter would type, including why it cannot run right now.",
      inputSchema: oneString("command", "A command id such as draw.line, or an alias such as l."),
    },
    {
      name: "draft_state",
      description:
        "What is happening now: the open drawing, whether a command is asking something, what it is asking, and what the last command did.",
      inputSchema: noParams,
    },
    {
      name: "draft_run",
      description:
        "Start a command. Returns a run record; if the command asks for something, answer it with draft_answer.",
      inputSchema: oneString("command", "A command id or alias."),
    },
    {
      name: "draft_answer",
      description:
        "Answer the prompt a run is waiting on, exactly as a drafter would type it at the command line.",
      inputSchema: {
        type: "object",
        properties: {
          runId: { type: "string", description: "The runId from draft_run." },
          value: { type: "string", description: "What to type. An empty string is Enter." },
        },
        required: ["runId", "value"],
      },
    },
    {
      name: "draft_cancel",
      description: "Abandon a run that is still asking for something.",
      inputSchema: oneString("runId", "The runId from draft_run."),
    },
    {
      name: "draft_undo_run",
      description:
        "Undo everything a finished run did, as one step. Refuses if anything has happened since.",
      inputSchema: oneString("runId", "The runId from draft_run."),
    },
    {
      name: "draft_summary",
      description:
        "What is in the current drawing: counts by type and by layer, the extents, and the layer, block and layout names. Refused unless the drafter has approved this connection for this drawing.",
      inputSchema: noParams,
    },
    {
      name: "draft_stubs",
      description:
        "Entities in a rectangle, as id, type, layer and bounding box. The area is required; the result is capped and says so with the true total.",
      inputSchema: {
        type: "object",
        properties: {
          minX: { type: "number", description: "Left edge of the region." },
          minY: { type: "number", description: "Bottom edge." },
          maxX: { type: "number", description: "Right edge." },
          maxY: { type: "number", description: "Top edge." },
        },
        required: ["minX", "minY", "maxX", "maxY"],
      },
    },
    {
      name: "draft_entities",
      description:
        "Full detail for entities named by id, from draft_state or from a run's effect. Capped; an id that no longer exists comes back as found:false.",
      inputSchema: {
        type: "object",
        properties: {
          ids: { type: "array", description: "Entity ids to read." },
        },
        required: ["ids"],
      },
    },
  ];
}

/** What a dispatch returns. Never throws, never a bare value. */
export type DispatchResult =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: DispatchError };

/**
 * ⚠ A CODE, for the same reason `RefusalCode` is one: the consumer is a program.
 * `detail` names the offending field so a caller can fix its own call.
 */
export interface DispatchError {
  readonly code: "unknown-tool" | "bad-params";
  readonly detail: string;
}

/** What `dispatch` needs from the app. */
export interface BridgeContext {
  readonly session: CommandSession;
  readonly driver: BridgeDriver;
  readonly availability: AvailabilityState;
  /** Whether only the shell drawing is open — §11.9 refuses against this. */
  readonly isShell: boolean;
  /**
   * Which client this call arrived from.
   *
   * ⚠ Consent is per CONNECTION (decided 2026-09-05), so the dispatcher cannot
   * answer a geometry read without knowing who is asking. A second client is a
   * second decision, which is only expressible if the id reaches here.
   */
  readonly connectionId: string;
}

const bad = (detail: string): DispatchResult => ({ ok: false, error: { code: "bad-params", detail } });

/**
 * A required string parameter, or null.
 *
 * ⚠⚠ **`params` is whatever arrived over a socket, so every assumption about it
 * is wrong.** Redline's bridge learned this the expensive way: `JSON.parse("null")`
 * SUCCEEDS and yields `null`, so a `try/catch` around the parse does not fire and
 * the next property access throws out of an async handler as an unhandled
 * rejection — on a four-byte frame. Their note is the lesson: a hand-written list
 * of bad frames had not thought of `null`, which is the argument for sweeping the
 * shape space rather than enumerating it. `protocol.test.ts` sweeps.
 */
function str(params: unknown, key: string): string | null {
  if (typeof params !== "object" || params === null || Array.isArray(params)) return null;
  const v = (params as Record<string, unknown>)[key];
  return typeof v === "string" ? v : null;
}

/**
 * How a PLUGIN registers a command — installed by the plugin host, absent here.
 *
 * ⚠⚠ **A HOOK RATHER THAN AN IMPORT, and the reason is a cycle this repo has
 * already been bitten by.** The registrar needs the running plugin's session,
 * which lives in `plugins/pluginLoader.ts`, which reaches `frames.ts` and so
 * back to this file. **The bridge must not depend on the plugin layer at all**;
 * the plugin layer installs itself when a plugin actually loads.
 *
 * ⚠ The default answers `unknown-tool`, which is the honest report for a verb
 * whose implementation is not present — **not a silent success, and not a
 * refusal that implies the feature exists and said no.**
 */
export type PluginRegistrar = (pluginId: string, params: unknown) => DispatchResult;

let registrar: PluginRegistrar = () => ({
  ok: false,
  error: { code: "unknown-tool", detail: "draft_register_command" },
});

/** Install the plugin host's registrar. ⚠ `null` restores the refusing default. */
export function setPluginRegistrar(fn: PluginRegistrar | null): void {
  registrar =
    fn ??
    (() => ({ ok: false, error: { code: "unknown-tool", detail: "draft_register_command" } }));
}

/**
 * Run one tool. **Total: every input produces a result, and nothing throws.**
 *
 * ⚠ Async because `draft_run` / `draft_answer` / `draft_cancel` are — a command
 * has to be given a macrotask to post its prompt. The rest resolve immediately.
 */
export async function dispatch(
  ctx: BridgeContext,
  name: string,
  params: unknown,
): Promise<DispatchResult> {
  switch (name) {
    case "draft_list_commands":
      return { ok: true, value: listCommands() };

    case "draft_describe_command": {
      const command = str(params, "command");
      if (command === null) return bad("command must be a string");
      // ⚠ `null` is a legitimate ANSWER — "no such command" — not an error. An
      // unknown id is something the caller asked about, not a malformed call.
      return { ok: true, value: describeCommand(command, ctx.availability) };
    }

    case "draft_state":
      return { ok: true, value: bridgeState(ctx.session, ctx.isShell) };

    case "draft_run": {
      const command = str(params, "command");
      if (command === null) return bad("command must be a string");
      return { ok: true, value: await ctx.driver.run(command) };
    }

    case "draft_answer": {
      const runId = str(params, "runId");
      const value = str(params, "value");
      if (runId === null) return bad("runId must be a string");
      // ⚠ An EMPTY string is a valid answer — it is Enter, which §10.2 makes an
      // answer rather than an absence. Only a missing or non-string value is bad.
      if (value === null) return bad("value must be a string");
      return { ok: true, value: await ctx.driver.answer(runId, value) };
    }

    case "draft_cancel": {
      const runId = str(params, "runId");
      if (runId === null) return bad("runId must be a string");
      return { ok: true, value: await ctx.driver.cancel(runId) };
    }

    case "draft_undo_run": {
      const runId = str(params, "runId");
      if (runId === null) return bad("runId must be a string");
      return { ok: true, value: { undone: ctx.driver.undoRun(runId) } };
    }

    case "draft_summary":
      return { ok: true, value: readSummary(ctx.connectionId, ctx.session.currentDrawing()) };

    case "draft_stubs": {
      // ⚠ Four finite numbers, checked individually. `params` arrived over a
      // socket, so `NaN`, `Infinity` and a string that looks like a number are
      // all shapes a caller can send — and a NaN bound silently matches nothing,
      // which reads as an empty region rather than a bad call.
      const n = (k: string): number | null => {
        if (typeof params !== "object" || params === null || Array.isArray(params)) return null;
        const v = (params as Record<string, unknown>)[k];
        return typeof v === "number" && Number.isFinite(v) ? v : null;
      };
      const minX = n("minX");
      const minY = n("minY");
      const maxX = n("maxX");
      const maxY = n("maxY");
      if (minX === null || minY === null || maxX === null || maxY === null) {
        return bad("minX, minY, maxX and maxY must each be a finite number");
      }
      return {
        ok: true,
        value: readStubs(ctx.connectionId, ctx.session.currentDrawing(), { minX, minY, maxX, maxY }),
      };
    }

    case "draft_entities": {
      // ⚠ An ARRAY of strings, and `params` arrived over a socket — so every
      // element is checked, not just the array. A single non-string in the list
      // would otherwise reach `drawing.get` as whatever it is.
      const raw =
        typeof params === "object" && params !== null && !Array.isArray(params)
          ? (params as Record<string, unknown>).ids
          : undefined;
      if (!Array.isArray(raw) || raw.some((x) => typeof x !== "string")) {
        return bad("ids must be an array of strings");
      }
      return {
        ok: true,
        value: readEntities(ctx.connectionId, ctx.session.currentDrawing(), raw as string[]),
      };
    }

    /**
     * ⚠⚠ **THE ONE VERB A NETWORK CLIENT CAN NEVER CALL.** The plugin's identity
     * comes from `ctx.connectionId`, which is *the endpoint the drafter typed*
     * for a socket and `plugin.<id>` for a plugin — **never anything the caller
     * sends.** So a plugin cannot register under another plugin's prefix, and a
     * socket client cannot register at all.
     *
     * ⚠ It is deliberately NOT in `manifest()`: the manifest is what an AI
     * client is offered, and offering a verb it can only be refused would be a
     * lie in the tool list. **A socket that calls it anyway gets `unknown-tool`
     * and is recorded as a probe by `frames.ts`, which is exactly what it is.**
     */
    case "draft_register_command": {
      const pluginId = pluginIdOf(ctx.connectionId);
      if (pluginId === null) return { ok: false, error: { code: "unknown-tool", detail: name } };
      return registrar(pluginId, params);
    }

    default:
      return { ok: false, error: { code: "unknown-tool", detail: name } };
  }
}
