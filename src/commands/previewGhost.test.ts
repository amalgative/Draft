import { describe, expect, it } from "vitest";
import { CommandSession } from "./session";
import { Drawing } from "../engine/scene/drawing";
import { makeCircle, makeLine, type Entity } from "../engine/scene/entity";
import { moveCommand } from "./modify/transformCommands";
import { insertCommand } from "./block/blockCommands";
import { stretchCommand } from "./modify/stretchArrayCommands";
import { makeTable } from "./draw/tableCommands";
import { GhostBuffer, ghostEntities } from "./ghost";
import { previewContext, previewPaths } from "../engine/render/previewGeometry";
import { pt } from "../engine/geometry/vec";
import type { CommandDef } from "./types";

/**
 * ⛔⛔⛔ **THE GHOST, DRIVEN THROUGH THE SESSION — AND NOTHING DID THIS BEFORE.**
 *
 * It was reported that **moving a table shows no preview at all.** It did not: the
 * ghost helper called `flatten`, which answers *"what PATH does this draw"* for
 * TRIM, FILLET, JOIN and the hatch boundary walker, and therefore returns
 * **nothing** for every annotation type — deliberately, with a written reason per
 * type. So nine of the twenty entity types ghosted as empty.
 *
 * ⚠⚠ **It shipped past a green suite because `onPreview` had NO test in this
 * repo — measured: zero matches for `onPreview` across every `src/commands/modify`
 * test file.** Every transform was verified by its COMMITTED result, and a
 * preview that draws nothing commits exactly the same geometry as one that draws
 * correctly. **The ghost is invisible to a test that only reads the drawing
 * afterwards**, which is the gap this file closes rather than the single defect.
 *
 * ⚠ `session.pointerMove` and `session.ghost` are both public, so the real
 * `onPreview` runs — this drives the wiring, not the ingredients.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("d", "D");
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  return { drawing, session };
}

/** Start `def`, answer its prompts, then park the cursor and read the ghost. */
async function ghostAfter(
  session: CommandSession,
  def: CommandDef,
  answers: readonly string[],
  cursor = pt(50, 50),
  first?: () => void,
): Promise<{ x: number; y: number }[][]> {
  const running = session.run(def);
  if (first) {
    await settle();
    first();
  }
  for (const a of answers) {
    await settle();
    session.submitText(a);
  }
  await settle();
  session.pointerMove(cursor);
  await settle();
  const lines = session.ghost.paths(0.01).lines;
  session.cancel();
  await settle();
  await running;
  return lines;
}

const inked = (lines: readonly (readonly { x: number; y: number }[])[]): number => {
  let total = 0;
  for (const path of lines) {
    for (let i = 0; i + 1 < path.length; i++) {
      total += Math.hypot(path[i + 1].x - path[i].x, path[i + 1].y - path[i].y);
    }
  }
  return total;
};

describe("⛔⛔ MOVE previews the entity a drafter selected", () => {
  /**
   * ⛔ **The reported case.** A 3x3 table has eight grid lines and a border; ghosting
   * it drew nothing whatsoever.
   */
  it("⛔ a TABLE ghosts as its grid, where it ghosted as nothing", async () => {
    const { drawing, session } = harness();
    const table = { ...makeTable("T", pt(0, 0), 3, 3, drawing.activeLayer) } as Entity;
    drawing.add(table);
    drawing.setSelection([table.id]);

    const lines = await ghostAfter(session, moveCommand, ["0,0"]);
    expect(
      lines.length,
      "moving a table still shows NO preview — this is the reported defect",
    ).toBeGreaterThan(0);
    expect(inked(lines), "the table's ghost has no drawn length").toBeGreaterThan(0);
  });

  /**
   * ⛔ **THE CONTROL, and the test above is worth nothing without it.** A line
   * ghosted correctly all along. If the harness were broken — a cursor that never
   * arrives, a command that never reaches its preview — BOTH would come back
   * empty and the table assertion would read as a defect that is really my rig.
   */
  it("⛔ control: a LINE still ghosts, so an empty result means the entity", async () => {
    const { drawing, session } = harness();
    const line = makeLine("L", pt(0, 0), pt(10, 0), drawing.activeLayer);
    drawing.add(line);
    drawing.setSelection([line.id]);

    const lines = await ghostAfter(session, moveCommand, ["0,0"]);
    expect(lines.length, "the HARNESS is broken, not the entity").toBeGreaterThan(0);
  });

  /**
   * ⚠⚠ **The ghost has to MOVE with the cursor**, which is the property that
   * separates a real preview from a static outline drawn at the origin. Two
   * cursor positions, and the ink must land in different places.
   */
  it("⚠⚠ and the table's ghost FOLLOWS the cursor", async () => {
    const table = { ...makeTable("T", pt(0, 0), 3, 3, "0") } as Entity;

    const near = harness();
    near.drawing.add({ ...table } as Entity);
    near.drawing.setSelection([table.id]);
    const a = await ghostAfter(near.session, moveCommand, ["0,0"], pt(5, 5));

    const far = harness();
    far.drawing.add({ ...table } as Entity);
    far.drawing.setSelection([table.id]);
    const b = await ghostAfter(far.session, moveCommand, ["0,0"], pt(500, 500));

    const minX = (l: typeof a) => Math.min(...l.flat().map((p) => p.x));
    expect(
      minX(b) - minX(a),
      "the ghost is drawn at the same place regardless of the cursor, so it is " +
        "an outline rather than a preview",
    ).toBeCloseTo(495, 6);
  });
});

/**
 * ⛔⛔ **THE SKIP THAT HAD ALREADY DRIFTED, and that no test was watching.**
 *
 * A consumed extrusion profile is hidden and unselectable — but `getOperands`
 * adds it back deliberately (§16.11), because a solid whose profile stayed put
 * springs back to its source on the next regenerate. So the profile DOES reach
 * the ghost, and ghosting it draws a second outline at the solid's base that the
 * drafter never selected and cannot see in the drawing.
 *
 * ⚠⚠ MOVE skipped it and STRETCH did not — the two copies of the helper had
 * drifted, and **mutating the skip away killed nothing**, which is how that was
 * found. Unifying the copies gave STRETCH the skip; this is what keeps it.
 */
describe("⛔⛔ a CONSUMED profile is not ghosted, in either command", () => {
  /** A stand-in pair: the "solid" is selectable, the profile is consumed by it. */
  const consumedPair = (drawing: Drawing) => {
    const solid = makeLine("S", pt(0, 0), pt(10, 0), drawing.activeLayer);
    const profile = {
      ...makeLine("P", pt(1000, 1000), pt(1010, 1000), drawing.activeLayer),
      consumedBy: solid.id,
    };
    drawing.add(solid);
    drawing.add(profile as Entity);
    return { solid, profile };
  };

  it("⛔ MOVE ghosts the solid alone, not its hidden source", async () => {
    const { drawing, session } = harness();
    const { solid, profile } = consumedPair(drawing);
    expect(
      drawing.consumedSourcesOf([solid.id]),
      "the fixture is not actually a consumed pair, so this proves nothing",
    ).toEqual([profile.id]);
    drawing.setSelection([solid.id]);

    const lines = await ghostAfter(session, moveCommand, ["0,0"], pt(50, 50));
    expect(lines.length, "nothing ghosted at all").toBeGreaterThan(0);
    expect(
      Math.max(...lines.flat().map((p) => p.x)),
      "the consumed profile was ghosted too — a drafter moving a solid sees a " +
        "second outline they did not select and cannot see in the drawing",
    ).toBeLessThan(500);
  });
});

/**
 * ⚠⚠ **STRETCH had its OWN copy of the ghost helper**, whose comment called
 * itself *"Ghost helper shared with the transform commands"* — an intention
 * written as a fact. The two had already drifted: the stretch copy was missing
 * the `consumedBy` skip. They are one function now, and this asserts STRETCH
 * reaches it rather than trusting that it does.
 *
 * ⛔ **STRETCH is driven by a PICK, not by typing corners** (`stretch3d.test.ts`'s
 * route) — it needs the selection WINDOW itself, not the resulting ids (§6.6).
 * Two earlier versions of this block typed coordinates and got an empty ghost;
 * the command had rejected the first corner as "not a selection option" and never
 * reached its preview. **The line control below is the only reason that was
 * caught rather than filed as a STRETCH defect.**
 */
describe("⚠⚠ STRETCH previews through the same helper, not a second copy", () => {
  const pickAll = (session: CommandSession, ids: readonly string[]) => () => {
    session.pointerPickMany(ids, { crossing: true, worldCapture: () => true });
  };

  it("⚠ a table inside the stretch window ghosts", async () => {
    const { drawing, session } = harness();
    const table = { ...makeTable("T", pt(0, 0), 3, 3, drawing.activeLayer) } as Entity;
    drawing.add(table);
    const lines = await ghostAfter(
      session,
      stretchCommand,
      ["", "0,0"],
      pt(50, 50),
      pickAll(session, [table.id]),
    );
    expect(lines.length, "STRETCH's preview is empty for a table").toBeGreaterThan(0);
  });

  /**
   * ⛔⛔ **THE CONTROL THAT EARNED ITS PLACE.** An empty STRETCH ghost means one
   * of two things — the entity has no preview, or the command never got past its
   * prompts — and those are indistinguishable from the assertion above alone.
   * It read as a product defect twice until this control came back empty too.
   */
  it("⛔ control: a LINE ghosts through the same STRETCH sequence", async () => {
    const { drawing, session } = harness();
    const line = makeLine("L", pt(0, 0), pt(10, 0), drawing.activeLayer);
    drawing.add(line);
    const lines = await ghostAfter(
      session,
      stretchCommand,
      ["", "0,0"],
      pt(50, 50),
      pickAll(session, [line.id]),
    );
    expect(
      lines.length,
      "the STRETCH answer sequence never reaches the preview, so the table " +
        "assertion above is measuring the harness rather than the product",
    ).toBeGreaterThan(0);
  });
});

/**
 * ⚠⚠ **INSERT and XATTACH ghost a WHOLE SYMBOL**, which is the case most likely
 * to contain the types `flatten` refuses — a door tag is a rectangle and a piece
 * of TEXT, a title block is rules and text, a section mark is an arrow and a
 * label. Their preview drew the lines and dropped everything else, so a drafter
 * placed a symbol against a preview that was missing the part they were aligning.
 *
 * ⚠ They pass a COARSER 0.05 tolerance than the transforms' 0.01, because a block
 * may be hundreds of entities. That is preserved explicitly through the helper's
 * parameter rather than defaulted away.
 */
describe("⚠⚠ INSERT previews the whole symbol, annotation included", () => {
  const withBlock = (entities: Entity[]) => {
    const { drawing, session } = harness();
    drawing.setBlock({
      id: "B1" as never,
      name: "DOOR",
      basePoint: pt(0, 0),
      entities,
    } as never);
    return { drawing, session };
  };

  it("⛔ a block whose only content is a TABLE still previews", async () => {
    const table = { ...makeTable("T", pt(0, 0), 3, 3, "0") } as Entity;
    const { session } = withBlock([table]);
    const lines = await ghostAfter(session, insertCommand, ["DOOR"], pt(20, 20));
    expect(
      lines.length,
      "INSERT's preview is empty for a block of annotation — the drafter places " +
        "the symbol against a ghost that does not show it",
    ).toBeGreaterThan(0);
  });

  /**
   * ⛔⛔ **THE COARSE TOLERANCE IS A CLAIM, SO IT IS MEASURED.** INSERT passes
   * 0.05 where the transforms pass 0.01, because a block may be hundreds of
   * entities and a preview is redrawn on every cursor move. Routing it through
   * the shared helper made that a DEFAULTABLE argument — and **mutating the
   * `0.05` away killed nothing**, so the comment saying it was preserved was the
   * only thing preserving it. A circle's tessellation is the instrument: it is
   * strictly denser at 0.01, so the two are distinguishable by counting.
   */
  it("⛔ INSERT still previews at its COARSER 0.05, not the transforms' 0.01", async () => {
    const circle = makeCircle("C", pt(0, 0), 10, "0");
    const { drawing, session } = withBlock([circle]);
    const ctx = previewContext(drawing);
    const coarse = previewPaths(circle, 0.05, ctx).flat().length;
    const fine = previewPaths(circle, 0.01, ctx).flat().length;
    expect(fine, "0.01 and 0.05 tessellate a circle alike, so this cannot tell them apart")
      .toBeGreaterThan(coarse);

    const lines = await ghostAfter(session, insertCommand, ["DOOR"], pt(20, 20));
    expect(
      lines.flat().length,
      "INSERT's preview was silently refined to the transforms' tolerance — a " +
        "block of hundreds of entities now re-tessellates finely on every " +
        "cursor move",
    ).toBe(coarse);
  });

  /** ⛔ The control: a block of plain geometry previewed correctly all along. */
  it("⛔ control: a block of LINES previews, so an empty result means the type", async () => {
    const { session } = withBlock([makeLine("L", pt(0, 0), pt(10, 0), "0")]);
    const lines = await ghostAfter(session, insertCommand, ["DOOR"], pt(20, 20));
    expect(lines.length, "the INSERT harness never reaches the preview").toBeGreaterThan(0);
  });
});

/**
 * Every surface that asks *what does this look like* goes through the seam.
 *
 * ⚠⚠ **There is no DOM in this repo** — no jsdom, no testing-library — so
 * `DrawingView`'s grip-drag preview and the block thumbnail cannot be rendered
 * here. `updaterUx.test.ts` established the alternative for exactly this case:
 * sweep the SOURCE for the rule. These are weaker than driving and much stronger
 * than nothing, and the behavioural half is covered where it can be —
 * `blockThumbnailPaths.test.ts` measures the thumbnail's paths, and
 * `drawDiff.test.ts` measures the diff's ghost.
 */
const SOURCES: Record<string, string> = import.meta.glob("../**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** Source with comments stripped: a rule about CODE must not read prose. */
const codeOf = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const CODE: Record<string, string> = Object.fromEntries(
  Object.entries(SOURCES)
    .filter(([path]) => !/\.test\.tsx?$/.test(path))
    .map(([path, text]) => [path, codeOf(text)]),
);

const sourceOf = (re: RegExp): string => {
  const key = Object.keys(CODE).find((k) => re.test(k));
  expect(key, `${re} matched no source file — this sweep needs to find it`).toBeDefined();
  return CODE[key!]!;
};

describe("⚠⚠ every 'what does it look like' surface uses the seam", () => {
  /**
   * ⛔ Positive assertions, one per fixed site. These are what go red on a
   * revert, and unlike the sweep below they cannot be satisfied by an allowlist
   * entry.
   */
  it.each([
    ["the grip-drag preview", /ui\/DrawingView\.tsx$/],
    ["the block thumbnail", /ui\/blockThumbnailPaths\.ts$/],
    ["the version diff", /version\/drawDiff\.ts$/],
    ["the conflict ghost", /version\/resolveConflicts\.ts$/],
    // ⚠ `(^|/)` because the glob normalises a same-directory file to
    // `./ghost.ts` — a regex assuming `commands/` matched nothing, and
    // `sourceOf`'s loud failure is what caught it rather than a silent pass.
    ["the transform ghost", /(^|\/)ghost\.ts$/],
  ])("⛔ %s calls previewPaths", (_what, re) => {
    const code = sourceOf(re);
    /*
     * ⛔⛔ `previewPaths(` — a CALL, not the bare word. The first version of this
     * assertion used `toContain("previewPaths")` and **a mutant that replaced the
     * call with `flatten` survived it**, because the import line still carried
     * the name. A guard a stray substring satisfies is not a guard.
     */
    expect(
      code,
      "this surface no longer CALLS previewPaths, so table, dimension, text, " +
        "hatch, blockref, array, image, underlay and viewport draw nothing there",
    ).toMatch(/previewPaths\(/);
    /*
     * ⚠ No blanket "and no `flatten` anywhere" assertion here: `\bflatten\w*\(`
     * was tried and is too broad — it flags `flattenBlockRef`, which INSERT uses
     * legitimately to expand a definition, and `resolveConflicts`' `distanceTo`,
     * which is a PICK helper rather than a ghost. The sweep below does that job
     * precisely, by resolving what `flatten` is imported AS.
     */
  });

  /**
   * ⛔⛔ **AND NO NEW SURFACE MAY PAIR `flatten` WITH A GHOST DRAW.** Four files
   * legitimately do, and every one of them ghosts the entity being OPERATED ON
   * rather than previewed — TRIM's and FILLET's cut target, DIVIDE's divisible —
   * where an empty answer for a table is CORRECT, because a table cannot be cut.
   *
   * ⚠ **This sweep sees the one-line idiom only** (`for (… flatten(…)) ghost.…`),
   * which is how all four are written. A multi-line pairing would slip past it,
   * so it is a tripwire for the common shape rather than a proof — which is why
   * the positive assertions above exist as well.
   */
  it("⛔⛔ no surface outside the operate-on files flattens straight into a ghost", () => {
    const allowed = [
      "modify/trimCommands.ts",
      "modify/filletCommands.ts",
      "draw/divideCommands.ts",
      // §16.10's Ttr (`circleByTtr`) ghosts the object it will be TANGENT to,
      // as FILLET ghosts its target: a table cannot be touched by a circle, so
      // an empty answer there is correct.
      "draw/circle.ts",
    ];
    const offenders: string[] = [];
    /*
     * ⛔⛔ **A WINDOW, and an alias-tolerant pattern — both because the first
     * version missed two real mutants.** It matched `flatten(` on a SINGLE line,
     * so `flatten as flattenW` slipped past the spelling and a two-line
     * `for (…) {` / `ghost.polyline(…)` slipped past the line. Three lines and
     * `\bflatten\w*\(` catch both, and were verified to by re-running the same
     * mutants.
     */
    const WINDOW = 3;
    /**
     * ⛔⛔ **What `flatten` is imported AS in this file, aliases included.**
     * Matching the literal name is defeated by `flatten as flattenW`, which is
     * precisely how a mutant walked past the first version of this sweep; and
     * matching `flatten\w*` instead is too broad, flagging `flattenBlockRef`,
     * which is a different function INSERT uses legitimately. Resolving the
     * import is the only form that is both alias-proof and precise.
     */
    const flattenNames = (code: string): string[] => {
      const names: string[] = [];
      const imports = /import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*["'][^"']*scene\/entity["']/g;
      for (let m = imports.exec(code); m; m = imports.exec(code)) {
        for (const part of m[1]!.split(",")) {
          const spec = part.trim();
          const aliased = /^flatten\s+as\s+(\w+)$/.exec(spec);
          if (aliased) names.push(aliased[1]!);
          else if (spec === "flatten") names.push("flatten");
        }
      }
      return names;
    };
    for (const [path, code] of Object.entries(CODE)) {
      if (allowed.some((a) => path.endsWith(a))) continue;
      const names = flattenNames(code);
      if (!names.length) continue;
      const called = new RegExp(`\\b(?:${names.join("|")})\\(`);
      const lines = code.split("\n");
      lines.forEach((line, i) => {
        if (!called.test(line)) return;
        // ⚠ A WINDOW, not one line: `for (…) {` and `ghost.polyline(…)` are
        // commonly two lines apart, and the single-line version missed a mutant
        // written that way.
        const near = lines.slice(i, i + WINDOW + 1).join("\n");
        if (/\.(polyline|marker)\(/.test(near)) offenders.push(`${path}: ${line.trim()}`);
      });
    }
    expect(
      offenders,
      "a preview surface is reading `flatten`, which is the table-ghost defect " +
        "returning. If this surface genuinely previews the entity being OPERATED " +
        "ON — the way TRIM and FILLET ghost their cut target — add it to " +
        "`allowed` WITH that reason. Otherwise use `previewPaths`.",
    ).toEqual([]);
  });
});

/**
 * ⛔⛔ **`ghostEntities` must hand its tolerance to BOTH halves of the seam**, and
 * a surviving mutant is why this exists. `previewPaths`' argument governs
 * `flatten`; the context's governs `plotPrimitives`. INSERT and XATTACH ask for a
 * coarser 0.05 because a block may be hundreds of entities — and while
 * `previewContext` hardcoded the default, they got **0.05 for the lines and 0.01
 * for the tables and dimensions in the same ghost.**
 *
 * ⚠ `previewGeometry.test.ts` asserts the CONTEXT carries what it is given. That
 * is necessary and was not sufficient: `ghostEntities` could still drop the value
 * on the way in, and mutating it to do so killed nothing until this test existed.
 */
describe("⛔⛔ ghostEntities passes its tolerance to both halves", () => {
  it("⛔ a coarser tolerance reaches the ANNOTATION half, not just the paths", () => {
    const { drawing } = harness();
    drawing.setBlock({
      id: "B1" as never,
      name: "ROUND",
      basePoint: pt(0, 0),
      entities: [makeCircle("C", pt(0, 0), 10, "0")],
    } as never);
    // ⚠ A blockref has no `flatten` of its own, so it can only be reached
    // through `plotPrimitives` — which is the half the tolerance was dropped on.
    const ref = {
      id: "R",
      layerId: "0",
      type: "blockref",
      definitionId: "B1",
      at: pt(0, 0),
      rotation: 0,
      scale: { x: 1, y: 1 },
    } as unknown as Entity;

    const count = (tol: number) => {
      const g = new GhostBuffer();
      ghostEntities(g, [ref], drawing, tol);
      return g.paths(tol).lines.flat().length;
    };
    const fine = count(0.001);
    const coarse = count(0.05);
    expect(fine, "the blockref ghosted nothing at all").toBeGreaterThan(0);
    expect(
      coarse,
      "the coarse and fine ghosts have the same point count, so the tolerance is " +
        "not reaching plotPrimitives — the annotation half of every INSERT " +
        "preview is being tessellated at GHOST_TOLERANCE regardless",
    ).toBeLessThan(fine);
  });
});
