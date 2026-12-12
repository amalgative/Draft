import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { makeLine, type DimensionEntity } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { registry } from "../registry";
import { COMMAND_GROUPS } from "../groups";
import type { CommandDef } from "../types";
import { leaderCommand } from "./dimCommands";

/**
 * LEADER / MLEADER (spec.md §8.11) — the last of §15's twelve refusals.
 *
 * ⚠ **The claims worth testing are the ones §8.11 makes about being a
 * DIMENSION**: that the arrow associates with what it points at through §8.4's
 * existing mechanism, and that the note is the text override rather than a
 * measurement. Both are free consequences of the entity choice, which is exactly
 * why they need asserting — nothing here implements them.
 */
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

async function run(session: CommandSession, def: CommandDef, lines: readonly string[]) {
  const seen: string[] = [];
  const running = session.run(def);
  for (const l of lines) {
    await settle();
    const p = session.pendingPrompt;
    if (p) seen.push(p.prompt);
    session.submitText(l);
  }
  await settle();
  session.cancel();
  await settle();
  await running;
  return seen;
}

const placed = (d: Drawing): DimensionEntity =>
  [...d.all()].find((e) => e.type === "dimension") as DimensionEntity;

describe("§15's last two refusals", () => {
  it("are ONE command, and both spellings reach it", () => {
    // §8.2 made this call for TEXT and MTEXT first; §8.11 makes it again.
    for (const alias of ["leader", "le", "mleader", "mld"]) {
      expect(registry.resolve(alias)?.id, alias).toBe("annotate.leader");
    }
  });

  it("leaves NOTHING refusing by name — `unbuilt.ts` is gone", () => {
    // The file's own comment said it "disappears when the last one lands". This
    // is the assertion that it did, and that nothing kept a stub behind: an id
    // in the registry starting `unbuilt.` would be one.
    expect(registry.all().filter((c) => c.id.startsWith("unbuilt."))).toEqual([]);
  });

  it("is offered by a menu, which a refusal never was", () => {
    const offered = new Set(
      Object.values(COMMAND_GROUPS)
        .flat()
        .flatMap((g) => g.commands),
    );
    expect(offered.has("annotate.leader")).toBe(true);
  });
});

describe("placing one", () => {
  it("takes two points and a note, and says what it placed", async () => {
    const { drawing, session, echoes } = harness();
    const seen = await run(session, leaderCommand, ["10,10", "20,20", "SEE DETAIL 3"]);

    expect(seen[0]).toBe("Specify the point the leader points at");
    expect(seen[1]).toBe("Specify where the note sits");
    expect(seen[2]).toBe("Enter the note, or press Enter for a leader with no text");

    const leader = placed(drawing);
    expect(leader.dimType).toBe("leader");
    expect(leader.origin1).toEqual({ x: 10, y: 10 });
    expect(leader.origin2).toEqual({ x: 20, y: 20 });
    // The note is the OVERRIDE — a leader measures nothing, so there is no other
    // field for it to live in.
    expect(leader.textOverride).toBe("SEE DETAIL 3");
    expect(leader.measurement).toBe(0);
    expect(echoes).toContain('Leader placed: "SEE DETAIL 3".');
  });

  it("places one with NO note on a bare Enter, and says that too", async () => {
    const { drawing, session, echoes } = harness();
    // ⚠ Enter, not a typed empty string: without `defaultValue` the prompt would
    // CANCEL here, and §8.11's "an empty note is allowed" would be unreachable.
    await run(session, leaderCommand, ["0,0", "5,5", ""]);

    expect(placed(drawing).textOverride).toBe("");
    expect(echoes).toContain("Leader placed, with no note.");
  });

  it("ASSOCIATES the arrow with what it points at (§8.4)", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("wall", pt(0, 0), pt(10, 0), "0"));
    // Exactly on the line's end grip, which is what `findRef` associates with.
    await run(session, leaderCommand, ["10,0", "20,10", "WALL"]);

    const leader = placed(drawing);
    expect(leader.ref1?.entityId).toBe("wall");

    // And the association WORKS, which is the claim §8.11 actually makes: move
    // the wall and the arrow follows it, through the same recompute a dimension
    // uses. Nothing in the leader implements this.
    drawing.replace({ ...(drawing.get("wall") as ReturnType<typeof makeLine>), a: pt(0, 4), b: pt(10, 4) });
    expect(placed(drawing).origin1).toEqual({ x: 10, y: 4 });
  });

  it("does not associate a point picked in free space", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("wall", pt(0, 0), pt(10, 0), "0"));
    await run(session, leaderCommand, ["40,40", "50,50", "NOTE"]);
    expect(placed(drawing).ref1).toBeUndefined();
  });

  it("is inside its own BOUNDS the moment it is placed, note included", async () => {
    const { drawing, session } = harness();
    await run(session, leaderCommand, ["0,0", "10,10", "SEE DETAIL 3"]);
    const leader = placed(drawing);

    // ⚠ Found by DRIVING: ZOOM Extents cut the note off. A dimension's drawn
    // extents are cached by the associativity pass, which only reaches
    // DEPENDENTS of a change — and a freshly placed dimension is the change
    // itself. Every other type gets away with it because its text sits between
    // the measured points; a leader's note sits past the end of the landing.
    expect(leader.cachedBounds).toBeDefined();
    expect(leader.cachedBounds!.maxX).toBeGreaterThan(leader.origin2.x);

    // And the consequence that was visible: the drawing's extents cover it, so
    // ZOOM Extents frames the note rather than cropping it.
    const extents = drawing.extents()!;
    expect(extents.maxX).toBeGreaterThanOrEqual(leader.cachedBounds!.maxX);
  });

  it("lands on the ACTIVE layer, like every other annotation", async () => {
    const { drawing, session } = harness();
    drawing.setLayers([...defaultLayers(), { ...defaultLayers()[0], id: "A-ANNO", name: "A-ANNO" }]);
    drawing.setActiveLayer("A-ANNO");
    await run(session, leaderCommand, ["0,0", "5,5", "N"]);
    expect(placed(drawing).layerId).toBe("A-ANNO");
  });
});
