import { bridgeState, describeCommand, listCommands } from "./discovery";
import { mayRead, readEntities, readStubs, readSummary } from "./geometry";
import { pluginIdOf } from "../plugins/pluginConsent";
import { printGraph } from "../engine/graph/graphText";
import { evaluateGraph } from "../engine/graph/evaluate";
import { graphLockViolation } from "../assistant/proposal";
import { getProjectBrief, listSkills } from "../assistant/skills";
import { auditDrawingScene, autoFixSceneIssues } from "../assistant/sceneAudit";
import { getLightingState } from "../engine/render3d/lightingRig";
import { probeSurfaceMetrics } from "../engine/render3d/surfaceProbe";
import { documentKindOf } from "../state/documents";
import { getBimCanvasHooks } from "../state/bimCanvasHooks";
import {
  buildShaderGraphLlmReference,
  parseShaderGraphInput,
  printShaderGraph,
  shaderGraphLockViolation,
} from "../engine/render3d/shaderGraph";
import { materialsNamed } from "../engine/scene/materialEdit";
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
    {
      name: "draft_graph_read",
      description:
        "Read the current drawing's (or a named component's) parametric Node Graph as .graph.txt, including node/wire counts, locked AI node ids, and any evaluation error. Consent-gated.",
      inputSchema: {
        type: "object",
        properties: {
          component: { type: "string", description: "Optional component definition name." },
        },
        required: [],
      },
    },
    {
      name: "draft_graph_apply",
      description:
        "Apply a .graph.txt update to the current drawing (graph.nodeText) or a named component (graph.componentText), refusing edits touching [locked] nodes.",
      inputSchema: {
        type: "object",
        properties: {
          text: { type: "string", description: "Full .graph.txt definition to apply." },
          component: { type: "string", description: "Optional component definition name." },
        },
        required: ["text"],
      },
    },
    {
      name: "draft_shader_read",
      description:
        "Read material PBR shader graphs as .shader.txt plus the shader node reference. Consent-gated.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", description: "Optional material name to inspect." },
        },
        required: [],
      },
    },
    {
      name: "draft_shader_apply",
      description:
        "Apply a .shader.txt, JSON, or template shader graph update to a material via material.shaderGraph, refusing edits touching [locked] shader nodes.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", description: "Target material name." },
          graph: { type: "string", description: ".shader.txt, JSON ShaderGraphDoc, or template id." },
        },
        required: ["name", "graph"],
      },
    },
    {
      name: "draft_bim_summary",
      description:
        "Read a compact BIM summary (document kind, levels, element counts by category, sheet count, and spec item count). Consent-gated.",
      inputSchema: noParams,
    },
    {
      name: "draft_skills",
      description:
        "List built-in starter skills, custom saved skills, and the active drawing's Project Brief for AI workflows.",
      inputSchema: noParams,
    },
    {
      name: "draft_capture_viewport",
      description:
        "Capture the largest visible CAD/3D viewport canvas as a base64 JPEG snapshot for multimodal inspection. Consent-gated.",
      inputSchema: noParams,
    },
    {
      name: "draft_scene_audit",
      description:
        "Run the visual self-critic scene health audit (entourage inside buildings, floating solids, overlapping labels, missing ground context) with optional auto-fix. Consent-gated.",
      inputSchema: {
        type: "object",
        properties: {
          autoFix: { type: "boolean", description: "Automatically fix detected issues." },
        },
        required: [],
      },
    },
    {
      name: "draft_surface_probe",
      description:
        "Probe incident illuminance (lux), Daylight Factor (%), solar altitude/azimuth, and approximate UTCI comfort temperature at a 3D point. Consent-gated.",
      inputSchema: {
        type: "object",
        properties: {
          x: { type: "number", description: "World X coordinate (mm)." },
          y: { type: "number", description: "World Y coordinate (mm)." },
          z: { type: "number", description: "World Z coordinate (mm)." },
          indoor: { type: "boolean", description: "Treat point as interior room." },
        },
        required: ["x", "y"],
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
  /** Optional viewport snapshot hook supplied by the live UI shell. */
  readonly captureViewport?: () => {
    readonly mimeType: string;
    readonly base64: string;
    readonly width: number;
    readonly height: number;
  } | null;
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

    case "draft_graph_read": {
      const drawing = ctx.session.currentDrawing();
      if (!mayRead(ctx.connectionId, drawing.id)) {
        return { ok: true, value: { allowed: false, reason: "not-consented" } };
      }
      const rawComp = str(params, "component");
      const compName = rawComp && rawComp.trim() ? rawComp.trim() : null;
      const compDef = compName
        ? drawing.blocks().find((b) => b.name.toLowerCase() === compName.toLowerCase())
        : undefined;
      if (compName && !compDef) {
        return { ok: true, value: { allowed: true, found: false, component: compName } };
      }
      const graph = compDef ? (compDef.graph ?? { nodes: [], wires: [] }) : drawing.nodeGraph();
      const lockedNodes = graph.nodes.filter((n) => n.locked).map((n) => n.id).sort();
      const evalResult =
        graph.nodes.length > 0
          ? evaluateGraph(graph, {
              nextId: () => "mcp_0",
              layerId: drawing.activeLayer,
              ...(compDef
                ? {}
                : {
                    lookup: (id) => drawing.get(id),
                    definition: (id) => drawing.block(id),
                  }),
            })
          : null;
      return {
        ok: true,
        value: {
          allowed: true,
          ...(compName ? { component: compDef!.name, found: true } : {}),
          text: printGraph(graph),
          nodeCount: graph.nodes.length,
          wireCount: graph.wires.length,
          lockedNodes,
          error: evalResult?.refusal?.key ?? null,
        },
      };
    }

    case "draft_graph_apply": {
      const text = str(params, "text");
      if (text === null) return bad("text must be a string");
      const rawComp = str(params, "component");
      const compName = rawComp && rawComp.trim() ? rawComp.trim() : null;
      const drawing = ctx.session.currentDrawing();
      if (compName) {
        const compGraphOf = (n: string) =>
          drawing.blocks().find((b) => b.name.toLowerCase() === n.toLowerCase())?.graph;
        const violations = graphLockViolation(
          { nodes: [], wires: [] },
          { commands: [{ id: "graph.componentText", answers: [compName, text] }], note: null },
          compGraphOf,
        );
        if (violations.length > 0) {
          return {
            ok: true,
            value: { applied: false, refusal: "locked-node", lockedNodes: violations },
          };
        }
        const started = await ctx.driver.run("graph.componentText");
        if (started.status === "refused") {
          return { ok: true, value: { applied: false, refusal: started.refusal, run: started } };
        }
        let current = started;
        if (current.status === "prompting") {
          current = await ctx.driver.answer(current.runId, compName);
        }
        if (current.status === "prompting") {
          current = await ctx.driver.answer(current.runId, text);
        }
        return { ok: true, value: { applied: current.status === "done", run: current } };
      }
      const violations = graphLockViolation(drawing.nodeGraph(), {
        commands: [{ id: "graph.nodeText", answers: [text] }],
        note: null,
      });
      if (violations.length > 0) {
        return {
          ok: true,
          value: { applied: false, refusal: "locked-node", lockedNodes: violations },
        };
      }
      const started = await ctx.driver.run("graph.nodeText");
      if (started.status === "refused") {
        return { ok: true, value: { applied: false, refusal: started.refusal, run: started } };
      }
      const done =
        started.status === "prompting"
          ? await ctx.driver.answer(started.runId, text)
          : started;
      return {
        ok: true,
        value: { applied: done.status === "done", run: done },
      };
    }

    case "draft_shader_read": {
      const drawing = ctx.session.currentDrawing();
      if (!mayRead(ctx.connectionId, drawing.id)) {
        return { ok: true, value: { allowed: false, reason: "not-consented" } };
      }
      const rawName = str(params, "name");
      const nameFilter = rawName && rawName.trim() ? rawName.trim() : null;
      const mats = nameFilter
        ? materialsNamed(drawing.materials(), nameFilter)
        : drawing.materials();
      return {
        ok: true,
        value: {
          allowed: true,
          reference: buildShaderGraphLlmReference(),
          materials: mats.map((m) => ({
            id: m.id,
            name: m.name,
            hasShaderGraph: Boolean(m.shaderGraph),
            lockedNodes: m.shaderGraph
              ? m.shaderGraph.nodes.filter((n) => n.locked).map((n) => n.id).sort()
              : [],
            text: m.shaderGraph ? printShaderGraph(m.shaderGraph) : null,
          })),
        },
      };
    }

    case "draft_shader_apply": {
      const name = str(params, "name");
      const graph = str(params, "graph");
      if (name === null) return bad("name must be a string");
      if (graph === null) return bad("graph must be a string");
      const drawing = ctx.session.currentDrawing();
      const parsed = parseShaderGraphInput(graph);
      if ("error" in parsed) {
        return { ok: true, value: { applied: false, refusal: "invalid-shader", error: parsed.error } };
      }
      const existing = materialsNamed(drawing.materials(), name)[0];
      const violations = shaderGraphLockViolation(existing?.shaderGraph, parsed.graph);
      if (violations.length > 0) {
        return {
          ok: true,
          value: { applied: false, refusal: "locked-node", lockedNodes: violations },
        };
      }
      const started = await ctx.driver.run("material.shaderGraph");
      if (started.status === "refused") {
        return { ok: true, value: { applied: false, refusal: started.refusal, run: started } };
      }
      let current = started;
      if (current.status === "prompting") current = await ctx.driver.answer(current.runId, name);
      if (current.status === "prompting") current = await ctx.driver.answer(current.runId, graph);
      return { ok: true, value: { applied: current.status === "done", run: current } };
    }

    case "draft_bim_summary": {
      const drawing = ctx.session.currentDrawing();
      if (!mayRead(ctx.connectionId, drawing.id)) {
        return { ok: true, value: { allowed: false, reason: "not-consented" } };
      }
      const docKind = documentKindOf(drawing);
      const summary = getBimCanvasHooks()?.getBimSummary?.(drawing) ?? null;
      return {
        ok: true,
        value: {
          allowed: true,
          docKind,
          isBim: docKind === "ambd" || summary !== null,
          summary,
        },
      };
    }

    case "draft_skills": {
      const drawing = ctx.session.currentDrawing();
      return {
        ok: true,
        value: {
          skills: listSkills(),
          projectBrief: getProjectBrief(drawing.id),
        },
      };
    }

    case "draft_capture_viewport": {
      const drawing = ctx.session.currentDrawing();
      if (!mayRead(ctx.connectionId, drawing.id)) {
        return { ok: true, value: { allowed: false, reason: "not-consented" } };
      }
      const shot = ctx.captureViewport?.() ?? null;
      if (!shot) {
        return { ok: true, value: { allowed: true, captured: false, reason: "no-viewport" } };
      }
      return { ok: true, value: { allowed: true, captured: true, ...shot } };
    }

    case "draft_scene_audit": {
      const drawing = ctx.session.currentDrawing();
      if (!mayRead(ctx.connectionId, drawing.id)) {
        return { ok: true, value: { allowed: false, reason: "not-consented" } };
      }
      const report = auditDrawingScene(drawing);
      const wantsFix = Boolean(
        params && typeof params === "object" && (params as Record<string, unknown>).autoFix === true,
      );
      const fix = wantsFix && report.issueCount > 0 ? autoFixSceneIssues(drawing, report) : null;
      return {
        ok: true,
        value: {
          allowed: true,
          ...report,
          ...(fix ? { fixedCount: fix.fixedCount, actions: fix.actions } : {}),
        },
      };
    }

    case "draft_surface_probe": {
      if (!params || typeof params !== "object") {
        return { ok: false, error: { code: "bad-params", detail: "x" } };
      }
      const o = params as Record<string, unknown>;
      if (typeof o.x !== "number" || !Number.isFinite(o.x)) {
        return { ok: false, error: { code: "bad-params", detail: "x" } };
      }
      if (typeof o.y !== "number" || !Number.isFinite(o.y)) {
        return { ok: false, error: { code: "bad-params", detail: "y" } };
      }
      const drawing = ctx.session.currentDrawing();
      if (!mayRead(ctx.connectionId, drawing.id)) {
        return { ok: true, value: { allowed: false, reason: "not-consented" } };
      }
      const x = o.x;
      const y = o.y;
      const z = typeof o.z === "number" && Number.isFinite(o.z) ? o.z : 0;
      const indoor = o.indoor === true;
      const probe = probeSurfaceMetrics({ x, y, z }, getLightingState(), {
        indoor,
        entities: drawing.modelSpace().all(),
      });
      return { ok: true, value: { allowed: true, ...probe } };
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
