import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CommandSession } from "../commands/session";
import { BridgeDriver } from "../bridge/driver";
import { Drawing } from "../engine/scene/drawing";
import { dispatch, manifest, type BridgeContext } from "../bridge/protocol";
import { registry } from "../commands/registryCore";
import type { PluginChannel } from "./pluginChannel";
import type { PluginCandidate } from "./pluginFolder";
import { connectionIdFor, takeReadRefusal } from "./pluginConsent";
import { hostPlugin } from "./pluginSession";
import { loadPlugin, stopAllPlugins, stopPlugin, type LoaderIo } from "./pluginLoader";

/**
 * `draft_register_command` — the one verb a bridge client never needed, over
 * the wire it now arrives on.
 *
 * ⚠⚠ **The identity comes from the CONNECTION, never from the params.** That is
 * what makes namespacing structural rather than a check on a field the caller
 * controls, and it is why a socket client cannot register at all.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

function fakeChannel(): PluginChannel & { sent: string[]; reply: (f: string) => void } {
  const sent: string[] = [];
  let listener: ((f: string) => void) | null = null;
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

let channels: ReturnType<typeof fakeChannel>[] = [];

const io = (): LoaderIo => ({
  readSource: async () => "self.x = 1;",
  hash: async (s) => `hash-of-${s.length}`,
  channelFor: () => {
    const ch = fakeChannel();
    channels.push(ch);
    return ch;
  },
});

const candidate = (id = "demo"): PluginCandidate => ({
  file: `${id}.js`,
  path: `/plugins/${id}.js`,
  id,
  refusal: null,
});

function context(connectionId: string): BridgeContext {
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
    connectionId,
  };
}

const send = (conn: string, params: unknown) =>
  dispatch(context(conn), "draft_register_command", params);

const good = { id: "plugin.demo.hello", title: "Hello", aliases: ["phello"] };

beforeEach(async () => {
  stopAllPlugins();
  channels = [];
  await loadPlugin(candidate(), io());
});

afterEach(() => {
  stopAllPlugins();
});

describe("a plugin registers a command over a frame", () => {
  it("puts it on the register, reachable by id and by alias", async () => {
    const r = await send(connectionIdFor("demo"), good);
    expect(r).toEqual({ ok: true, value: { registered: true, refusal: null, heldBy: null } });
    expect(registry.get("plugin.demo.hello")).toBeDefined();
    expect(registry.resolve("phello")?.id).toBe("plugin.demo.hello");
  });

  it("aliases are optional", async () => {
    const r = await send(connectionIdFor("demo"), { id: "plugin.demo.x", title: "X" });
    expect(r.ok).toBe(true);
    expect(registry.get("plugin.demo.x")).toBeDefined();
  });

  /** ⚠ `params` arrived from a worker, so every element is checked, not the array. */
  it("refuses a bad frame as a PROTOCOL error, not as a registration refusal", async () => {
    for (const params of [{}, { id: "plugin.demo.a" }, { title: "T" }, null, [], "x"]) {
      expect((await send(connectionIdFor("demo"), params)).ok, JSON.stringify(params)).toBe(false);
    }
    const r = await send(connectionIdFor("demo"), { ...good, aliases: ["ok", 7] });
    expect(r.ok).toBe(false);
  });
});

describe("⚠⚠ the refusals survive the trip, and say WHOSE", () => {
  it("a duplicate id is refused and names the holder", async () => {
    await send(connectionIdFor("demo"), good);
    const again = await send(connectionIdFor("demo"), good);
    expect(again).toEqual({
      ok: true,
      value: { registered: false, refusal: "id-taken", heldBy: "plugin.demo.hello" },
    });
  });

  /** ⚠ Without `heldBy` an author cannot tell Draft from another plugin from themselves. */
  it("a CORE alias is refused and names the core command", async () => {
    const r = await send(connectionIdFor("demo"), { ...good, aliases: ["l"] });
    expect(r.ok).toBe(true);
    const v = (r as { value: { refusal: string; heldBy: string } }).value;
    expect(v.refusal).toBe("alias-taken");
    expect(v.heldBy).toBeTruthy();
    expect(registry.get("plugin.demo.hello")).toBeUndefined();
  });

  /**
   * ⚠⚠ **A plugin cannot claim another's prefix by ASKING to.** The id it sends
   * is checked against the prefix derived from its own connection, so this is
   * refused by where the identity comes from rather than by a field it controls.
   */
  it("a FOREIGN prefix is refused", async () => {
    const r = await send(connectionIdFor("demo"), { ...good, id: "plugin.other.hello" });
    expect((r as { value: { refusal: string } }).value.refusal).toBe("not-namespaced");
    expect(registry.get("plugin.other.hello")).toBeUndefined();
  });

  it("a core id is refused for the same reason", async () => {
    const r = await send(connectionIdFor("demo"), { ...good, id: "draw.line" });
    expect((r as { value: { refusal: string } }).value.refusal).toBe("not-namespaced");
  });
});

describe("⚠⚠ a network client cannot register at all", () => {
  it("a socket connection gets unknown-tool", async () => {
    const r = await send("ws://127.0.0.1:4517", good);
    expect(r).toEqual({ ok: false, error: { code: "unknown-tool", detail: "draft_register_command" } });
    expect(registry.get("plugin.demo.hello")).toBeUndefined();
  });

  /**
   * ⚠ Not in the manifest, deliberately. The manifest is what an AI client is
   * OFFERED, and offering a verb it can only ever be refused would be a lie in
   * the tool list.
   */
  it("and it is not offered in the tool list", () => {
    expect(manifest().map((t) => t.name)).not.toContain("draft_register_command");
  });
});

describe("⚠⚠ registering is not READING, so it must not prompt", () => {
  /**
   * ⚠⚠ **A plugin registering a command has not touched the drawing.** If this
   * prompted, the gate would have moved from reading to RUNNING — which
   * reverses the measurement that put it on reading in the first place.
   *
   * ⚠ Driven through the HOST rather than through `dispatch`, because the
   * prompt hangs off the host's dispatch chain: testing the dispatcher alone
   * would pass over a host that asked for every frame.
   */
  it("no consent question is put, and the registration still lands", async () => {
    const ch = fakeChannel();
    let asked = 0;
    hostPlugin("demo", ch, () => context(connectionIdFor("demo")), async () => {
      asked++;
      return true;
    });
    ch.reply(
      JSON.stringify({ t: "dispatch", id: "1", name: "draft_register_command", params: good }),
    );
    await settle();
    await settle();
    expect(asked).toBe(0);
    expect(registry.get("plugin.demo.hello")).toBeDefined();
    // ⚠ And the gate itself recorded nothing, because nothing read.
    expect(takeReadRefusal("demo")).toBe(false);
  });
});

describe("⚠⚠ a frame-registered command does not outlive its worker", () => {
  it("stopping the plugin withdraws what a FRAME registered", async () => {
    await send(connectionIdFor("demo"), good);
    expect(registry.get("plugin.demo.hello")).toBeDefined();
    expect(stopPlugin("demo")).toBe(1);
    expect(registry.get("plugin.demo.hello")).toBeUndefined();
    expect(registry.resolve("phello")).toBeUndefined();
  });

  it("running it reaches the plugin that registered it", async () => {
    await send(connectionIdFor("demo"), good);
    const def = registry.get("plugin.demo.hello")!;
    const session = new CommandSession(new Drawing("d", "D"), {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    const running = session.run(def);
    await settle();
    expect(channels[0]?.sent.some((f) => f.includes("invoke"))).toBe(true);
    // ⚠ The plugin must ANSWER, or the run waits out `ask`'s five-second
    // timeout — which is right in the app and a hang in a test. `session.cancel`
    // does not reach an outstanding ask.
    channels[0]?.reply(JSON.stringify({ t: "result", id: "x", ok: true }));
    await running.catch(() => {});
  });
});
