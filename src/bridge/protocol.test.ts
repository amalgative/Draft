import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { BridgeDriver } from "./driver";
import { approveDrawing, revokeAllReads } from "./geometry";
import { dispatch, manifest, type BridgeContext } from "./protocol";

/**
 * Slice 3 — the tool surface and its dispatcher.
 *
 * ⚠⚠ **THE SWEEP IS THE POINT.** `params` is whatever arrived over a socket.
 * Redline's bridge learned what that means the expensive way: `JSON.parse("null")`
 * SUCCEEDS, so the `try/catch` around the parse did not fire and the next
 * property access threw out of an async handler — an unhandled rejection on a
 * four-byte frame. Their own note says a hand-written list of bad frames had not
 * thought of `null`, **which is the argument for sweeping the shape space rather
 * than enumerating it.** So this file sweeps every tool against every hostile
 * shape rather than listing the ones somebody imagined.
 */
function harness(): BridgeContext & { drawing: Drawing } {
  const drawing = new Drawing("p", "P");
  let driver!: BridgeDriver;
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => driver.note(text, kind),
  });
  driver = new BridgeDriver(session);
  return {
    drawing,
    session,
    driver,
    availability: { drawing, canUndo: false, canRedo: false, subobject: null },
    isShell: false,
    connectionId: "test-client",
  };
}

const TOOLS = manifest().map((t) => t.name);

/**
 * Everything a socket can deliver that is not the object a tool wants.
 *
 * ⚠ `null` is FIRST because it is the one that got through in the sibling
 * product, and it is the one a hand-written list omits: `typeof null` is
 * `"object"`, so a naive guard admits it and the property access throws.
 */
/**
 * ⚠ A formatter that cannot itself throw.
 *
 * `String(Object.create(null))` raises "Cannot convert object to primitive
 * value" — a null-prototype object has no `toString`. The sweep found that in
 * this file's own failure message before it found anything in the dispatcher,
 * which is the sweep working: a hand-written list would not have contained a
 * value that breaks the harness either.
 */
const describeShape = (v: unknown): string => {
  try {
    return JSON.stringify(v) ?? Object.prototype.toString.call(v);
  } catch {
    return Object.prototype.toString.call(v);
  }
};

const HOSTILE: readonly unknown[] = [
  null,
  undefined,
  0,
  -1,
  NaN,
  "",
  "command",
  true,
  false,
  [],
  ["draw.line"],
  {},
  { command: null },
  { command: 1 },
  { command: [] },
  { command: {} },
  { runId: null },
  { runId: 1, value: 1 },
  { runId: "r1", value: null },
  { notTheField: "draw.line" },
  Object.create(null) as unknown,
];

describe("⚠⚠ the dispatcher is TOTAL — nothing throws, everything answers", () => {
  it("every tool, against every hostile shape, returns a result", async () => {
    // ⚠ Anti-vacuity: an empty tool list or an empty hostile list would make
    // this pass while sweeping nothing.
    expect(TOOLS.length).toBeGreaterThan(6);
    expect(HOSTILE.length).toBeGreaterThan(15);

    for (const name of TOOLS) {
      for (const params of HOSTILE) {
        const ctx = harness();
        const r = await dispatch(ctx, name, params);
        expect(r, `${name} with ${describeShape(params)} returned nothing`).toBeDefined();
        expect(typeof r.ok, `${name}: ok is not a boolean`).toBe("boolean");
        if (!r.ok) expect(r.error.code).toMatch(/^(unknown-tool|bad-params)$/);
        // ⚠ And whatever came back is JSON, on the same terms as slices 1 and 2.
        expect(JSON.parse(JSON.stringify(r))).toEqual(r);
        ctx.session.cancel();
      }
    }
  });

  it("an unknown tool is a CODE, not a throw", async () => {
    const ctx = harness();
    const r = await dispatch(ctx, "draft_delete_everything", {});
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe("unknown-tool");
      expect(r.error.detail).toBe("draft_delete_everything");
    }
  });

  it("⚠ a hostile shape never reaches a command", async () => {
    // The failure this prevents is not a bad answer — it is a malformed frame
    // starting a command with garbage and changing the drawing.
    for (const params of HOSTILE) {
      const ctx = harness();
      await dispatch(ctx, "draft_run", params);
      expect([...ctx.drawing.all()], `${describeShape(params)} reached the drawing`).toHaveLength(0);
      ctx.session.cancel();
    }
  });
});

describe("⚠ the manifest and the dispatcher agree", () => {
  it("every tool in the manifest dispatches, and nothing else does", async () => {
    const ctx = harness();
    for (const name of TOOLS) {
      const r = await dispatch(ctx, name, {});
      // A declared tool must not answer "unknown-tool" — that is the manifest
      // promising something the dispatcher does not have.
      if (!r.ok) expect(r.error.code, `${name} is in the manifest but not dispatched`).not.toBe("unknown-tool");
      ctx.session.cancel();
    }
  });

  it("⚠ every REQUIRED parameter is one the dispatcher actually rejects", async () => {
    // The other direction: a schema that requires a field the dispatcher ignores
    // would make callers send something that does not matter, and a dispatcher
    // requiring a field the schema omits would refuse a call the LLM was told
    // was valid. Both are drift between two hand-written lists.
    for (const tool of manifest()) {
      const ctx = harness();
      if (tool.inputSchema.required.length === 0) {
        const r = await dispatch(ctx, tool.name, {});
        expect(r.ok, `${tool.name} declares no required params but refused {}`).toBe(true);
      } else {
        const r = await dispatch(ctx, tool.name, {});
        expect(r.ok, `${tool.name} requires ${tool.inputSchema.required.join(",")} but accepted {}`).toBe(
          false,
        );
      }
      ctx.session.cancel();
    }
  });

  it("declares a schema for every tool, with descriptions a model can act on", () => {
    for (const tool of manifest()) {
      expect(tool.description.length, `${tool.name} has no useful description`).toBeGreaterThan(30);
      expect(tool.inputSchema.type).toBe("object");
      for (const key of tool.inputSchema.required) {
        expect(Object.keys(tool.inputSchema.properties), `${tool.name} requires an undeclared ${key}`).toContain(key);
      }
    }
  });
});

describe("the tools do what slices 1 and 2 already do", () => {
  it("lists commands, describes one, and reports state", async () => {
    const ctx = harness();
    const list = await dispatch(ctx, "draft_list_commands", {});
    expect(list.ok && Array.isArray(list.value)).toBe(true);

    const one = await dispatch(ctx, "draft_describe_command", { command: "l" });
    expect(one.ok && (one.value as { id: string }).id).toBe("draw.line");

    // ⚠ An unknown command is an ANSWER (null), not an error — the caller asked
    // about something that does not exist rather than calling badly.
    const missing = await dispatch(ctx, "draft_describe_command", { command: "nope" });
    expect(missing.ok && missing.value).toBeNull();

    const state = await dispatch(ctx, "draft_state", {});
    expect(state.ok && (state.value as { busy: boolean }).busy).toBe(false);
  });

  it("runs, answers, and undoes a command end to end", async () => {
    const ctx = harness();
    const started = await dispatch(ctx, "draft_run", { command: "draw.line" });
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const runId = (started.value as { runId: string }).runId;

    await dispatch(ctx, "draft_answer", { runId, value: "0,0" });
    await dispatch(ctx, "draft_answer", { runId, value: "10,0" });
    // ⚠ The empty string is Enter, and it is a valid VALUE rather than a missing
    // one — a dispatcher that treated "" as absent would make a run unfinishable.
    const done = await dispatch(ctx, "draft_answer", { runId, value: "" });
    expect(done.ok).toBe(true);
    if (!done.ok) return;
    expect((done.value as { status: string }).status).toBe("done");
    expect([...ctx.drawing.all()].length).toBeGreaterThan(0);

    const undone = await dispatch(ctx, "draft_undo_run", { runId });
    expect(undone.ok && (undone.value as { undone: boolean }).undone).toBe(true);
    expect([...ctx.drawing.all()]).toHaveLength(0);
  });

  it("⚠ the summary refuses an unapproved connection, through the tool surface", async () => {
    revokeAllReads();
    const ctx = harness();
    const r = await dispatch(ctx, "draft_summary", {});
    expect(r.ok && r.value).toEqual({ allowed: false, reason: "not-consented" });
  });

  it("⚠⚠ and the dispatcher passes the CALLER's id, not a fixed one", async () => {
    revokeAllReads();
    try {
      approveDrawing("test-client", "p");
      const mine = await dispatch(harness(), "draft_summary", {});
      expect(mine.ok && (mine.value as { allowed: boolean }).allowed).toBe(true);
      // A different client must still be refused — if the dispatcher ignored
      // ctx.connectionId, one approval would open the door to every client.
      const theirs = await dispatch({ ...harness(), connectionId: "other" }, "draft_summary", {});
      expect(theirs.ok && (theirs.value as { reason: string }).reason).toBe("not-consented");
    } finally {
      revokeAllReads();
    }
  });

  it("supports MCP Bridge v2 tools with consent and node-lock enforcement", async () => {
    revokeAllReads();
    const ctx = harness();
    ctx.drawing.setNodeGraph({
      nodes: [{ id: "n1", type: "number", params: { value: 5 }, locked: true }],
      wires: [],
    });

    // Consent-gated read tools refuse until approved
    expect(await dispatch(ctx, "draft_graph_read", {})).toMatchObject({
      ok: true,
      value: { allowed: false, reason: "not-consented" },
    });
    expect(await dispatch(ctx, "draft_bim_summary", {})).toMatchObject({
      ok: true,
      value: { allowed: false, reason: "not-consented" },
    });
    expect(await dispatch(ctx, "draft_capture_viewport", {})).toMatchObject({
      ok: true,
      value: { allowed: false, reason: "not-consented" },
    });

    // draft_skills requires no consent
    const skills = await dispatch(ctx, "draft_skills", {});
    expect(skills.ok && (skills.value as { skills: unknown[] }).skills.length).toBeGreaterThanOrEqual(5);

    try {
      approveDrawing("test-client", ctx.drawing.id);
      const gr = await dispatch(ctx, "draft_graph_read", {});
      expect(gr.ok).toBe(true);
      if (gr.ok) {
        const val = gr.value as { allowed: boolean; text: string; lockedNodes: string[] };
        expect(val.allowed).toBe(true);
        expect(val.lockedNodes).toEqual(["n1"]);
        expect(val.text).toContain("[locked]");
      }

      // Refuses modifying locked node n1
      const blocked = await dispatch(ctx, "draft_graph_apply", {
        text: "n1 = number(value: 99) [locked]",
      });
      expect(blocked.ok && blocked.value).toMatchObject({
        applied: false,
        refusal: "locked-node",
        lockedNodes: ["n1"],
      });

      // Allows preserving n1 and adding unlocked sibling n2
      const applied = await dispatch(ctx, "draft_graph_apply", {
        text: "n1 = number(value: 5) [locked]\nn2 = number(value: 12)",
      });
      expect(applied.ok && (applied.value as { applied: boolean }).applied).toBe(true);
      expect(ctx.drawing.nodeGraph().nodes).toHaveLength(2);

      // Viewport capture cleanly reports unavailable when no captureViewport hook supplied
      const vp = await dispatch(ctx, "draft_capture_viewport", {});
      expect(vp.ok && vp.value).toEqual({
        allowed: true,
        captured: false,
        reason: "no-viewport",
      });

      // Hook returns snapshot when supplied
      const vpHook = await dispatch(
        {
          ...ctx,
          captureViewport: () => ({ mimeType: "image/jpeg", base64: "AAAA", width: 800, height: 600 }),
        },
        "draft_capture_viewport",
        {},
      );
      expect(vpHook.ok && vpHook.value).toEqual({
        allowed: true,
        captured: true,
        mimeType: "image/jpeg",
        base64: "AAAA",
        width: 800,
        height: 600,
      });

      // BIM summary returns docKind honestly for non-BIM drawings
      const bim = await dispatch(ctx, "draft_bim_summary", {});
      expect(bim.ok && bim.value).toMatchObject({ allowed: true, docKind: "amdr", isBim: false });

      // Component-targeted draft_graph_apply + read + locked node check
      const compApplied = await dispatch(ctx, "draft_graph_apply", {
        component: "DoorComp",
        text: "w = number(value: 900) [locked]",
      });
      expect(compApplied.ok && (compApplied.value as { applied: boolean }).applied).toBe(true);
      const compRead = await dispatch(ctx, "draft_graph_read", { component: "DoorComp" });
      expect(compRead.ok && compRead.value).toMatchObject({
        allowed: true,
        found: true,
        component: "DoorComp",
        lockedNodes: ["w"],
      });
      const compBlocked = await dispatch(ctx, "draft_graph_apply", {
        component: "DoorComp",
        text: "w = number(value: 1200) [locked]",
      });
      expect(compBlocked.ok && compBlocked.value).toMatchObject({
        applied: false,
        refusal: "locked-node",
        lockedNodes: ["DoorComp:w"],
      });

      // Shader graph MCP tools (apply, read, lock refusal)
      const shApplied = await dispatch(ctx, "draft_shader_apply", {
        name: "WallPaint",
        graph: 'c = color(hex: "#dddddd") [locked]\nout = output(roughness: 0.6)',
      });
      expect(shApplied.ok && (shApplied.value as { applied: boolean }).applied).toBe(true);
      const shRead = await dispatch(ctx, "draft_shader_read", { name: "WallPaint" });
      expect(shRead.ok && shRead.value).toMatchObject({
        allowed: true,
        materials: [{ name: "WallPaint", hasShaderGraph: true, lockedNodes: ["c"] }],
      });
      const shBlocked = await dispatch(ctx, "draft_shader_apply", {
        name: "WallPaint",
        graph: 'c = color(hex: "#111111") [locked]\nout = output(roughness: 0.6)',
      });
      expect(shBlocked.ok && shBlocked.value).toMatchObject({
        applied: false,
        refusal: "locked-node",
        lockedNodes: ["c"],
      });

      // MCP Bridge v4: draft_scene_audit & draft_surface_probe
      const auditRes = await dispatch(ctx, "draft_scene_audit", { autoFix: false });
      expect(auditRes.ok && auditRes.value).toMatchObject({
        allowed: true,
        ok: true,
      });
      const probeRes = await dispatch(ctx, "draft_surface_probe", {
        x: 0,
        y: 0,
        z: 0,
        indoor: false,
      });
      expect(probeRes.ok && probeRes.value).toMatchObject({
        allowed: true,
      });
      expect(
        probeRes.ok && typeof (probeRes.value as { illuminanceLux: number }).illuminanceLux,
      ).toBe("number");
    } finally {
      revokeAllReads();
    }
  });
});
