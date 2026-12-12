import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see net/versionDrift.test.ts
import { readFileSync } from "node:fs";
import { registry } from "./registryCore";
import { CommandSession } from "./session";
import { availabilityOf, unavailableReason } from "./availability";
import { Drawing } from "../engine/scene/drawing";
import "./registry";

/**
 * §11.1's availability refusals reach a caller that is not a person.
 *
 * ⚠⚠ **Run 2 of the MCP join test: `INSERT` refused with *"No block definitions
 * in this drawing"*, the drafter read it in their command log, and the agent was
 * told `{"status":"done","refusal":null}`.** Two parties, one command, opposite
 * answers — **and an agent that respects `describe` ended up in the same place
 * as one that ignored it.**
 *
 * ⚠ **DERIVED FROM THE TYPE, not from a list.** Every `CommandDef` carrying an
 * `unavailable` predicate is enumerated from the registry and driven. A list of
 * the seventeen that exist today would be a list somebody has to remember to
 * add the eighteenth to.
 */
function sessionOn(drawing: Drawing) {
  const said: { text: string; kind: string }[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => said.push({ text, kind }),
  });
  return { session, said };
}

describe("a command that cannot run says so to a program, not only to a person", () => {
  it("⚠⚠ every command unavailable on an empty drawing REFUSES when run", async () => {
    const drawing = new Drawing("d", "D");
    const state = availabilityOf(drawing);
    const gated = registry
      .all()
      .filter((d) => d.unavailable !== undefined)
      .filter((d) => unavailableReason(d, state) !== null);

    // ⚠ A positive floor: if the enumeration ever finds nothing, this test would
    // pass by doing nothing at all — the shape a green run hides best.
    expect(gated.length, "no gated command was unavailable on an empty drawing").toBeGreaterThan(3);

    const wrong: string[] = [];
    for (const def of gated) {
      const { session, said } = sessionOn(drawing);
      const refusal = await session.run(def);
      if (refusal !== "unavailable") wrong.push(`${def.id} returned ${String(refusal)}`);
      // ⚠ And the drafter still gets the sentence. `refuse` echoes as well as
      // records; a fix that only recorded would have taken the message away.
      else if (!said.some((s) => s.kind === "error")) wrong.push(`${def.id} said nothing`);
    }
    expect(wrong, "these declined without telling a program, or without telling the drafter").toEqual([]);
  });

  it("⚠ a command with no predicate is not reported as unavailable", async () => {
    // The other direction: `unavailable` must not become "anything that did
    // nothing". REGEN is always available and touches nothing.
    const { session } = sessionOn(new Drawing("d2", "D2"));
    const regen = registry.get("view.regen");
    expect(regen, "view.regen is gone — pick another always-available command").toBeDefined();
    expect(await session.run(regen!)).toBeNull();
  });

  it("⚠⚠ the PANEL guard repeats the seam by hand, and this channel cannot drive it", () => {
    /**
     * ⚠⚠ **I WROTE THIS AS A BEHAVIOURAL TEST FIRST AND IT WAS VACUOUS.** It
     * enumerated unavailable panel commands, found none, and returned early —
     * **so reverting the panel guard to `ctx.echo` passed it.** A mutant proved
     * the test asserted nothing.
     *
     * ⚠ Measured: in this channel `panels=9, withPredicate=0`. Every panel is
     * enabled, so `notBuiltMessage` is null and the `unavailable` key is never
     * added. **The behavioural path is not merely absent today — it is
     * unreachable from a test in this channel at all.**
     *
     * ⚠⚠ So the property is asserted at the SOURCE, with its limit stated: this
     * proves the guard is WRITTEN to refuse, not that it was OBSERVED refusing.
     * `blocked()` covers every other availability refusal by construction and is
     * driven for real by the test above; this one file is the exception the
     * comment in `panelCommands.ts` explains.
     */
    const src = readFileSync(
      decodeURIComponent(new URL("./view/panelCommands.ts", import.meta.url).pathname),
      "utf8",
    );
    expect(src).toContain("ctx.refuse(notBuiltMessage())");
    expect(src, "the panel guard went back to echoing").not.toMatch(
      /ctx\.echo\(notBuiltMessage/,
    );
  });
});
