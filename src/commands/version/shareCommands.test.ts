import { afterEach, describe, expect, it } from "vitest";
import { CATALOG } from "../../i18n/catalog";
import { CommandSession } from "../session";
import { historyFor } from "../../engine/commands/historyFor";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { PAPER_SIZES } from "../../engine/scene/layout";
import { startShare, endShare } from "./shareCommands";
import type { openDraftSocket } from "../../net/draftSocket";
import type { DraftClientMsg } from "../../net/draftWire";

/**
 * `SHARE`, the transport's only caller — and until this file, **the only part of
 * §18.5 with no test of its own.** `draftTransport.test.ts` proves the reconciliation
 * rules with an injected `send`; nothing proved that anything wires them to a drawing.
 * `startShare` is exported precisely so this is possible, and nobody had.
 *
 * ⚠ The socket is injected. Everything below is the real transport, the real
 * `applyIncoming` and a real `Drawing`.
 */

type SocketOpts = Parameters<typeof openDraftSocket>[0];

function rig() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  /**
   * ⚠ `CommandSession.makeContext` is private, so the three members `startShare`
   * actually reaches for are handed over directly — and all three are REAL: the
   * drawing under test, the session's own `VersionLog`, and an echo that collects
   * what a drafter would read. Nothing on the path from a granted tag to the warning
   * is stubbed, which is the seam these tests are about.
   */
  /**
   * ⚠ `idle` and `whenIdle` are REAL controls rather than stubs returning true. A
   * conflict is not put in front of a drafter who is mid-command, so a rig that always
   * reported "idle" would test only half the branch — and a rig that omitted them
   * would read `undefined`, defer forever, and pass a test about asking immediately.
   */
  let idle = true;
  const idleWaiters: (() => void)[] = [];
  const answers: string[] = [];
  const ctx = {
    drawing,
    versions: session.versions,
    // ⚠ THIS drawing's undo stack. The rig casts through `unknown`, so a missing
    // field is not a type error — it arrives as `undefined` at the first
    // `.execute` and surfaces as an UNHANDLED REJECTION rather than a failure,
    // which is a green suite with a hole in it.
    history: historyFor(drawing),
    echo: (t: string) => echoes.push(t),
    get idle() {
      return idle;
    },
    whenIdle: (fn: () => void) => {
      if (idle) fn();
      else idleWaiters.push(fn);
    },
    // §18.4 resolves by pointing; a keyword is the other half of that prompt, and it
    // is what a headless rig can answer with.
    getPoint: async () => ({ kind: "keyword", keyword: answers.shift() ?? "Mine" }),
    getString: async () => ({ kind: "keyword", keyword: answers.shift() ?? "Mine" }),
  } as unknown as Parameters<typeof startShare>[0];
  const sent: DraftClientMsg[] = [];
  let opts: SocketOpts | null = null;
  const open = (o: SocketOpts) => {
    opts = o;
    return { close: () => {} };
  };
  const go = () => {
    startShare(ctx, "doc:p/d", open, "ws://x", "me");
    // The socket "opens": the transport gets its sender, exactly as `openDraftSocket`
    // does on its `open` event.
    opts!.onOpen((m) => sent.push(m));
    return opts!;
  };
  return {
    drawing,
    session,
    echoes,
    sent,
    go,
    answers,
    setBusy: (b: boolean) => (idle = !b),
    goIdle: () => {
      idle = true;
      const w = idleWaiters.splice(0);
      for (const fn of w) fn();
    },
  };
}

afterEach(() => endShare());

describe("SHARE wires a room to the drawing", () => {
  it("asks for an identity as soon as the socket is up", () => {
    const { sent, go } = rig();
    go();
    expect(sent.some((m) => m.t === "draftIdReq"), "§18.2's tag is never requested").toBe(true);
  });

  it("applies the granted tag to the drawing", () => {
    const { drawing, go } = rig();
    const o = go();
    o.onMessage({ t: "draftIds", tag: "k7", range: { start: 1, end: 100 } });
    expect(drawing.author).toBe("k7");
  });
});

/**
 * ⚠⚠ **THE TAG ARRIVES TOO LATE FOR EVERYTHING ALREADY DRAWN.**
 *
 * Measured against the real server, two real drawings and the real transport: both
 * drafters drew before sharing, so both minted UNSCOPED ids `1` and `2`. A merge is
 * keyed on the id, so one drafter's objects overwrote the other's. **Six lines were
 * drawn between the two drawings and each ended with four**, two of them silently
 * carrying the wrong geometry — no error, no conflict, no message.
 *
 * ⚠ §18.2 opens with *"Identity is the thing to fix FIRST"* and the fix lands LAST:
 * the tag is granted at SHARE, which is after every id that matters has been minted.
 * §18.5 already sanctions the answer — *"the tag stays client-settable for the
 * offline case"* — and nothing sets one. Doing that changes how every id in every new
 * drawing is spelled, so it is a stated gap rather than something done quietly here.
 *
 * What this gates is the honest half: at the one moment the drafter can still act,
 * the hazard is said out loud and the objects at risk are counted.
 */
describe("⚠⚠ ids minted before the tag arrived", () => {
  const grant = (o: SocketOpts) =>
    o.onMessage({ t: "draftIds", tag: "k7", range: { start: 1, end: 100 } });

  it("are counted and warned about when the tag lands", () => {
    const { drawing, echoes, go } = rig();
    drawing.add(makeLine(drawing.nextId(), pt(0, 0), pt(1, 0), "0"));
    drawing.add(makeLine(drawing.nextId(), pt(0, 1), pt(1, 1), "0"));
    // ⚠ The vacuity check on the rig itself: these must really be unscoped, or the
    // assertion below would be about nothing.
    expect([...drawing.all()].map((e) => e.id), "the rig minted scoped ids").toEqual(["1", "2"]);

    const o = go();
    grant(o);
    const warned = echoes.find((t) => t.includes("drawn before this drawing was shared"));
    expect(warned, "no warning at all").toBeDefined();
    // ⚠ Read from the CATALOGUE. What this pins is the COUNT being present at
    // all — the literal "2 object(s)" was the English of the day, and a
    // migration would have detached the assertion from the sentence.
    expect(warned, "the count is what makes it actionable").toContain(
      CATALOG["share.echo.untagged.other"].replace("{count}", "2").split(" were ")[0],
    );
  });

  it("⚠ and a drawing whose ids are ALL scoped is not warned at", () => {
    // The vacuity guard. A warning on every share would be one nobody reads, and this
    // is the case that says the count means what it looks like it means.
    const { drawing, echoes, go } = rig();
    drawing.setAuthorTag("ab");
    drawing.add(makeLine(drawing.nextId(), pt(0, 0), pt(1, 0), "0"));
    expect([...drawing.all()].map((e) => e.id)).toEqual(["ab-1"]);

    const o = go();
    grant(o);
    expect(echoes.some((t) => t.includes("drawn before this drawing was shared"))).toBe(false);
  });

  it("⚠ an EMPTY drawing is not warned at either", () => {
    // The other end of the same guard: a fresh drawing has nothing at risk, and a
    // count of zero must not produce a message.
    const { echoes, go } = rig();
    const o = go();
    grant(o);
    expect(echoes.some((t) => t.includes("drawn before this drawing was shared"))).toBe(false);
  });

  it("⚠⚠ counts EVERY space, not the tab on screen", () => {
    // `all()` is the active space. Shared from an empty sheet, the count was zero
    // and the warning never came — with every object in the model at risk.
    const { drawing, echoes, go } = rig();
    drawing.add(makeLine(drawing.nextId(), pt(0, 0), pt(1, 0), "0"));
    drawing.add(makeLine(drawing.nextId(), pt(0, 1), pt(1, 1), "0"));
    const sheet = drawing.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
    drawing.setActiveSpace(sheet.id);
    drawing.add(makeLine(drawing.nextId(), pt(0, 2), pt(1, 2), "0"));
    expect([...drawing.all()], "the fixture cannot tell the active space from the drawing").toHaveLength(1);

    const o = go();
    grant(o);
    expect(echoes.find((t) => t.includes("drawn before this drawing was shared"))).toContain(
      CATALOG["share.echo.untagged.other"].replace("{count}", "3").split(" were ")[0],
    );
  });
});

/**
 * ⚠⚠ **A conflict is not put in front of a drafter who is in the middle of something.**
 * `onIncoming` fires from a socket handler, and `SHARE` returns while its own socket is
 * still opening — so the ordinary case is a drafter who typed SHARE and carried on
 * drawing. Measured live before this: the catch-up conflict took the prompt out from
 * under a half-drawn LINE, whose `getPoint` then never resolved at all.
 */
describe("a conflict and a busy drafter", () => {
  const conflicting = (id: string, y: number) => ({
    label: "Move",
    time: 0,
    author: "",
    before: [makeLine(id, pt(0, 0), pt(10, 0), "0")],
    after: [makeLine(id, pt(0, y), pt(10, y), "0")],
  });
  const frame = (delta: unknown) => ({
    t: "draftLog",
    branch: "main",
    head: 1,
    entries: [{ seq: 1, branch: "main", delta, clientId: "them" }],
  });

  it("⚠⚠ is not asked while a command is running, and IS once it finishes", () => {
    const { session, echoes, go, setBusy, goIdle, sent } = rig();
    session.versions.append(conflicting("w1", 5));
    const opts = go();
    setBusy(true);
    opts.onMessage(frame(conflicting("w1", 9)));

    // ⚠ The clause BOTH plural forms share, taken from the catalogue. Splitting
    // on the `.other` form alone asserted "conflicts" and the echo says
    // "conflict" — the singular. What this pins is that the conflict was
    // reported at all, which is true in either form.
    expect(
      echoes.some((e) =>
        e.includes(CATALOG["share.echo.conflicts.other"].split(" with another drafter")[1]),
      ),
    ).toBe(true);
    expect(
      echoes.some((e) => e.includes("when you have finished")),
      "the drafter was not told it would come back",
    ).toBe(true);
    // ⚠ And nothing of theirs was published while it was unsettled.
    expect(sent.filter((m) => m.t === "draftPush"), "an unresolved edit was published")
      .toEqual([]);

    sent.length = 0;
    goIdle();
    // Going idle asks the room for the work again, which is what re-offers it.
    expect(sent.some((m) => m.t === "draftPull"), "the conflict was never asked for again")
      .toBe(true);
  });

  it("⚠ and IS asked straight away when the drafter is free", async () => {
    const { session, echoes, go, answers } = rig();
    session.versions.append(conflicting("w1", 5));
    answers.push("Mine");
    const opts = go();
    opts.onMessage(frame(conflicting("w1", 9)));
    await new Promise((r) => setTimeout(r, 0));
    expect(
      echoes.some((e) => e.includes("Each is drawn")),
      "the resolution prompt never appeared",
    ).toBe(true);
  });

  it("⚠⚠ publishes the drafter's own side once they settle it", async () => {
    /**
     * The release has to happen BEFORE the settled merge is applied: `applyIncoming`
     * ends in `appendShared`, which marks the chain's whole length, so applying first
     * marks the drafter's own side published without sending it. Measured live — the
     * drafter resolved, their drawing was right, and the peer never saw the answer.
     */
    const { session, go, sent, answers } = rig();
    session.versions.append(conflicting("w1", 5));
    answers.push("Mine");
    const opts = go();
    opts.onMessage(frame(conflicting("w1", 9)));
    await new Promise((r) => setTimeout(r, 0));
    const out = sent
      .filter((m): m is Extract<DraftClientMsg, { t: "draftPush" }> => m.t === "draftPush")
      .flatMap((m) => m.deltas.flatMap((d) => d.after.map((e) => e.id)));
    expect(out, "the resolution never reached the room").toContain("w1");
  });
});

/**
 * ⚠ The socket retries now (Q8, decided 2026-10-03), and reports the wait as a FACT —
 * `retryInMs`. The wording is this layer's, so this is where the drafter-facing line
 * is checked: one line per failed attempt, with the wait in whole seconds.
 */
describe("⚠ the retry the socket reports reaches the drafter as one line", () => {
  it("a drop names the wait in seconds", () => {
    const { echoes, go } = rig();
    const o = go();
    echoes.length = 0;
    o.onStatus({ kind: "disconnected", retryInMs: 4000 });
    expect(echoes).toEqual([CATALOG["net.status.disconnectedRetrying"].replace("{seconds}", "4")]);
  });

  it("⚠ never connected: names the server, and the wait, and not 'Disconnected'", () => {
    const { echoes, go } = rig();
    const o = go();
    echoes.length = 0;
    o.onStatus({ kind: "unreachable", url: "ws://down:8080", retryInMs: 30_000 });
    expect(echoes).toEqual([
      CATALOG["net.status.unreachableRetrying"].replace("{url}", "ws://down:8080").replace("{seconds}", "30"),
    ]);
    expect(echoes[0]).not.toMatch(/Disconnected/);
  });
});
