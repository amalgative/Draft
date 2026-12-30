import { describe, expect, it } from "vitest";
/**
 * ⚠⚠ `../commands/registry` for its SIDE EFFECT, not for a symbol. `registryCore`
 * holds an EMPTY registry until `registry.ts` runs its 307 `register` calls — so
 * a test importing only the core would find `draw.line` missing and read every
 * refusal as correct. **The first version of this file did exactly that, and
 * eight cases passed for the wrong reason or failed for one.**
 */
import "../commands/registry";
import { registry } from "../commands/registryCore";
import type { NodeGraph } from "../engine/graph/nodeGraph";
import {
  MAX_PROPOSAL_COMMANDS,
  PROPOSABLE_EFFECTS,
  graphLockViolation,
  parseProposal,
  proposalConfirmCommands,
  proposalIsPureRead,
} from "./proposal";

/**
 * ⚠⚠ **A MODEL CHOOSES THESE COMMAND IDS**, so this file's whole job is
 * refusal. `plan.md` makes the registry the vocabulary; the corollary is that a
 * model can name any of the three hundred, and inventing is what models do.
 */
const line = (n = 1) =>
  Array.from({ length: n }, () => ({ id: "draw.line", answers: ["0,0", "10,0"] }));

describe("what a proposal may contain", () => {
  it("takes a well-formed one", () => {
    const r = parseProposal({ commands: line(2), note: "Two walls." });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.proposal.commands.length).toBe(2);
      expect(r.proposal.note).toBe("Two walls.");
    }
  });

  it("a missing note is null rather than empty", () => {
    const r = parseProposal({ commands: line() });
    expect(r.ok && r.proposal.note).toBeNull();
  });

  for (const [name, raw] of [
    ["null", null],
    ["a string", "draw a line"],
    ["an array", []],
    ["a number", 7],
  ] as const) {
    it(`refuses ${name}`, () => {
      const r = parseProposal(raw);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.refusal).toBe("not-an-object");
    });
  }

  it("refuses an empty proposal — a model that proposed nothing said nothing", () => {
    expect(parseProposal({ commands: [] })).toMatchObject({ ok: false, refusal: "no-commands" });
    expect(parseProposal({})).toMatchObject({ ok: false, refusal: "no-commands" });
  });

  /** ⚠⚠ The bound is a SAFETY property: a proposal longer than the stack cannot be rejected. */
  it("refuses more commands than the ceiling", () => {
    const r = parseProposal({ commands: line(MAX_PROPOSAL_COMMANDS + 1) });
    expect(r).toMatchObject({ ok: false, refusal: "too-many" });
    expect(parseProposal({ commands: line(MAX_PROPOSAL_COMMANDS) }).ok).toBe(true);
  });

  it("⚠ the ceiling is well below the history's depth", () => {
    // ⚠⚠ 100 is `History`'s default maxDepth. A ceiling at or above it would let
    // a proposal reach `beyond-depth`, where the earliest entries are already
    // gone and reject is a promise the machinery cannot keep.
    expect(MAX_PROPOSAL_COMMANDS).toBeLessThan(100);
  });

  /** ⚠ Inventing is what models do. */
  it("refuses a command the registry does not have", () => {
    const r = parseProposal({ commands: [{ id: "draw.squarewall", answers: [] }] });
    expect(r).toMatchObject({ ok: false, refusal: "unknown-command", detail: "draw.squarewall" });
  });

  /**
   * ⚠⚠ **THE ONE THAT MATTERS.** `file.save` writes a file no rejection can take
   * back; a `settings.` command changes the application rather than the drawing.
   * Both are real, registered commands — so the registry check passes and this
   * one has to catch them.
   */
  it("refuses a REAL command that is restricted", () => {
    for (const id of [
      "settings.aikey",
      "settings.assistant",
      "settings.aiaccess",
      "settings.mcpbridge",
      "settings.plugins",
      "file.quit",
    ]) {
      expect(registry.get(id), id).toBeDefined();
      expect(parseProposal({ commands: [{ id, answers: [] }] }), id).toMatchObject({
        ok: false,
        refusal: "not-proposable",
      });
    }
  });

  it("accepts read, view, drawing, and confirm commands across namespaces", () => {
    for (const id of [
      "inquiry.list",
      "graph.nodeList",
      "bim.clash",
      "view.pane3d",
      "panel.layers",
      "bim.wall",
      "graph.nodeText",
      "settings.units",
      "file.save",
      "settings.theme",
      "version.mark",
    ]) {
      expect(registry.get(id), id).toBeDefined();
      expect(parseProposal({ commands: [{ id, answers: [] }] }).ok, id).toBe(true);
    }
    expect(PROPOSABLE_EFFECTS).toEqual(["read", "view", "drawing", "confirm"]);
  });

  it("parses optional continue flag and identifies confirm/read helpers", () => {
    const r = parseProposal({
      commands: [{ id: "graph.nodeList", answers: [] }],
      continue: true,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.proposal.continue).toBe(true);
    expect(proposalIsPureRead(r.proposal)).toBe(true);
    expect(proposalConfirmCommands(r.proposal)).toEqual([]);

    const mixed = parseProposal({
      commands: [
        { id: "file.save", answers: [] },
        { id: "file.save", answers: [] },
        { id: "draw.line", answers: [] },
      ],
    });
    expect(mixed.ok).toBe(true);
    if (!mixed.ok) return;
    expect(proposalIsPureRead(mixed.proposal)).toBe(false);
    expect(proposalConfirmCommands(mixed.proposal)).toEqual(["file.save"]);
  });

  it("detects graphLockViolation across node commands and nodeText edits", () => {
    const g: NodeGraph = {
      nodes: [
        { id: "n1", type: "number", params: { value: 5 }, locked: true },
        { id: "n2", type: "number", params: { value: 10 } },
      ],
      wires: [],
    };
    expect(
      graphLockViolation(g, {
        commands: [{ id: "graph.nodeDelete", answers: ["n1"] }],
        note: null,
      }),
    ).toEqual(["n1"]);
    expect(
      graphLockViolation(g, {
        commands: [{ id: "graph.nodeSet", answers: ["n1", "value", "9"] }],
        note: null,
      }),
    ).toEqual(["n1"]);
    expect(
      graphLockViolation(g, {
        commands: [{ id: "graph.nodeMove", answers: ["n1", "0,0"] }],
        note: null,
      }),
    ).toEqual(["n1"]);
    expect(
      graphLockViolation(g, {
        commands: [{ id: "graph.nodeDisconnect", answers: ["n1.value"] }],
        note: null,
      }),
    ).toEqual(["n1"]);
    // Editing unlocked sibling node via nodeText while preserving locked n1 passes
    expect(
      graphLockViolation(g, {
        commands: [
          {
            id: "graph.nodeText",
            answers: ["n1 = number(value: 5) [locked]\nn2 = number(value: 20)\nn3 = number(value: 3)"],
          },
        ],
        note: null,
      }),
    ).toEqual([]);
    // Dropping [locked] or changing params on n1 fails
    expect(
      graphLockViolation(g, {
        commands: [{ id: "graph.nodeText", answers: ["n1 = number(value: 5)\nn2 = number(value: 20)"] }],
        note: null,
      }),
    ).toEqual(["n1"]);
    expect(
      graphLockViolation(g, {
        commands: [{ id: "graph.nodeText", answers: ["n1 = number(value: 9) [locked]"] }],
        note: null,
      }),
    ).toEqual(["n1"]);
    // Unlocked node deletion is allowed
    expect(
      graphLockViolation(g, {
        commands: [{ id: "graph.nodeDelete", answers: ["n2"] }],
        note: null,
      }),
    ).toEqual([]);
  });

  it("refuses answers that are not strings", () => {
    const r = parseProposal({ commands: [{ id: "draw.line", answers: [1, 2] }] });
    expect(r).toMatchObject({ ok: false, refusal: "bad-answers" });
  });

  it("missing answers are an empty list, not a refusal", () => {
    const r = parseProposal({ commands: [{ id: "draw.line" }] });
    expect(r.ok && r.proposal.commands[0]?.answers).toEqual([]);
  });

  /** ⚠ A refusal names WHICH command, or an author cannot act on it. */
  it("names the offending command", () => {
    const r = parseProposal({
      commands: [{ id: "draw.line", answers: [] }, { id: "settings.aikey", answers: [] }],
    });
    expect(r).toMatchObject({ ok: false, detail: "settings.aikey" });
  });
});
