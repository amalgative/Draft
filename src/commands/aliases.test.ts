import { describe, expect, it, beforeEach, afterEach } from "vitest";
import {
  aliasRefusal,
  canonicalAlias,
  effectiveAliases,
  shorthandAlias,
  type AliasOverrides,
} from "./aliases";
import { registry } from "./registry";
import { aliasCommand } from "./settings/aliasCommand";
import { CommandSession } from "./session";
import { Drawing } from "../engine/scene/drawing";
import { useSettingsStore } from "../state/settingsStore";
import type { CommandDef } from "./types";

/**
 * §11.1's alias overrides — the conventional `.pgp` (spec.md §0.1, §11.1).
 *
 * The case that matters throughout is the one a drafter actually asks for:
 * "make `C` mean COPY". Adding an alias is easy; TAKING IT AWAY from CIRCLE at
 * the same moment is what makes it a reassignment rather than an ambiguity, and
 * it is the half a naive implementation forgets.
 */
const circle = () => registry.get("draw.circle")!;
const copy = () => registry.get("modify.copy")!;

describe("effective aliases", () => {
  it("leaves a command alone when nothing is overridden", () => {
    expect(effectiveAliases(circle(), {})).toEqual([...circle().aliases]);
  });

  it("ADDS an alias pointing at the command", () => {
    const o: AliasOverrides = { zz: "modify.copy" };
    expect(effectiveAliases(copy(), o)).toContain("zz");
  });

  it("TAKES the alias away from whoever had it", () => {
    // The half that makes reassignment work. Without it CIRCLE still claims `c`,
    // both commands answer, and which one wins depends on lookup order — the
    // exact ambiguity the registry's duplicate-alias test exists to prevent.
    expect(circle().aliases).toContain("c");
    const o: AliasOverrides = { c: "modify.copy" };
    expect(effectiveAliases(circle(), o)).not.toContain("c");
    expect(effectiveAliases(copy(), o)).toContain("c");
  });

  it("keeps the CANONICAL name first, which every prompt depends on", () => {
    const o: AliasOverrides = { zz: "draw.circle" };
    expect(canonicalAlias(circle(), o)).toBe("circle");
    // Even when the canonical name itself is given away, something is reported —
    // a menu column that went blank would be our bug, not the drafter's.
    expect(canonicalAlias(circle(), { circle: "modify.copy", c: "modify.copy" })).toBeTruthy();
  });
});

describe("the shorthand a menu shows", () => {
  it("is the SHORTEST alias, not the canonical name", () => {
    // §15's tables are keyed on these, and §11.5's own example is `Circle    C`.
    expect(shorthandAlias(circle(), {})).toBe("c");
    expect(shorthandAlias(registry.get("draw3d.extrude")!, {})).toBe("ext");
  });

  it("is EMPTY for a command with no abbreviation", () => {
    // 34 of 119 have none, and an invented one would be a menu teaching
    // something untrue.
    expect(shorthandAlias(registry.get("file.save")!, {})).toBe("");
  });

  it("MOVES when the drafter reassigns it", () => {
    // The whole request, in one assertion: map `C` to COPY, and the shorthand
    // shown beside Circle stops being `C` while Copy's becomes it.
    const o: AliasOverrides = { c: "modify.copy" };
    expect(shorthandAlias(copy(), o)).toBe("c");
    expect(shorthandAlias(circle(), o)).not.toBe("c");
  });
});

describe("what may not be an alias", () => {
  const known = (id: string) => registry.get(id) !== undefined;

  it("refuses an empty or multi-word alias", () => {
    expect(aliasRefusal("", "draw.circle", known)).toMatch(/empty/);
    expect(aliasRefusal("two words", "draw.circle", known)).toMatch(/one word/);
  });

  it("refuses anything that reads as a COORDINATE", () => {
    // §1.1's point input has to keep working at an idle prompt: an alias of `10`
    // or `@5` would make a typed coordinate run a command.
    for (const bad of ["10", "-5", "@10", "<45", ".5", "3,4"]) {
      expect(aliasRefusal(bad, "draw.circle", known), bad).toMatch(/coordinate/);
    }
  });

  it("refuses an unknown command id", () => {
    expect(aliasRefusal("zz", "draw.nothing", known)).toMatch(/no command/i);
    expect(aliasRefusal("zz", "draw.circle", known)).toBeNull();
  });
});

describe("the registry honours overrides", () => {
  afterEach(() => registry.setAliasOverrides({}));

  it("resolves a reassigned alias to its new owner, and only to it", () => {
    expect(registry.resolve("c")?.id).toBe("draw.circle");
    registry.setAliasOverrides({ c: "modify.copy" });
    expect(registry.resolve("c")?.id).toBe("modify.copy");
    // CIRCLE is still reachable by its own name — a reassignment takes an alias,
    // not a command.
    expect(registry.resolve("circle")?.id).toBe("draw.circle");
  });

  it("resolves an override naming a missing command to NOTHING", () => {
    // Rather than falling back to the built-in, which would make a typo silently
    // keep the old binding and look like the override was ignored.
    registry.setAliasOverrides({ c: "draw.nothing" });
    expect(registry.resolve("c")).toBeUndefined();
  });
});

describe("the ALIAS command", () => {
  const settle = () => new Promise((r) => setTimeout(r, 0));

  async function run(session: CommandSession, def: CommandDef, lines: readonly string[]) {
    const running = session.run(def);
    for (const l of lines) {
      await settle();
      session.submitText(l);
    }
    await settle();
    session.cancel();
    await settle();
    await running;
  }

  function harness() {
    const drawing = new Drawing("d", "D");
    const echoes: string[] = [];
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (t) => echoes.push(t),
    });
    return { session, echoes };
  }

  beforeEach(() => {
    useSettingsStore.getState().setDrafting({ aliasOverrides: {} });
    registry.setAliasOverrides({});
  });
  afterEach(() => {
    useSettingsStore.getState().setDrafting({ aliasOverrides: {} });
    registry.setAliasOverrides({});
  });

  it("reassigns C to COPY, by name rather than by id", async () => {
    // A drafter types COPY, not `modify.copy` — ids are §3.11's handles and
    // belong to the machine.
    const { session, echoes } = harness();
    await run(session, aliasCommand, ["c", "COPY"]);
    expect(registry.resolve("c")?.id).toBe("modify.copy");
    expect(useSettingsStore.getState().drafting.aliasOverrides.c).toBe("modify.copy");
    // And it says what LOST the alias, which is the thing a drafter would
    // otherwise discover by typing C and getting a circle.
    expect(echoes.join(" ")).toMatch(/Circle no longer answers/i);
  });

  it("clears one back to its default", async () => {
    const { session } = harness();
    await run(session, aliasCommand, ["c", "COPY"]);
    expect(registry.resolve("c")?.id).toBe("modify.copy");
    await run(session, aliasCommand, ["c", "Clear"]);
    expect(registry.resolve("c")?.id).toBe("draw.circle");
  });

  it("resets all of them", async () => {
    const { session } = harness();
    await run(session, aliasCommand, ["c", "COPY"]);
    await run(session, aliasCommand, ["Reset"]);
    expect(useSettingsStore.getState().drafting.aliasOverrides).toEqual({});
    expect(registry.resolve("c")?.id).toBe("draw.circle");
  });

  it("refuses a coordinate-shaped alias, with the reason", async () => {
    const { session, echoes } = harness();
    await run(session, aliasCommand, ["10", "COPY"]);
    expect(useSettingsStore.getState().drafting.aliasOverrides).toEqual({});
    expect(echoes.join(" ")).toMatch(/coordinate/);
  });

  it("refuses a command that does not exist", async () => {
    const { session, echoes } = harness();
    await run(session, aliasCommand, ["zz", "NOTACOMMAND"]);
    expect(useSettingsStore.getState().drafting.aliasOverrides).toEqual({});
    expect(echoes.join(" ")).toMatch(/No command called/i);
  });
});
