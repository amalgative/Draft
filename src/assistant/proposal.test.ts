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
import { MAX_PROPOSAL_COMMANDS, PROPOSABLE_PREFIXES, parseProposal } from "./proposal";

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
  it("refuses a REAL command that is not proposable", () => {
    for (const id of ["settings.aikey", "settings.assistant"]) {
      expect(registry.get(id), id).toBeDefined();
      expect(parseProposal({ commands: [{ id, answers: [] }] }), id).toMatchObject({
        ok: false,
        refusal: "not-proposable",
      });
    }
  });

  it("every proposable prefix names commands that exist", () => {
    for (const prefix of PROPOSABLE_PREFIXES) {
      const some = registry.all().filter((c) => c.id.startsWith(prefix));
      expect(some.length, `${prefix} matches nothing — the restriction is dead`).toBeGreaterThan(0);
    }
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
