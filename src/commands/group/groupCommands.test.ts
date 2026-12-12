import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { historyFor } from "../../engine/commands/historyFor";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { makeCircle, makeLine, type Entity } from "../../engine/scene/entity";
import { isGrouped } from "../../engine/scene/group";
import { registry } from "../registry";
import type { CommandDef } from "../types";
import { groupCommand, groupEditCommand, pickStyleCommand, ungroupCommand } from "./groupCommands";

/**
 * §7.7's GROUP, UNGROUP, GROUPEDIT and PICKSTYLE.
 *
 * ⚠ **PROMPTS are asserted as the commands are written**, not later. Seven
 * prompts changed in one commit once without a single one of 2686 tests
 * noticing, and every one of the recent defects worth having found was a prompt
 * or a message rather than a wrong number.
 *
 * ⚠ **Three objects in the group, one outside it, in every fixture.** A group of
 * two cannot tell "the group came" from "one more object came", and a drawing
 * that is entirely one group cannot tell expansion from `ALL`.
 */
const P = (x: number, y: number) => ({ x, y });
const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("d", "D");
  drawing.setLayers(defaultLayers());
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  return { drawing, session, echoes };
}

/** The prompts a run put up, in order — `onEcho` carries them with everything else. */
function prompts(session: CommandSession, out: string[]): void {
  const p = session.pendingPrompt;
  if (p) out.push(p.prompt);
}

async function run(
  session: CommandSession,
  def: CommandDef,
  lines: readonly string[],
  /** Anything the pointer has to do after the typed lines — a pick, a marquee. */
  then?: () => Promise<void>,
) {
  const seen: string[] = [];
  const running = session.run(def);
  for (const l of lines) {
    await settle();
    prompts(session, seen);
    session.submitText(l);
  }
  if (then) {
    await settle();
    await then();
    await settle();
    // The empty Enter that CLOSES a selection step, which only a pick-driven
    // prompt is still waiting for.
    session.submitText("");
  }
  await settle();
  session.cancel();
  await settle();
  await running;
  return seen;
}

/** Three lines in "Stair", one loose circle. */
function stair(d: Drawing): Entity[] {
  const made: Entity[] = [
    { ...makeLine("a", P(0, 0), P(1, 0), "0"), group: "Stair" },
    { ...makeLine("b", P(0, 1), P(1, 1), "0"), group: "Stair" },
    { ...makeLine("c", P(0, 2), P(1, 2), "0"), group: "Stair" },
    makeCircle("loose", P(9, 9), 1, "0"),
  ];
  d.addMany(made);
  return made;
}

/** Four ungrouped lines. */
function loose(d: Drawing): Entity[] {
  const made = [
    makeLine("a", P(0, 0), P(1, 0), "0"),
    makeLine("b", P(0, 1), P(1, 1), "0"),
    makeLine("c", P(0, 2), P(1, 2), "0"),
    makeCircle("d", P(9, 9), 1, "0"),
  ];
  d.addMany(made);
  return made;
}

describe("GROUP is no longer a refusal", () => {
  it("answers to `G`, and its three companions answer to their own names", () => {
    // EXACT, not by fuzzy rank: `G` used to toggle the grid, which is the whole
    // defect `unbuilt.ts` exists for.
    expect(registry.resolve("g")?.id).toBe("group.create");
    expect(registry.resolve("group")?.id).toBe("group.create");
    expect(registry.resolve("ungroup")?.id).toBe("group.ungroup");
    expect(registry.resolve("groupedit")?.id).toBe("group.edit");
    expect(registry.resolve("pickstyle")?.id).toBe("group.pickstyle");
  });
});

describe("GROUP", () => {
  it("groups a selection under a typed name and says how many", async () => {
    const { drawing, session, echoes } = harness();
    loose(drawing);
    drawing.setSelection(["a", "b", "c"]);
    const seen = await run(session, groupCommand, ["Stair"]);

    expect(seen[0]).toBe("Enter a name for the group <Group1>");
    expect(drawing.groupMembers("Stair").map((e) => e.id)).toEqual(["a", "b", "c"]);
    expect(drawing.get("d")!.group).toBeUndefined();
    expect(echoes).toContain('Group "Stair" — 3 objects.');
  });

  it("writes the SINGULAR for one object", async () => {
    const { drawing, session, echoes } = harness();
    loose(drawing);
    drawing.setSelection(["a"]);
    await run(session, groupCommand, ["Stair"]);
    expect(echoes).toContain('Group "Stair" — 1 object.');
  });

  it("takes the generated name on a bare Enter", async () => {
    const { drawing, session } = harness();
    loose(drawing);
    drawing.setSelection(["a", "b"]);
    await run(session, groupCommand, [""]);
    // §7.7: grouping costs two keystrokes AND the group still has a name — a
    // `getString` with no `defaultValue` would have CANCELLED on that Enter,
    // which is the trap this prompt was written against.
    expect(drawing.groupMembers("Group1")).toHaveLength(2);
  });

  it("refuses a name that is already a group, and names the way in", async () => {
    const { drawing, session, echoes } = harness();
    stair(drawing);
    drawing.setSelection(["loose"]);
    await run(session, groupCommand, ["stair"]);
    expect(echoes.join("\n")).toContain('A group named "stair" already exists');
    // Case-insensitively — "stair" and "Stair" are one group (§7.7).
    expect(drawing.get("loose")!.group).toBeUndefined();
  });

  it("MOVES an object out of the group it was in, and says so with both names", async () => {
    const { drawing, session, echoes } = harness();
    stair(drawing);
    drawing.setGroupSelection(false); // pick ONE member, not the stair
    drawing.setSelection(["a", "loose"]);
    await run(session, groupCommand, ["Landing"]);

    expect(drawing.groupMembers("Stair").map((e) => e.id)).toEqual(["b", "c"]);
    expect(drawing.groupMembers("Landing").map((e) => e.id)).toEqual(["a", "loose"]);
    // At-most-one membership is a rule a drafter cannot see, so the move cannot
    // be silent (§7.7).
    expect(echoes).toContain('1 object left "Stair" for "Landing".');
  });

  it("is undone by UNDO, because membership is a property of the objects", async () => {
    const { drawing, session } = harness();
    loose(drawing);
    drawing.setSelection(["a", "b", "c"]);
    await run(session, groupCommand, ["Stair"]);
    expect(drawing.groupMembers("Stair")).toHaveLength(3);

    historyFor(drawing).undo();
    expect(drawing.groupMembers("Stair")).toHaveLength(0);
    expect(drawing.all()).toBeTruthy();
    expect([...drawing.all()]).toHaveLength(4); // nothing was erased
  });
});

describe("UNGROUP", () => {
  it("dissolves the group a picked member is in and erases nothing", async () => {
    const { drawing, session, echoes } = harness();
    stair(drawing);
    drawing.setSelection(["b"]); // expands to the whole stair (§7.7)
    await run(session, ungroupCommand, []);

    expect(drawing.groupsInUse()).toEqual([]);
    expect([...drawing.all()]).toHaveLength(4);
    expect(echoes).toContain('Group "Stair" dissolved. Its 3 objects are unchanged.');
  });

  it("says so when nothing picked is in a group", async () => {
    const { drawing, session, echoes } = harness();
    stair(drawing);
    drawing.setSelection(["loose"]);
    await run(session, ungroupCommand, []);
    expect(echoes).toContain("None of those objects is in a group.");
  });

  it("refuses two groups at once rather than guessing which", async () => {
    const { drawing, session, echoes } = harness();
    stair(drawing);
    drawing.add({ ...makeLine("p", P(5, 0), P(6, 0), "0"), group: "Rail" });
    drawing.setGroupSelection(false);
    drawing.setSelection(["a", "p"]);
    await run(session, ungroupCommand, []);

    expect(echoes.join("\n")).toContain("2 different groups (Stair, Rail)");
    expect(drawing.groupsInUse()).toEqual(["Stair", "Rail"]);
  });

  it("is undone by UNDO", async () => {
    const { drawing, session } = harness();
    stair(drawing);
    drawing.setSelection(["b"]);
    await run(session, ungroupCommand, []);
    historyFor(drawing).undo();
    expect(drawing.groupMembers("Stair")).toHaveLength(3);
  });
});

describe("GROUPEDIT", () => {
  it("adds objects WITHOUT dragging their own group in with them", async () => {
    const { drawing, session, echoes } = harness();
    stair(drawing);
    drawing.add({ ...makeLine("p", P(5, 0), P(6, 0), "0"), group: "Rail" });
    drawing.add({ ...makeLine("q", P(5, 1), P(6, 1), "0"), group: "Rail" });

    drawing.setSelection(["a"]); // the stair
    const seen = await run(session, groupEditCommand, ["Add"], async () => {
      // PICKED, not typed: `p` at a selection prompt is §3.4's Previous, and an
      // entity cannot be named by id at one. This is the pointer path anyway,
      // which is the one that would drag `q` in if the mode were left on.
      session.pointerPickMany(["p"]);
    });

    expect(seen[0]).toBe('Group "Stair" — 3 objects, or');
    // ⚠ The point of this test: with group selection left ON, picking `p` at the
    // Add prompt would bring `q` too and swallow Rail whole.
    expect(drawing.groupMembers("Stair").map((e) => e.id)).toEqual(["a", "b", "c", "p"]);
    expect(drawing.groupMembers("Rail").map((e) => e.id)).toEqual(["q"]);
    expect(echoes).toContain('1 object added to "Stair" — 4 objects in it now.');
    // And it is put back afterwards, or the mode would silently outlive the
    // command that borrowed it.
    expect(drawing.groupSelection).toBe(true);
  });

  it("removes objects, and says when the group has gone", async () => {
    const { drawing, session, echoes } = harness();
    stair(drawing);
    drawing.setSelection(["a"]);
    await run(session, groupEditCommand, ["Remove"], async () => {
      session.pointerPickMany(["a", "b", "c"]);
    });

    expect(drawing.groupsInUse()).toEqual([]);
    // §7.7: a group whose last member goes ceases to exist, so nothing is left
    // to say the name of and the message has to.
    expect(echoes).toContain('3 objects removed. "Stair" has no members left and is gone.');
  });

  it("renames every member at once", async () => {
    const { drawing, session, echoes } = harness();
    stair(drawing);
    drawing.setSelection(["a"]);
    await run(session, groupEditCommand, ["REName", "Landing"]);

    expect(drawing.groupMembers("Landing")).toHaveLength(3);
    expect(drawing.groupMembers("Stair")).toHaveLength(0);
    expect(echoes).toContain('Group "Stair" is now "Landing".');
  });

  it("refuses a rename onto a name another group has", async () => {
    const { drawing, session, echoes } = harness();
    stair(drawing);
    drawing.add({ ...makeLine("p", P(5, 0), P(6, 0), "0"), group: "Rail" });
    drawing.setSelection(["a"]);
    await run(session, groupEditCommand, ["REName", "Rail", ""]);
    expect(echoes.join("\n")).toContain('A group named "Rail" already exists.');
    expect(drawing.groupMembers("Stair")).toHaveLength(3);
  });
});

describe("PICKSTYLE", () => {
  it("flips on a bare Enter and says what that MEANS", async () => {
    const { drawing, session, echoes } = harness();
    const seen = await run(session, pickStyleCommand, [""]);

    expect(seen[0]).toBe("Group selection: ON — Enter switches to OFF, or");
    expect(drawing.groupSelection).toBe(false);
    expect(echoes).toContain(
      "Group selection off — a pick selects one object, and groups stay as they are.",
    );
  });

  it("takes ON and OFF explicitly", async () => {
    const { drawing, session } = harness();
    await run(session, pickStyleCommand, ["OFf"]);
    expect(drawing.groupSelection).toBe(false);
    await run(session, pickStyleCommand, ["ON"]);
    expect(drawing.groupSelection).toBe(true);
  });

  it("carries the keyword list ONCE — the session appends it", () => {
    // The doubled keyword list shipped in nine commands before it was gated.
    expect(pickStyleCommand.title).toBe("Group Selection");
    const { session } = harness();
    void session.run(pickStyleCommand);
    return settle().then(() => {
      const p = session.pendingPrompt;
      expect(p?.prompt.match(/ON/g) ?? []).toHaveLength(1);
      expect(p?.keywords).toEqual(["ON", "OFf"]);
      session.cancel();
    });
  });
});

describe("a pick at a command's selection prompt (§7.7)", () => {
  /** A command that reports the ids it was handed, and nothing else. */
  function probe(picked: string[]): CommandDef {
    return {
      id: "probe.picked",
      title: "Probe",
      aliases: ["probepicked"],
      async run(ctx) {
        const sel = await ctx.getSelection({ prompt: "Select objects", useExisting: false });
        if (sel.kind === "selection") picked.push(...sel.ids);
      },
    };
  }

  it("hands the COMMAND the whole group, not just what was clicked", async () => {
    const { drawing, session } = harness();
    stair(drawing);
    const picked: string[] = [];
    const running = session.run(probe(picked));
    await settle();
    session.pointerPickMany(["b"]);
    await settle();
    session.submitText("");
    await settle();
    await running;

    // ⚠ The reason expansion happens in the session as well as in the drawing:
    // a command is handed THIS list, so a drawing that highlighted six objects
    // while MOVE moved one would be the failure.
    expect(picked).toEqual(["b", "a", "c"]);
  });

  it("says how many a single click brought, with the name", async () => {
    const { drawing, session, echoes } = harness();
    stair(drawing);
    const picked: string[] = [];
    const running = session.run(probe(picked));
    await settle();
    session.pointerPick(P(0, 0), "a");
    await settle();
    session.submitText("");
    await settle();
    await running;

    // §7.7: "3 found" after clicking one object is otherwise unexplainable.
    expect(echoes).toContain('3 found — group "Stair".');
  });

  it("says nothing extra when the click brought only itself", async () => {
    const { drawing, session, echoes } = harness();
    stair(drawing);
    const picked: string[] = [];
    const running = session.run(probe(picked));
    await settle();
    session.pointerPick(P(9, 9), "loose");
    await settle();
    session.submitText("");
    await settle();
    await running;

    expect(picked).toEqual(["loose"]);
    expect(echoes.join("\n")).not.toContain("found —");
  });
});

describe("what a COPY belongs to, through the commands (§7.7)", () => {
  it("makes the copy of a WHOLE group a group of its own", async () => {
    const { drawing, session } = harness();
    stair(drawing);
    drawing.setSelection(["a"]); // expands to the whole stair
    await run(session, registry.get("modify.copy")!, ["0,0", "10,0", ""]);

    expect([...drawing.all()]).toHaveLength(7);
    const copies = [...drawing.all()].filter((e) => !["a", "b", "c", "loose"].includes(e.id));
    const names = new Set(copies.map((e) => e.group));
    expect(names.size).toBe(1);
    // Its OWN group — picking a copy must not select the original stair.
    expect([...names][0]).not.toBe("Stair");
    expect(drawing.groupMembers("Stair").map((e) => e.id)).toEqual(["a", "b", "c"]);
  });

  it("leaves a PARTIAL copy loose", async () => {
    const { drawing, session } = harness();
    stair(drawing);
    drawing.setGroupSelection(false);
    drawing.setSelection(["a", "b"]);
    await run(session, registry.get("modify.copy")!, ["0,0", "10,0", ""]);

    const copies = [...drawing.all()].filter((e) => !["a", "b", "c", "loose"].includes(e.id));
    expect(copies).toHaveLength(2);
    expect(copies.every((e) => !isGrouped(e))).toBe(true);
  });

  it("keeps a MIRROR that erases its source in the group it was in", async () => {
    const { drawing, session } = harness();
    stair(drawing);
    drawing.setSelection(["a"]);
    await run(session, registry.get("modify.mirror")!, ["5,0", "5,10", "Yes"]);

    // Mirrored in place: the objects REPLACE the originals, so the group is the
    // same group. Minting a name here would rename a group by mirroring it.
    expect(drawing.groupMembers("Stair")).toHaveLength(3);
    expect(drawing.groupsInUse()).toEqual(["Stair"]);
  });
});

describe("a BLOCK definition carries no group (§7.4, §7.7)", () => {
  it("strips membership from the geometry it swallows", async () => {
    const { drawing, session } = harness();
    stair(drawing);
    drawing.setSelection(["a"]);
    await run(session, registry.get("block.define")!, ["Stairs", "0,0"]);

    const def = drawing.blockByName("Stairs")!;
    expect(def.entities).toHaveLength(3);
    // A reference is ONE object, so a group inside a definition is a group
    // nothing can pick — and every EXPLODE would deal out more of its members.
    expect(def.entities.every((e) => !isGrouped(e))).toBe(true);
    expect(drawing.groupsInUse()).toEqual([]);
  });
});

describe("§3.4's Group selection option", () => {
  /** Drive a selection prompt directly, as a drafter typing at one would. */
  async function selectVia(lines: readonly string[]) {
    const { drawing, session, echoes } = harness();
    stair(drawing);
    const picked: string[] = [];
    const def: CommandDef = {
      id: "probe.select",
      title: "Probe",
      aliases: ["probeselect"],
      async run(ctx) {
        const sel = await ctx.getSelection({ prompt: "Select objects" });
        if (sel.kind === "selection") picked.push(...sel.ids);
      },
    };
    const running = session.run(def);
    for (const l of lines) {
      await settle();
      session.submitText(l);
    }
    await settle();
    session.cancel();
    await settle();
    await running;
    return { picked, echoes, drawing };
  }

  it("takes a name on the same line", async () => {
    const { picked, echoes } = await selectVia(["G Stair", ""]);
    expect(picked).toEqual(["a", "b", "c"]);
    expect(echoes).toContain("3 found.");
  });

  it("asks for the name when `G` is typed alone", async () => {
    const { picked, echoes } = await selectVia(["G", "Stair", ""]);
    expect(echoes).toContain("Enter the group name");
    expect(picked).toEqual(["a", "b", "c"]);
  });

  it("answers an unknown name with the names that EXIST", async () => {
    const { picked, echoes } = await selectVia(["G Stiar", ""]);
    expect(echoes.join("\n")).toContain('No group named "Stiar". This drawing has Stair.');
    expect(picked).toEqual([]);
  });

  it("leaves a member on a LOCKED layer out and takes the rest", async () => {
    const { drawing, session, echoes } = harness();
    stair(drawing);
    drawing.setLayers([...defaultLayers(), { ...defaultLayers()[0], id: "L", name: "L", locked: true }]);
    drawing.replace({ ...drawing.get("c")!, layerId: "L" });

    const picked: string[] = [];
    const def: CommandDef = {
      id: "probe.select3",
      title: "Probe",
      aliases: ["probeselect3"],
      async run(ctx) {
        const sel = await ctx.getSelection({ prompt: "Select objects", useExisting: false });
        if (sel.kind === "selection") picked.push(...sel.ids);
      },
    };
    const running = session.run(def);
    await settle();
    session.submitText("G Stair");
    await settle();
    session.submitText("");
    await settle();
    await running;

    // §7.7: §3.3's absolute rules apply per member, whichever route the
    // selection took — naming a group is not a way past a locked layer.
    expect(picked).toEqual(["a", "b"]);
    expect(echoes).toContain("2 found.");
  });

  it("distinguishes a group that is unreachable from one that is not there", async () => {
    const { drawing, session, echoes } = harness();
    stair(drawing);
    drawing.setLayers([...defaultLayers(), { ...defaultLayers()[0], id: "L", name: "L", locked: true }]);
    for (const id of ["a", "b", "c"]) drawing.replace({ ...drawing.get(id)!, layerId: "L" });

    const def: CommandDef = {
      id: "probe.select4",
      title: "Probe",
      aliases: ["probeselect4"],
      async run(ctx) {
        await ctx.getSelection({ prompt: "Select objects", useExisting: false });
      },
    };
    const running = session.run(def);
    await settle();
    session.submitText("G Stair");
    await settle();
    session.cancel();
    await settle();
    await running;

    // A group that EXISTS and is entirely unreachable is a different answer
    // from one that does not exist — offering the list of names here would send
    // a drafter hunting a spelling mistake they did not make.
    expect(echoes.join("\n")).toContain(
      'Every object in "Stair" is on a locked, frozen or off layer.',
    );
    expect(echoes.join("\n")).not.toContain("This drawing has");
  });

  it("says the drawing has none rather than listing nothing", async () => {
    const { drawing, session, echoes } = harness();
    loose(drawing);
    const def: CommandDef = {
      id: "probe.select2",
      title: "Probe",
      aliases: ["probeselect2"],
      async run(ctx) {
        await ctx.getSelection({ prompt: "Select objects" });
      },
    };
    const running = session.run(def);
    await settle();
    session.submitText("G Stair");
    await settle();
    session.cancel();
    await settle();
    await running;
    expect(echoes.join("\n")).toContain("This drawing has no groups — GROUP makes one.");
  });
});
