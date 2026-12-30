import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see bridge/wired.test.ts
import { readFileSync, readdirSync } from "node:fs";
import "../commands/registry";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { historyFor } from "../engine/commands/historyFor";
import { serialize } from "../io/amdr";
import {
  ACCEPT_KEYWORD,
  REJECT_KEYWORD,
  answerAccept,
  answerConfirm,
  isAwaitingAccept,
  isAwaitingConfirm,
  startProposal,
} from "./proposalSession";
import { askThread } from "./askThread";
import { registry } from "../commands/registry";
import type { Proposal } from "./proposal";

/**
 * The join: a proposal arrives, runs, and the drafter keeps or discards it.
 *
 * ⚠⚠ **This is the first file in §7.3 where a drafter DOES something.** Every
 * other test here proves a part behaves; these prove the parts are joined —
 * which is the thing two finished halves look exactly like from every angle
 * except a drafter's.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

const snap = (d: Drawing): string => {
  const { handleSeq: _h, ...rest } = JSON.parse(JSON.stringify(serialize(d))) as Record<
    string,
    unknown
  >;
  return JSON.stringify(rest);
};

function harness() {
  const drawing = new Drawing("d1", "D1");
  const said: { text: string; kind: string }[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => said.push({ text, kind }),
  });
  return { drawing, session, said };
}

const lines = (n: number): Proposal => ({
  commands: Array.from({ length: n }, (_, i) => ({
    id: "draw.line",
    answers: [`0,${i}`, `10,${i}`, ""],
  })),
  note: null,
});

/** Run the join, answering the keep/discard question with `answer`. */
async function join(proposal: Proposal, answer: string | null) {
  const h = harness();
  const running = startProposal(h.session, "local", proposal);
  /**
   * ⚠⚠ **WAIT FOR THE ACCEPT QUESTION BY NAME, not for a number of ticks.** The
   * first version waited twelve macrotasks; three lines needed fewer and four
   * needed more, so the fourth answered a LINE's prompt with "Yes" and the whole
   * thing desynchronised. **`macroReplay.ts` calls its own tick count a pacing
   * heuristic and says a command awaiting real IO would outrun it** — this is
   * that, in a test, and the fix is to watch for the thing rather than to raise
   * the constant.
   */
  for (let i = 0; i < 200; i++) {
    if (h.session.pendingPrompt?.command?.endsWith("__accept")) break;
    await settle();
  }
  if (answer === null) h.session.cancel();
  else h.session.submitText(answer);
  await running;
  return h;
}

describe("⚠⚠ a drafter keeps or discards what the assistant did", () => {
  it("Yes keeps the work", async () => {
    const empty = snap(new Drawing("d1", "D1"));
    const h = await join(lines(3), "Yes");
    expect(snap(h.drawing)).not.toBe(empty);
    expect(h.said.some((s) => s.kind !== "error")).toBe(true);
  });

  it("No puts the drawing back exactly", async () => {
    const empty = snap(new Drawing("d1", "D1"));
    const h = await join(lines(3), "No");
    expect(snap(h.drawing)).toBe(empty);
  });

  /** ⚠⚠ Escape must never KEEP an edit a drafter did not ask for. */
  it("cancelling discards, it does not keep", async () => {
    const empty = snap(new Drawing("d1", "D1"));
    const h = await join(lines(2), null);
    expect(snap(h.drawing)).toBe(empty);
  });

  it("several commands leave ONE undo entry for the drafter", async () => {
    const h = await join(lines(4), "Yes");
    expect(historyFor(h.drawing).entries().length).toBe(1);
  });

  /** ⚠ A refused proposal says so and never asks the question. */
  it("a proposal Draft will not run is reported, and nothing is asked", async () => {
    const h = harness();
    const empty = snap(h.drawing);
    await startProposal(h.session, "local", lines(21));
    expect(h.session.pendingPrompt).toBeNull();
    expect(h.said.some((s) => s.kind === "error")).toBe(true);
    expect(snap(h.drawing)).toBe(empty);
  });

  /**
   * ⚠⚠ **`refuse.notRestored` has NO test, and that is stated rather than
   * hidden.** It fires when `reject()` runs and the drawing does not come back —
   * which the grouping makes unreachable, since one entry undoes as one. **A
   * fake reject would test the mock; leaving it unasserted is honest.** It is
   * there because *a drafter told "discarded" over a drawing that was not is
   * worse off than one told nothing*, and the code asks rather than assuming.
   */
  it("the restoration is CHECKED rather than assumed — the source asks", () => {
    const SRC = decodeURIComponent(new URL("./", import.meta.url).pathname);
    const text = readFileSync(`${SRC}proposalSession.ts`, "utf8");
    // ⚠⚠ The value of `reject()` FLOWS INTO the thing that decides, rather than
    // being dropped. The first version matched a ternary directly and broke the
    // moment the ternary moved into a `…Message` helper for `echoInventory` —
    // a source assertion pinned to a SHAPE rather than to the property.
    expect(text).toContain("rejectionMessage(run.ran.reject())");
    // And the helper it flows into answers differently for the two cases.
    expect(text).toContain("assistant.echo.rejected");
    expect(text).toContain("assistant.refuse.notRestored");
  });
});

/**
 * ⚠⚠ **WHAT CALLS THIS?** `startBridge` was complete, correct and dialled
 * nothing. A join nobody subscribes to is the same defect with a drafter's
 * question going into silence.
 */
describe("the bus event has a listener", () => {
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
    expect(sources(SRC).map(([p]) => p)).toContain("assistant/proposalSession.ts");
  });

  it("⚠⚠ something subscribes to assistant:propose, and calls startProposal", () => {
    const subs = sources(SRC).filter(([, t]) => t.includes('bus.on("assistant:propose"'));
    expect(subs.map(([p]) => p), "the proposal goes nowhere").not.toEqual([]);
    for (const [p, text] of subs) {
      expect(text, `${p} subscribes but does not run the proposal`).toContain("startProposal");
    }
  });

  it("⚠ and something EMITS it", () => {
    const emitters = sources(SRC)
      .filter(([p]) => !p.startsWith("assistant/"))
      .filter(([, t]) => t.includes('bus.emit("assistant:propose"'));
    expect(emitters, "nothing asks — the command never hands a proposal over").not.toEqual([]);
  });
});


/**
 * ⚠⚠ **THE PANEL'S BUTTONS, WHICH ARE A KEYBOARD.**
 *
 * §7.3's panel gained Keep and Discard on 2026-09-07 (by ruling, over the
 * PM's no-buttons design). The condition attached was *"the buttons run the same
 * path — not a parallel resolve"*, and they do: `answerAccept` submits into the
 * prompt `startProposal` is already parked on.
 *
 * ⚠ These tests exist against a FUNCTION rather than a component because this
 * app's suite has no DOM. **That is why the gate was put in `proposalSession.ts`
 * and not in the button's `onClick`** — a guard a test cannot run is a guard
 * asserted about by reading its source.
 */
describe("⚠⚠ a BUTTON answering the accept prompt is the same keyboard", () => {
  /**
   * Park a session on the accept prompt and hand it back still waiting, so a
   * test can act as the panel does. ⚠ Waits for the question BY NAME, for
   * `join`'s reason: a tick count desynchronised at four lines.
   */
  async function parked(n: number) {
    const h = harness();
    const running = startProposal(h.session, "local", lines(n));
    for (let i = 0; i < 200; i++) {
      if (isAwaitingAccept(h.session.pendingPrompt)) break;
      await settle();
    }
    return { ...h, running };
  }

  it("Keep delivers, and the work stays", async () => {
    const empty = snap(new Drawing("d1", "D1"));
    const h = await parked(3);
    expect(answerAccept(h.session, ACCEPT_KEYWORD)).toBe(true);
    await h.running;
    expect(snap(h.drawing)).not.toBe(empty);
  });

  it("Discard delivers, and the drawing comes back exactly", async () => {
    const empty = snap(new Drawing("d1", "D1"));
    const h = await parked(3);
    expect(answerAccept(h.session, REJECT_KEYWORD)).toBe(true);
    await h.running;
    expect(snap(h.drawing)).toBe(empty);
  });

  /**
   * ⚠⚠ **THE KEYWORDS THE BUTTONS SUBMIT ARE THE ONES THE PROMPT OFFERS.**
   *
   * The panel labels its buttons `assistant.button.keep`/`.discard`, which
   * translate, and submits these, which do not — the command NAME/TITLE split
   * one level down. **A button labelled correctly and submitting a word the
   * parser does not know would refuse in French and work in English**, so the
   * agreement is asserted rather than assumed.
   */
  it("⚠ and they are exactly the keywords the prompt accepts", async () => {
    const h = await parked(2);
    expect(h.session.pendingPrompt?.keywords).toEqual([ACCEPT_KEYWORD, REJECT_KEYWORD]);
    h.session.cancel();
    await h.running;
  });

  /**
   * ⚠⚠ **THE GATE, AND IT IS THE WHOLE REASON `answerAccept` EXISTS.**
   *
   * `acceptAsk` refuses to REGISTER its def because *"a drafter could type it out
   * of nowhere and accept a proposal that was never made"*. **An always-live
   * button is that same door through the mouse**: it would submit `Yes` into
   * whatever question was up.
   *
   * ⚠ The witness is a POINT prompt, deliberately. A point request takes typed
   * text as a coordinate, so an ungated Keep would not bounce off it — it would
   * be read, fail to parse, and re-ask, with the drafter having pressed a button
   * that appeared to do nothing while their LINE was still half-drawn.
   */
  it("⚠⚠ a click during ANOTHER command's prompt is refused, and submits nothing", async () => {
    const h = harness();
    const line = registry.all().find((d) => d.id === "draw.line")!;
    void h.session.run(line);
    for (let i = 0; i < 200; i++) {
      if (h.session.pendingPrompt?.kind === "point") break;
      await settle();
    }
    const asked = h.session.pendingPrompt;
    expect(asked?.kind, "LINE never reached its point prompt — this check is blind").toBe("point");

    const saidBefore = h.said.length;
    expect(answerAccept(h.session, ACCEPT_KEYWORD)).toBe(false);

    // ⚠ Both halves: it reported refusing, AND nothing reached the session.
    // `submitText` echoes its input, so a delivered answer is visible here.
    expect(h.said.length, "the answer was echoed, so it WAS submitted").toBe(saidBefore);
    expect(h.session.pendingPrompt?.kind, "LINE's prompt was consumed").toBe("point");
    h.session.cancel();
  });

  it("⚠ and on an idle session it is refused too", () => {
    const h = harness();
    expect(h.session.idle).toBe(true);
    expect(answerAccept(h.session, ACCEPT_KEYWORD)).toBe(false);
    expect(h.said.length).toBe(0);
  });
});

describe("pre-flight confirmation and closed-loop inspection", () => {
  it("gates confirm-tier commands behind __confirm and executes nothing when cancelled", async () => {
    const h = harness();
    const empty = snap(new Drawing("d1", "D1"));
    const running = startProposal(h.session, "local", {
      commands: [
        { id: "draw.line", answers: ["0,0", "10,0", ""] },
        { id: "settings.theme", answers: ["dark"] },
      ],
      note: null,
    });
    for (let i = 0; i < 200; i++) {
      if (isAwaitingConfirm(h.session.pendingPrompt)) break;
      await settle();
    }
    expect(isAwaitingConfirm(h.session.pendingPrompt)).toBe(true);
    expect(answerConfirm(h.session, REJECT_KEYWORD)).toBe(true);
    await running;
    expect(snap(h.drawing)).toBe(empty);
  });

  it("runs a 2-round read-only inspection loop followed by a Keep/Discard drawing edit", async () => {
    const h = harness();
    h.drawing.setNodeGraph({
      nodes: [{ id: "n1", type: "number", params: { value: 7 } }],
      wires: [],
    });
    const seenObservations: string[] = [];
    const running = startProposal(
      h.session,
      "local",
      {
        commands: [{ id: "graph.nodeList", answers: [] }],
        note: "Checking graph first.",
        continue: true,
      },
      {
        followUp: async (obs) => {
          seenObservations.push(obs);
          return {
            ok: true,
            proposal: {
              commands: [{ id: "draw.line", answers: ["0,0", "10,0", ""] }],
              note: "Drew line after inspection.",
            },
          };
        },
      },
    );
    for (let i = 0; i < 200; i++) {
      if (isAwaitingAccept(h.session.pendingPrompt)) break;
      await settle();
    }
    expect(seenObservations).toHaveLength(1);
    expect(seenObservations[0]).toContain("graph.nodeList");
    expect(isAwaitingAccept(h.session.pendingPrompt)).toBe(true);
    expect(answerAccept(h.session, ACCEPT_KEYWORD)).toBe(true);
    await running;
    expect([...h.drawing.all()].length).toBe(1);
    expect(askThread(h.drawing).progress).toBeNull();
    expect(askThread(h.drawing).pendingDiff).toBeNull();
  });

  it("captures viewport snapshot on inspectViewport visual-critic rounds and populates pendingDiff", async () => {
    const h = harness();
    const seenAttachments: number[] = [];
    let sawDiffDuringPrompt = false;
    const running = startProposal(
      h.session,
      "local",
      {
        commands: [{ id: "graph.nodeList", answers: [] }],
        note: "Inspecting viewport.",
        continue: true,
        inspectViewport: true,
      },
      {
        captureViewport: () => ({
          id: "vp-test",
          name: "viewport.jpg",
          mimeType: "image/jpeg",
          base64: "AAAA",
        }),
        followUp: async (obs, atts) => {
          expect(obs).toContain("[Viewport snapshot attached]");
          seenAttachments.push(atts?.length ?? 0);
          return {
            ok: true,
            proposal: {
              commands: [{ id: "draw.line", answers: ["0,0", "10,0", ""] }],
              note: "Line after visual check.",
            },
          };
        },
      },
    );
    for (let i = 0; i < 200; i++) {
      if (isAwaitingAccept(h.session.pendingPrompt)) {
        sawDiffDuringPrompt = (askThread(h.drawing).pendingDiff?.createdCount ?? 0) === 1;
        break;
      }
      await settle();
    }
    expect(seenAttachments).toEqual([1]);
    expect(sawDiffDuringPrompt).toBe(true);
    expect(answerAccept(h.session, ACCEPT_KEYWORD)).toBe(true);
    await running;
    expect(askThread(h.drawing).progress).toBeNull();
    expect(askThread(h.drawing).pendingDiff).toBeNull();
  });
});
