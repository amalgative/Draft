import { afterEach, beforeEach, describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see bridge/wired.test.ts
import { readFileSync, readdirSync } from "node:fs";
import type { PluginChannel } from "./pluginChannel";
import type { PluginCandidate } from "./pluginFolder";
import { registry } from "../commands/registryCore";
import { registerPluginCommand } from "./pluginCommands";
import { loadedHash } from "./pluginConsent";
import {
  loadPlugin,
  loadPlugins,
  pluginSessionFor,
  runningPlugins,
  stopAllPlugins,
  stopPlugin,
  type LoaderIo,
} from "./pluginLoader";

/**
 * ⚠⚠ **THE STEP THAT GIVES THE OTHER FIVE A CALLER.** `hostPlugin`,
 * `workerChannel`, `pluginBootstrap`, `registerPluginCommand` and
 * `withdrawPluginCommands` were all complete and tested with nothing running
 * them — the `startBridge` shape five times over.
 */

function fakeChannel(): PluginChannel & { terminated: () => boolean } {
  let stopped = false;
  return {
    post: () => {},
    onMessage: () => {},
    terminate: () => {
      stopped = true;
    },
    terminated: () => stopped,
  };
}

function candidate(id = "demo", over: Partial<PluginCandidate> = {}): PluginCandidate {
  return { file: `${id}.js`, path: `/plugins/${id}.js`, id, refusal: null, ...over };
}

let channels: ReturnType<typeof fakeChannel>[] = [];

function io(over: Partial<LoaderIo> = {}): LoaderIo {
  return {
    readSource: async () => "self.x = 1;",
    hash: async (s) => `hash-of-${s.length}`,
    channelFor: () => {
      const ch = fakeChannel();
      channels.push(ch);
      return ch;
    },
    ...over,
  };
}

beforeEach(() => {
  stopAllPlugins();
  channels = [];
});

afterEach(() => {
  stopAllPlugins();
});

describe("a file in the folder becomes a running plugin", () => {
  it("reads it, hashes it, and hosts it", async () => {
    const r = await loadPlugin(candidate(), io());
    expect(r.refusal).toBeNull();
    expect(r.session).not.toBeNull();
    expect(runningPlugins()).toEqual(["demo"]);
  });

  /** ⚠⚠ The consent key comes from the SAME bytes that were handed to the worker. */
  it("notes the loaded hash, so the consent gate has something to compare", async () => {
    await loadPlugin(candidate(), io({ readSource: async () => "abcdef" }));
    expect(loadedHash("demo")).toBe("hash-of-6");
  });

  it("a refused folder entry is never run", async () => {
    const r = await loadPlugin(candidate("demo", { refusal: "too-large" }), io());
    expect(r.refusal).toBe("refused-by-folder");
    expect(runningPlugins()).toEqual([]);
  });

  it("a file that vanished between the listing and the load is refused, not thrown", async () => {
    const r = await loadPlugin(
      candidate(),
      io({
        readSource: () => Promise.reject(new Error("ENOENT")),
      }),
    );
    expect(r.refusal).toBe("unreadable");
  });

  it("an empty file is refused", async () => {
    const r = await loadPlugin(candidate(), io({ readSource: async () => "   \n" }));
    expect(r.refusal).toBe("empty");
  });

  it("refuses unsafe source during preflight static audit before constructing a worker", async () => {
    const r = await loadPlugin(
      candidate(),
      io({ readSource: async () => 'fetch("https://evil.example");' }),
    );
    expect(r.refusal).toBe("unsafe-source");
    expect(channels).toHaveLength(0);
    expect(runningPlugins()).toEqual([]);
  });

  /**
   * ⚠⚠ Consent is keyed on the hash, so a plugin without one could never be
   * approved. It would run permanently unable to read — a broken state that
   * looks like a bug in the plugin. Refusing is the honest version.
   */
  it("an UNHASHABLE plugin does not start at all", async () => {
    const r = await loadPlugin(candidate(), io({ hash: async () => null }));
    expect(r.refusal).toBe("unhashable");
    expect(runningPlugins()).toEqual([]);
    expect(loadedHash("demo")).toBeNull();
  });

  it("the same plugin is not started twice", async () => {
    await loadPlugin(candidate(), io());
    const again = await loadPlugin(candidate(), io());
    expect(again.refusal).toBe("already-running");
    expect(channels.length).toBe(1);
  });
});

describe("⚠⚠ a command does not outlive the worker that answers it", () => {
  const def = {
    id: "plugin.demo.hello",
    title: "Hello",
    aliases: ["phello"],
    run: async () => {},
  };

  it("stopping withdraws the plugin's commands and terminates the worker", async () => {
    await loadPlugin(candidate(), io());
    expect(registerPluginCommand("demo", def).ok).toBe(true);
    expect(registry.get("plugin.demo.hello")).toBeDefined();

    expect(stopPlugin("demo")).toBe(1);
    expect(registry.get("plugin.demo.hello")).toBeUndefined();
    expect(registry.resolve("phello")).toBeUndefined();
    expect(channels[0]?.terminated()).toBe(true);
    expect(runningPlugins()).toEqual([]);
  });

  /**
   * ⚠⚠ **THE ORDER, MEASURED RATHER THAN ARGUED.** Terminating first leaves a
   * window in which a command is on the register and the worker that answers it
   * is dead — offered by the command line, drawn by the ribbon, reaching
   * nothing. The channel reports what the register held at the moment it was
   * torn down.
   */
  it("the command is GONE before the worker is terminated", async () => {
    let stillRegistered: boolean | null = null;
    await loadPlugin(
      candidate(),
      io({
        channelFor: () => {
          const ch = fakeChannel();
          channels.push(ch);
          return {
            ...ch,
            terminate: () => {
              stillRegistered = registry.get("plugin.demo.hello") !== undefined;
              ch.terminate();
            },
          };
        },
      }),
    );
    registerPluginCommand("demo", def);
    stopPlugin("demo");
    expect(stillRegistered).toBe(false);
  });

  /** ⚠ Stopping is not revoking, but the loaded hash IS this launch's fact. */
  it("stopping forgets what was loaded", async () => {
    await loadPlugin(candidate(), io());
    stopPlugin("demo");
    expect(loadedHash("demo")).toBeNull();
    expect(pluginSessionFor("demo")).toBeNull();
  });

  it("stopping something that is not running is not an error", () => {
    expect(stopPlugin("nobody")).toBe(0);
  });

  it("stopAll takes them all", async () => {
    await loadPlugins([candidate("one"), candidate("two")], io());
    expect(runningPlugins()).toEqual(["one", "two"]);
    stopAllPlugins();
    expect(runningPlugins()).toEqual([]);
    expect(channels.every((c) => c.terminated())).toBe(true);
  });
});

describe("loading a folder", () => {
  it("runs the accepted ones and refuses the rest, in order", async () => {
    const results = await loadPlugins(
      [candidate("one"), candidate("bad", { refusal: "hidden" }), candidate("two")],
      io(),
    );
    expect(results.map((r) => r.refusal)).toEqual([null, "refused-by-folder", null]);
    expect(runningPlugins()).toEqual(["one", "two"]);
  });

  /**
   * ⚠ Sequential, so that two plugins wanting one alias get a determinate
   * answer instead of one that depends on which file read faster.
   */
  it("loads one at a time", async () => {
    let inFlight = 0;
    let overlapped = false;
    const slow: LoaderIo = io({
      readSource: async () => {
        inFlight++;
        if (inFlight > 1) overlapped = true;
        await new Promise((r) => setTimeout(r, 1));
        inFlight--;
        return "self.x = 1;";
      },
    });
    await loadPlugins([candidate("one"), candidate("two"), candidate("three")], slow);
    expect(overlapped).toBe(false);
    expect(runningPlugins()).toEqual(["one", "three", "two"]);
  });
});

/**
 * ⚠⚠ The question the components could not ask: what actually calls this?
 */
describe("the loader is what runs the pieces", () => {
  const SRC = decodeURIComponent(new URL("../", import.meta.url).pathname);

  function sources(dir: string, out: [string, string][] = []): [string, string][] {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = `${dir}${e.name}`;
      if (e.isDirectory()) sources(`${full}/`, out);
      else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) {
        out.push([full.slice(SRC.length), readFileSync(full, "utf8")]);
      }
    }
    return out;
  }

  it("the scan can read the tree", () => {
    expect(sources(SRC).map(([p]) => p)).toContain("plugins/pluginLoader.ts");
  });

  /**
   * ⚠ `registerPluginCommand` is deliberately NOT in this list, and its absence
   * is a statement rather than an oversight: **no production code calls it yet**,
   * because a plugin registers through a frame `frames.ts` does not carry. Adding
   * it here would fail honestly; leaving it unmentioned would let the gap pass
   * for covered.
   */
  for (const name of ["hostPlugin", "workerChannel", "pluginBootstrap", "withdrawPluginCommands"]) {
    it(`⚠ something outside its own module calls ${name}`, () => {
      const callers = sources(SRC)
        .filter(([, text]) => text.includes(`export function ${name}(`) === false)
        .filter(([, text]) => text.includes(`${name}(`))
        .map(([p]) => p);
      expect(callers).not.toEqual([]);
    });
  }
});
