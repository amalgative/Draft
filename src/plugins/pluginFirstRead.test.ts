import { beforeEach, describe, expect, it } from "vitest";
import { CommandSession } from "../commands/session";
import { BridgeDriver } from "../bridge/driver";
import { Drawing } from "../engine/scene/drawing";
import type { BridgeContext } from "../bridge/protocol";
import { hostPlugin } from "./pluginSession";
import type { PluginChannel } from "./pluginChannel";
import {
  approvePlugin,
  forgetLoaded,
  noteLoaded,
  onConsentChanged,
  revokeAllPlugins,
} from "./pluginConsent";

/**
 * §5.3 — a plugin's FIRST READ asks, and a yes makes that same read succeed.
 *
 * ⚠⚠ **Driven by the GATE, not by a list of read verbs.** `draft_state` must not
 * prompt and `draft_summary` must; nothing here tells the host which is which,
 * and that is the property under test — a fourth reader added later would prompt
 * without this file changing.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));
const HASH = "a".repeat(64);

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

function context(): BridgeContext {
  const drawing = new Drawing("p", "P");
  drawing.name = "P";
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

// ⚠ `name`, not `method` — `handleFrame` answers a frame with the wrong field
// with NULL and no reply at all, which reads in a test exactly like a dispatch
// that was never delivered.
const frame = (name: string, id = "1") =>
  JSON.stringify({ t: "dispatch", id, name, params: {} });

/** The `allowed` field of the dispatched read, or null if the reply is not one. */
function allowedIn(sent: readonly string[]): boolean | null {
  const last = sent[sent.length - 1];
  if (!last) return null;
  const parsed = JSON.parse(last) as { value?: { allowed?: unknown }; result?: unknown };
  const value = (parsed.value ?? (parsed.result as { value?: { allowed?: unknown } })?.value) as
    | { allowed?: unknown }
    | undefined;
  return typeof value?.allowed === "boolean" ? value.allowed : null;
}

beforeEach(() => {
  onConsentChanged(null);
  revokeAllPlugins();
  forgetLoaded("demo");
  noteLoaded("demo", HASH);
});

describe("a plugin's first read asks the drafter", () => {
  it("⚠⚠ a YES re-runs the SAME frame, so the first read succeeds", async () => {
    const ch = fake();
    let asked = 0;
    hostPlugin("demo", ch, context, async () => {
      asked++;
      approvePlugin("demo", HASH);
      return true;
    });
    ch.reply(frame("draft_summary"));
    await settle();
    await settle();
    expect(asked).toBe(1);
    expect(allowedIn(ch.sent)).toBe(true);
  });

  it("a NO leaves the plugin with the refusal it already had", async () => {
    const ch = fake();
    let asked = 0;
    hostPlugin("demo", ch, context, async () => {
      asked++;
      return false;
    });
    ch.reply(frame("draft_summary"));
    await settle();
    await settle();
    expect(asked).toBe(1);
    expect(allowedIn(ch.sent)).toBe(false);
  });

  it("an APPROVED plugin is never asked", async () => {
    approvePlugin("demo", HASH);
    const ch = fake();
    let asked = 0;
    hostPlugin("demo", ch, context, async () => {
      asked++;
      return true;
    });
    ch.reply(frame("draft_summary"));
    await settle();
    await settle();
    expect(asked).toBe(0);
    expect(allowedIn(ch.sent)).toBe(true);
  });

  /** ⚠⚠ The property: a frame that did not READ must not prompt. */
  it("a NON-READ frame does not ask, however unapproved the plugin is", async () => {
    const ch = fake();
    let asked = 0;
    hostPlugin("demo", ch, context, async () => {
      asked++;
      return true;
    });
    ch.reply(frame("draft_list_commands"));
    await settle();
    await settle();
    expect(asked).toBe(0);
  });

  /** ⚠ Two reads, one question: the refusal is spent when it is answered. */
  it("a second read after a refusal asks again rather than looping", async () => {
    const ch = fake();
    let asked = 0;
    hostPlugin("demo", ch, context, async () => {
      asked++;
      return false;
    });
    ch.reply(frame("draft_summary", "1"));
    await settle();
    await settle();
    ch.reply(frame("draft_summary", "2"));
    await settle();
    await settle();
    expect(asked).toBe(2);
  });

  /**
   * ⚠ A refusal ANSWERED is a refusal spent. If the signal were merely read
   * rather than taken, the next frame would inherit it — and a plugin that had
   * just been told no would prompt again on a frame that reads nothing.
   */
  it("a non-read frame AFTER a refused read does not ask again", async () => {
    const ch = fake();
    let asked = 0;
    hostPlugin("demo", ch, context, async () => {
      asked++;
      return false;
    });
    ch.reply(frame("draft_summary", "1"));
    await settle();
    await settle();
    expect(asked).toBe(1);
    ch.reply(frame("draft_list_commands", "2"));
    await settle();
    await settle();
    expect(asked).toBe(1);
  });

  /**
   * ⚠⚠ **NO ASKER MEANS REFUSED, NEVER ALLOWED.** A host nothing authorised must
   * not read by default — that is the gate never firing, dressed as a
   * convenience.
   */
  it("a host with no asker refuses rather than granting", async () => {
    const ch = fake();
    hostPlugin("demo", ch, context);
    ch.reply(frame("draft_summary"));
    await settle();
    await settle();
    expect(allowedIn(ch.sent)).toBe(false);
  });
});
