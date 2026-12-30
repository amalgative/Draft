import { describe, expect, it } from "vitest";
import "../commands/registry";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { BridgeDriver } from "../bridge/driver";
import {
  onProposalHighlightChange,
  proposalHighlightFor,
  setProposalHighlight,
} from "./proposalHighlight";
import { runProposal } from "./runProposal";
import { ACCEPT_KEYWORD, isAwaitingAccept, startProposal } from "./proposalSession";

const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("hl1", "HighlightTest");
  let driver!: BridgeDriver;
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => driver.note(text, kind),
  });
  driver = new BridgeDriver(session);
  return { drawing, session, driver };
}

describe("proposalHighlight store and lifecycle", () => {
  it("stores, notifies, and clears per-drawing created/modified sets", () => {
    const d1 = new Drawing("a", "A");
    const d2 = new Drawing("b", "B");
    let ticks = 0;
    const off = onProposalHighlightChange(() => ticks++);
    try {
      setProposalHighlight(d1, { created: ["e1"], modified: ["e2"] });
      expect(ticks).toBe(1);
      expect([...proposalHighlightFor(d1)!.created]).toEqual(["e1"]);
      expect([...proposalHighlightFor(d1)!.modified]).toEqual(["e2"]);
      expect(proposalHighlightFor(d2)).toBeNull();

      setProposalHighlight(d1, null);
      expect(ticks).toBe(2);
      expect(proposalHighlightFor(d1)).toBeNull();
    } finally {
      off();
    }
  });

  it("collects createdIds/modifiedIds in runProposal and clears highlights after Keep/Discard", async () => {
    const { session, driver } = harness();
    const run = await runProposal(session, driver, {
      commands: [{ id: "draw.line", answers: ["0,0", "10,0", ""] }],
      note: null,
    });
    expect(run.ok).toBe(true);
    if (!run.ok) return;
    expect(run.ran.createdIds.length).toBe(1);
    expect(run.ran.modifiedIds).toEqual([]);
    run.ran.reject();

    // Now drive through startProposal and verify highlight is active during __accept and cleared after
    const h = harness();
    const running = startProposal(h.session, "local", {
      commands: [{ id: "draw.line", answers: ["0,0", "5,0", ""] }],
      note: null,
    });
    for (let i = 0; i < 200; i++) {
      if (isAwaitingAccept(h.session.pendingPrompt)) break;
      await settle();
    }
    expect(isAwaitingAccept(h.session.pendingPrompt)).toBe(true);
    expect(proposalHighlightFor(h.drawing)?.created.size).toBe(1);

    h.session.submitText(ACCEPT_KEYWORD);
    await running;
    expect(proposalHighlightFor(h.drawing)).toBeNull();
  });
});
