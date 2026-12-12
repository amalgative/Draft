import { afterEach, describe, expect, it } from "vitest";
import { prefixFor, registerPluginCommand, withdrawPluginCommands } from "./pluginCommands";
import { registry } from "../commands/registryCore";
import "../commands/registry";
import type { CommandDef } from "../commands/types";

/**
 * 6f step three — a plugin registers a command. The one verb with no precedent.
 *
 * ⚠⚠ **A registered command is reachable from EVERY channel at once** — the
 * command line, the ribbon, a macro, the MCP bridge — because *commands are not
 * stage-gated; only panels are.* **So a mistake here is not confined to
 * plugins**, which is why this is the slice taken last.
 */
const def = (id: string, aliases: string[] = []): CommandDef =>
  ({ id, title: id, aliases, async run() {} }) as CommandDef;

afterEach(() => {
  withdrawPluginCommands("demo");
  withdrawPluginCommands("other");
});

describe("a plugin's command is namespaced, or it is refused", () => {
  it("registers one under its own prefix", () => {
    expect(registerPluginCommand("demo", def("plugin.demo.hatch")).ok).toBe(true);
    expect(registry.get("plugin.demo.hatch")).toBeDefined();
  });

  it("⚠⚠ refuses an id outside its prefix — a plugin cannot register `draw.line`", () => {
    // The whole point of the prefix: without it a plugin could replace a
    // built-in, and every census over registry.all() would stop being a fact
    // about the build.
    const r = registerPluginCommand("demo", def("draw.line"));
    expect(r.ok).toBe(false);
    expect(r.refusal).toBe("not-namespaced");
    expect(registry.get("draw.line")?.title).not.toBe("draw.line");
  });

  it("⚠ refuses another plugin's prefix", () => {
    expect(registerPluginCommand("demo", def("plugin.other.thing")).refusal).toBe("not-namespaced");
  });

  it("⚠ refuses a bare prefix with no command name", () => {
    expect(registerPluginCommand("demo", def("plugin.demo.")).refusal).toBe("bad-id");
  });
});

describe("it refuses rather than throwing, and says whose it is", () => {
  it("⚠⚠ a duplicate id is REFUSED, not thrown — and names the holder", () => {
    // registry.register throws on a duplicate, which for a plugin means a load
    // that dies rather than a plugin told no. A plugin is a program: it gets a
    // code and decides.
    expect(registerPluginCommand("demo", def("plugin.demo.hatch")).ok).toBe(true);
    const again = registerPluginCommand("demo", def("plugin.demo.hatch"));
    expect(again.ok).toBe(false);
    expect(again.refusal).toBe("id-taken");
    expect(again.heldBy, "unactionable without it").toBe("plugin.demo.hatch");
  });

  it("⚠⚠ an alias a CORE command owns is refused, not shadowed", () => {
    // registry.register says a shadowed core alias is a bug and then emits a
    // console.warn no drafter will ever see. A plugin taking `L` from LINE would
    // be invisible and maddening — so for a plugin it is a refusal, and the
    // reason it CAN be is that a plugin is told and can rename.
    const r = registerPluginCommand("demo", def("plugin.demo.l", ["l"]));
    expect(r.ok).toBe(false);
    expect(r.refusal).toBe("alias-taken");
    expect(r.heldBy).toBe("draw.line");
    expect(registry.resolve("l")?.id, "LINE lost its alias").toBe("draw.line");
  });

  it("⚠ a refused registration leaves NOTHING behind", () => {
    // Half a registration is worse than none: an id present with its aliases
    // refused, or the reverse, is a command reachable by one route only.
    registerPluginCommand("demo", def("plugin.demo.two", ["e"]));
    expect(registry.get("plugin.demo.two"), "the id was added despite refusal").toBeUndefined();
  });
});

describe("a command does not outlive the plugin that answers it", () => {
  it("⚠⚠ withdrawal removes every command and its aliases", () => {
    // Reachable and dead is worse than absent: the command line would offer it,
    // the ribbon would draw it, and running it would reach a plugin that is gone.
    registerPluginCommand("demo", def("plugin.demo.a", ["dema"]));
    registerPluginCommand("demo", def("plugin.demo.b", ["demb"]));
    expect(withdrawPluginCommands("demo")).toBe(2);
    expect(registry.get("plugin.demo.a")).toBeUndefined();
    expect(registry.resolve("dema"), "an alias outlived its command").toBeUndefined();
  });

  it("⚠⚠ withdrawal does not touch another plugin, or the core", () => {
    const before = registry.all().length;
    registerPluginCommand("demo", def("plugin.demo.a"));
    registerPluginCommand("other", def("plugin.other.a"));
    withdrawPluginCommands("demo");
    expect(registry.get("plugin.other.a"), "it took another plugin's command").toBeDefined();
    expect(registry.resolve("l")?.id, "it took a core alias").toBe("draw.line");
    withdrawPluginCommands("other");
    expect(registry.all().length, "the registry did not return to its size").toBe(before);
  });

  it("⚠ withdrawing a plugin that registered nothing is not an error", () => {
    expect(withdrawPluginCommands("never-existed")).toBe(0);
  });

  it("⚠ the prefix is derived, never spelled twice", () => {
    expect(prefixFor("demo")).toBe("plugin.demo.");
  });
});
