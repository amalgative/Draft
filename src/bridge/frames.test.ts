import { beforeEach, describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { BridgeDriver } from "./driver";
import { handleFrame, manifestFrame } from "./frames";
import { connectionRecord, resetConnectionRecord } from "./connection";
import { revokeAllReads, resetAccessRecord } from "./geometry";
import type { BridgeContext } from "./protocol";

/**
 * The wire, and **the sweep is the point**.
 *
 * ⚠⚠ Redline's bridge records that `JSON.parse("null")` SUCCEEDS, so the
 * `try/catch` around the parse does not fire and the next property access throws
 * out of an async handler — **an unhandled rejection on a four-byte frame.**
 * Their own note says a hand-written list of bad frames had not thought of
 * `null`. So this file sweeps the shape space rather than listing what someone
 * imagined, and `null` is FIRST because it is the one that got through.
 */
function harness(): BridgeContext {
  const drawing = new Drawing("w", "W");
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
    connectionId: "ws://127.0.0.1:8787",
  };
}

const HOSTILE: readonly unknown[] = [
  "null", "undefined", "0", "-1", "[]", "{}", '"a string"', "true", "false",
  "", " ", "\n", "not json at all", "{", "}", "[1,2,3]",
  '{"t":"dispatch"}',
  '{"t":"dispatch","id":1,"name":"draft_state"}',
  '{"t":"dispatch","id":"1"}',
  '{"t":"dispatch","id":"1","name":42}',
  '{"t":"manifest","tools":[]}',
  '{"t":"result","id":"1"}',
  '{"t":"dispatch","id":"1","name":"draft_state","params":null}',
  '{"__proto__":{"polluted":true}}',
  "9".repeat(5000),
  null, undefined, 0, {}, [],
];

beforeEach(() => {
  resetConnectionRecord();
  resetAccessRecord();
  revokeAllReads();
});

describe("⚠⚠ no frame can throw, whatever arrives", () => {
  it("every hostile shape resolves, and never rejects", async () => {
    expect(HOSTILE.length).toBeGreaterThan(20);
    for (const raw of HOSTILE) {
      const ctx = harness();
      // ⚠ `.resolves` rather than a try/catch: an unhandled REJECTION out of an
      // async handler is the exact failure mode the sibling shipped, and a
      // try/catch around an await would hide it rather than assert its absence.
      await expect(handleFrame(ctx, raw)).resolves.not.toThrow();
      ctx.session.cancel();
    }
  });

  it("⚠⚠ `null` — the four-byte frame that crashed the sibling", async () => {
    const ctx = harness();
    // `typeof null === "object"`, so a guard checking only the type admits it
    // and the next property access throws.
    await expect(handleFrame(ctx, "null")).resolves.toBeNull();
    expect(connectionRecord().map((e) => e.kind)).toEqual(["malformed"]);
  });

  it("⚠⚠ a frame that is not a dispatch is IGNORED, even when otherwise valid", async () => {
    /**
     * ⚠⚠ **THE THIRD FRAME IS THE WHOLE TEST, and without it a mutant deleting
     * the `t` check SURVIVED.** The first two lack a string `id` and `name`, so
     * the remaining guard rejects them whether or not `t` is examined — the
     * fixture could not produce the forbidden value.
     *
     * A `result` frame carrying a `name` is the case that matters: it is what a
     * server's own reply looks like echoed back, and under the mutant Draft
     * would RUN A COMMAND from it. Replying at all also tells whatever sent it
     * that Draft is listening and what it will say.
     */
    const ctx = harness();
    expect(await handleFrame(ctx, '{"t":"manifest","tools":[]}')).toBeNull();
    expect(await handleFrame(ctx, '{"t":"result","id":"1"}')).toBeNull();
    expect(
      await handleFrame(ctx, '{"t":"result","id":"1","name":"draft_run","params":{"command":"draw.line"}}'),
      "a result frame with a valid id and name was executed",
    ).toBeNull();
    // And nothing ran: the session is still idle.
    expect(ctx.session.idle).toBe(true);
  });

  it("records every malformed frame, so 'something tried' is answerable", async () => {
    const ctx = harness();
    for (const raw of ["null", "{", '{"t":"nope"}']) await handleFrame(ctx, raw);
    const rec = connectionRecord();
    expect(rec).toHaveLength(3);
    expect(rec.every((e) => e.kind === "malformed" && e.reason === "bad-frame")).toBe(true);
    // ⚠ The endpoint is carried, because the drafter configured it and it is the
    // only identity there is — see the threat model in `connection.ts`.
    expect(rec[0].connectionId).toBe("ws://127.0.0.1:8787");
  });
});

describe("a well-formed dispatch is answered", () => {
  it("returns a result frame carrying the caller's id", async () => {
    const ctx = harness();
    const reply = await handleFrame(ctx, '{"t":"dispatch","id":"abc","name":"draft_state"}');
    expect(reply).not.toBeNull();
    const parsed = JSON.parse(reply!) as { t: string; id: string; ok: boolean };
    expect(parsed.t).toBe("result");
    // Without the id the server cannot match a reply to its request.
    expect(parsed.id).toBe("abc");
    expect(parsed.ok).toBe(true);
  });

  it("⚠ an unknown tool is answered AND recorded — that is what probing looks like", async () => {
    const ctx = harness();
    const reply = await handleFrame(ctx, '{"t":"dispatch","id":"z","name":"draft_wipe_disk"}');
    const parsed = JSON.parse(reply!) as { ok: boolean; error?: { code: string } };
    expect(parsed.ok).toBe(false);
    expect(parsed.error?.code).toBe("unknown-tool");
    expect(connectionRecord().map((e) => e.kind)).toEqual(["refused"]);
  });

  it("⚠⚠ an unapproved geometry read is refused through the wire too", async () => {
    const ctx = harness();
    const reply = await handleFrame(ctx, '{"t":"dispatch","id":"g","name":"draft_summary"}');
    const parsed = JSON.parse(reply!) as { ok: boolean; value: { reason?: string } };
    // Consent is per (client, drawing) and absent means no — the wire is not a
    // way around it.
    expect(parsed.value.reason).toBe("not-consented");
  });

  it("⚠ every reply is JSON, on the same terms as every other bridge response", async () => {
    const ctx = harness();
    const reply = await handleFrame(ctx, '{"t":"dispatch","id":"1","name":"draft_list_commands"}');
    const parsed = JSON.parse(reply!) as unknown;
    expect(JSON.parse(JSON.stringify(parsed))).toEqual(parsed);
  });
});

describe("the manifest the app publishes on connect", () => {
  it("is JSON and carries the tools", () => {
    const parsed = JSON.parse(manifestFrame()) as { t: string; tools: { name: string }[] };
    expect(parsed.t).toBe("manifest");
    expect(parsed.tools.length).toBeGreaterThan(6);
    expect(parsed.tools.map((t) => t.name)).toContain("draft_run");
  });
});
