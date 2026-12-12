import { describe, expect, it } from "vitest";
import { hostPlugin } from "./pluginSession";
import { pluginBootstrap, type PluginChannel } from "./pluginChannel";
import { SEALED_GLOBALS } from "./pluginSandbox";
import { CommandSession } from "../commands/session";
import { BridgeDriver } from "../bridge/driver";
import { Drawing } from "../engine/scene/drawing";
import type { BridgeContext } from "../bridge/protocol";

/**
 * 6f step one: the transport, with no Draft semantics at all.
 *
 * ⚠⚠ **`Worker` IS UNDEFINED UNDER VITEST** — measured before any of this was
 * written. So the host takes a `PluginChannel` and the only code touching
 * `Worker` decides nothing. **A host that constructed one directly would be
 * invisible to this suite and to the browser preview**, which is the gap that
 * once shipped an unclosable app.
 */
function fake(): PluginChannel & { sent: string[]; reply: (f: string) => void } {
  let listener: ((f: string) => void) | null = null;
  const sent: string[] = [];
  return {
    sent,
    post: (f) => sent.push(f),
    onMessage: (fn) => {
      listener = fn;
    },
    reply: (f) => listener?.(f),
    terminate: () => {
      listener = null;
    },
  };
}

describe("a plugin loads, says it is ready, and answers a frame", () => {
  it("starts in `starting` and reaches `ready` on the plugin's own frame", () => {
    const ch = fake();
    const p = hostPlugin("demo", ch);
    expect(p.state()).toBe("starting");
    ch.reply(JSON.stringify({ t: "ready", survived: [] }));
    expect(p.state()).toBe("ready");
    expect(p.survivors()).toEqual([]);
  });

  it("⚠⚠ reports sealed bindings that SURVIVED, rather than hiding them", () => {
    // The host decides what to do about a survivor; the worker only reports.
    // A bootstrap that refused to start over one would be unusable on a runtime
    // we have not met, and one that stayed silent would be worse.
    const ch = fake();
    const p = hostPlugin("demo", ch);
    ch.reply(JSON.stringify({ t: "ready", survived: ["fetch"] }));
    expect(p.survivors()).toEqual(["fetch"]);
  });

  it("⚠ a READY frame is never mistaken for a reply", async () => {
    // It is the plugin's own announcement, not an answer, and resolving an
    // outstanding ask with it would hand a caller a frame it did not request.
    const ch = fake();
    const p = hostPlugin("demo", ch);
    const pending = p.ask('{"t":"ping"}', 200);
    ch.reply(JSON.stringify({ t: "ready", survived: [] }));
    ch.reply('{"t":"pong"}');
    expect(await pending).toBe('{"t":"pong"}');
  });

  it("round-trips a frame", async () => {
    const ch = fake();
    const p = hostPlugin("demo", ch);
    ch.reply(JSON.stringify({ t: "ready", survived: [] }));
    const answer = p.ask('{"t":"ping"}');
    expect(ch.sent).toEqual(['{"t":"ping"}']);
    ch.reply('{"t":"pong"}');
    expect(await answer).toBe('{"t":"pong"}');
  });

  it("⚠⚠ a plugin that never answers does not hang the caller", async () => {
    const ch = fake();
    const p = hostPlugin("demo", ch);
    ch.reply(JSON.stringify({ t: "ready", survived: [] }));
    expect(await p.ask('{"t":"ping"}', 50)).toBeNull();
  });

  it("⚠ a second ask while one is outstanding is REFUSED, not queued", async () => {
    // The bridge learned this as `busy`. A driver that queues is one whose
    // caller cannot tell which answer belongs to which question.
    const ch = fake();
    const p = hostPlugin("demo", ch);
    ch.reply(JSON.stringify({ t: "ready", survived: [] }));
    const first = p.ask('{"t":"a"}', 200);
    expect(await p.ask('{"t":"b"}', 200)).toBeNull();
    ch.reply('{"t":"answer-to-a"}');
    expect(await first).toBe('{"t":"answer-to-a"}');
    expect(ch.sent).toEqual(['{"t":"a"}']);
  });

  it("⚠⚠ stopping FAILS an outstanding ask rather than leaving it hanging", async () => {
    // A caller waiting on a stopped plugin would wait forever — the bridge's
    // disconnect path carries the same rule for the same reason.
    const ch = fake();
    const p = hostPlugin("demo", ch);
    ch.reply(JSON.stringify({ t: "ready", survived: [] }));
    const pending = p.ask('{"t":"ping"}', 5000);
    p.stop();
    expect(await pending).toBeNull();
    expect(p.state()).toBe("stopped");
  });

  it("⚠ a malformed frame from the plugin reaches the ask, not the host", async () => {
    // The host does not police a plugin's answer — that is the asker's problem.
    const ch = fake();
    const p = hostPlugin("demo", ch);
    ch.reply(JSON.stringify({ t: "ready", survived: [] }));
    const pending = p.ask('{"t":"ping"}', 200);
    expect(() => ch.reply("not json at all")).not.toThrow();
    expect(await pending).toBe("not json at all");
  });

  it("⚠ `null` from the plugin does not crash the host — the null check IS the bug", () => {
    const ch = fake();
    const p = hostPlugin("demo", ch);
    expect(() => ch.reply("null")).not.toThrow();
    expect(p.state()).toBe("starting");
  });
});

describe("the bootstrap seals before the plugin is parsed", () => {
  it("⚠⚠ deletes every sealed global BEFORE the plugin body appears", () => {
    const src = pluginBootstrap("/* PLUGIN BODY */");
    const sealAt = src.indexOf("delete self[sealed[i]]");
    const bodyAt = src.indexOf("/* PLUGIN BODY */");
    expect(sealAt).toBeGreaterThan(-1);
    // A seal applied after the body is a seal the plugin has already seen past.
    expect(sealAt).toBeLessThan(bodyAt);
  });

  it("⚠ carries the seal list from ONE home, not a copy", () => {
    const src = pluginBootstrap("");
    for (const name of SEALED_GLOBALS) expect(src).toContain(JSON.stringify(name));
  });

  it("⚠⚠ never throws out of the message handler", () => {
    // An unhandled rejection in a worker is the thing nobody sees.
    const src = pluginBootstrap("");
    expect(src).toContain("catch (err)");
    expect(src).toContain('t: \'error\'');
  });
});

/**
 * 6f step two — a plugin drives Draft.
 *
 * ⚠⚠ **`handleFrame(ctx, raw)` UNCHANGED. This is wiring, not a second driver**,
 * which is the confirmation that "a plugin is a bridge client plus one verb" was
 * the right design: a plugin gets `dispatch()`'s ten verbs by being handed the
 * same function the WebSocket bridge is handed.
 */
function context(): BridgeContext {
  const drawing = new Drawing("p", "P");
  let driver!: BridgeDriver;
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => driver.note(text, kind),
  });
  driver = new BridgeDriver(session);
  return {
    session,
    driver,
    availability: { drawing, canUndo: false, canRedo: false, subobject: null },
    isShell: false,
    connectionId: "plugin.demo",
  };
}

const settle = () => new Promise((r) => setTimeout(r, 20));

describe("a plugin drives Draft through the same dispatch the bridge uses", () => {
  it("⚠⚠ asks Draft to list commands and gets the answer back", async () => {
    const ch = fake();
    const ctx = context();
    hostPlugin("demo", ch, () => ctx);
    ch.reply(JSON.stringify({ t: "ready", survived: [] }));
    ch.reply(JSON.stringify({ t: "dispatch", id: "d1", name: "draft_list_commands" }));
    await settle();
    expect(ch.sent).toHaveLength(1);
    const out = JSON.parse(ch.sent[0]) as { t: string; id: string; ok: boolean };
    expect(out.t).toBe("result");
    expect(out.id).toBe("d1");
    expect(out.ok).toBe(true);
  });

  it("⚠⚠ a REFUSAL comes back as a refusal, not as success", async () => {
    // The contract is inherited rather than reimplemented: draft_run on a
    // command that does not exist is `ok: false` with a code, exactly as it is
    // over the socket. Three times this week a refusal reached a caller as
    // success; a plugin is the fourth caller and gets it right by construction.
    const ch = fake();
    const ctx = context();
    hostPlugin("demo", ch, () => ctx);
    ch.reply(JSON.stringify({ t: "ready", survived: [] }));
    ch.reply(JSON.stringify({ t: "dispatch", id: "d2", name: "no_such_tool" }));
    await settle();
    const out = JSON.parse(ch.sent[0]) as { ok: boolean; error: { code: string } };
    expect(out.ok).toBe(false);
    expect(out.error.code).toBe("unknown-tool");
  });

  it("⚠⚠ a dispatch is never mistaken for a reply to an outstanding ask", async () => {
    // Both arrive through one onmessage. Resolving an ask with a dispatch would
    // hand the host an answer to a question it never put.
    const ch = fake();
    const ctx = context();
    const p = hostPlugin("demo", ch, () => ctx);
    ch.reply(JSON.stringify({ t: "ready", survived: [] }));
    const pending = p.ask('{"t":"ping"}', 400);
    ch.reply(JSON.stringify({ t: "dispatch", id: "d3", name: "draft_state" }));
    await settle();
    ch.reply('{"t":"pong"}');
    expect(await pending).toBe('{"t":"pong"}');
  });

  it("⚠ with NO context a plugin cannot speak, and is answered with silence", async () => {
    // Nothing authorised it. An error frame would tell an unauthorised plugin
    // what exists; silence tells it nothing, which is `handleFrame`'s own rule
    // for frames it does not recognise.
    const ch = fake();
    hostPlugin("demo", ch);
    ch.reply(JSON.stringify({ t: "ready", survived: [] }));
    ch.reply(JSON.stringify({ t: "dispatch", id: "d4", name: "draft_list_commands" }));
    await settle();
    expect(ch.sent).toEqual([]);
  });

  it("⚠⚠ a host failure ANSWERS the plugin rather than leaving it waiting", async () => {
    // handleFrame is documented never to throw, and floatingPromises still
    // counts this — rightly. The cost of being wrong is not a lost log line: a
    // dispatch that rejects leaves the plugin waiting forever for a reply that
    // will never come, and a plugin cannot press Escape.
    const ch = fake();
    hostPlugin("demo", ch, () => {
      throw new Error("context exploded");
    });
    ch.reply(JSON.stringify({ t: "ready", survived: [] }));
    // ⚠ Does NOT throw out of onMessage — a throwing context would take down
    // the host's handler and the plugin would never be told.
    expect(() =>
      ch.reply(JSON.stringify({ t: "dispatch", id: "d9", name: "draft_state" })),
    ).not.toThrow();
    await settle();
    const out = JSON.parse(ch.sent[0]) as { t: string; id: string; ok: boolean; error: { code: string } };
    expect(out.t).toBe("result");
    expect(out.id, "the reply must name the dispatch it answers").toBe("d9");
    expect(out.ok).toBe(false);
    expect(out.error.code).toBe("host-failed");
  });

  it("⚠ a malformed dispatch does not crash the host", async () => {
    const ch = fake();
    const ctx = context();
    hostPlugin("demo", ch, () => ctx);
    ch.reply(JSON.stringify({ t: "ready", survived: [] }));
    expect(() => ch.reply(JSON.stringify({ t: "dispatch" }))).not.toThrow();
    await settle();
    expect(ch.sent).toEqual([]);
  });
});
