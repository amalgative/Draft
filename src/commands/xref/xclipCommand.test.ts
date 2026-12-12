import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import {
  makeLine,
  type BlockRefEntity,
  type Entity,
  type UnderlayEntity,
} from "../../engine/scene/entity";
import { unplacePagePoint } from "../../engine/scene/underlay";
import { makeBlockRefFields } from "../../engine/scene/block";
import { CommandSession } from "../session";
import { registry } from "../registry";
import type { Point } from "../../engine/geometry/vec";

/**
 * XCLIP's prompts (spec.md §7.5, §10.2).
 *
 * ⚠ **These exist because a prompt defect got through everything else.** The
 * first version always asked "New, or…" — so a reference with no boundary yet
 * was offered a menu of ONE item that was also its default. 15 of 15 mutations
 * were killed and the whole suite was green; only reading the line in the app
 * showed it. Nothing in this project asserted a prompt string until the same
 * shape appeared in every drafting toggle, and this is that lesson applied
 * before the fact rather than after.
 */

const SQUARE: Point[] = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 10 },
  { x: 0, y: 10 },
];

/** A drawing holding one block reference, selected, ready for a verb. */
function withReference(clip?: { loop: Point[]; enabled: boolean }): Drawing {
  const d = new Drawing("d", "D");
  d.setBlock({
    id: "site",
    name: "site",
    basePoint: { x: 0, y: 0 },
    entities: [makeLine("s1", { x: 0, y: 0 }, { x: 20, y: 0 }, "0")],
  });
  const ref: BlockRefEntity = {
    id: d.nextId(),
    layerId: d.activeLayer,
    color: "BYLAYER",
    linetype: "BYLAYER",
    lineweight: -1,
    ...makeBlockRefFields("site", { x: 0, y: 0 }),
    ...(clip ? { clip } : {}),
  } as BlockRefEntity;
  d.add(ref);
  d.setSelection([ref.id]);
  return d;
}

/** Run XCLIP against `d` and return the prompt it parks on, plus its log. */
async function promptAfterStart(d: Drawing): Promise<{ prompt: string; log: string[] }> {
  const log: string[] = [];
  const session = new CommandSession(d, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => log.push(text),
  });
  void session.run(registry.get("xref.xclip")!);
  // Two turns: one for the selection to resolve from the existing set, one for
  // whatever the command asks next.
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  const prompt = session.prompt;
  session.cancel();
  return { prompt, log };
}

describe("what XCLIP asks first", () => {
  it("does NOT ask a question with one answer when there is no boundary yet", async () => {
    // The defect, named. `New` was the only keyword AND the default, so the
    // prompt could not be answered wrongly — which means it was not a question.
    const { prompt } = await promptAfterStart(withReference());
    expect(prompt).not.toMatch(/\[New\]/);
    expect(prompt).toMatch(/Rectangular/);
  });

  it("DOES ask when there is a boundary, because then all four are real", async () => {
    const { prompt } = await promptAfterStart(
      withReference({ loop: SQUARE, enabled: true }),
    );
    expect(prompt).toMatch(/New\/ON\/OFf\/Delete/);
  });

  it("asks it for a boundary that is switched OFF, which is how a drafter finds one", async () => {
    // With clipping off nothing on the canvas shows the boundary — the frame
    // draws only the clip that is in EFFECT — so this prompt is the one place
    // that says a reference has one to turn back on.
    const { prompt } = await promptAfterStart(
      withReference({ loop: SQUARE, enabled: false }),
    );
    expect(prompt).toMatch(/New\/ON\/OFf\/Delete/);
  });

  it("renders its keyword list ONCE, the trap this project keeps meeting", async () => {
    const { prompt } = await promptAfterStart(
      withReference({ loop: SQUARE, enabled: true }),
    );
    expect(prompt.match(/New\/ON\/OFf\/Delete/g)).toHaveLength(1);
    // And the default goes before the trailing ", or" the appended list
    // continues — §10.2's house style.
    expect(prompt).toMatch(/<New>, or \[New\/ON\/OFf\/Delete\]/);
  });
});

describe("the polygonal boundary's prompt", () => {
  /** Walk XCLIP as far as the boundary-point prompt, `points` points in. */
  async function polygonPrompt(points: number): Promise<string> {
    const d = withReference();
    const session = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    void session.run(registry.get("xref.xclip")!);
    for (let i = 0; i < 4; i++) await Promise.resolve();
    session.submitText("Polygonal");
    for (let i = 0; i < 4; i++) await Promise.resolve();
    for (let i = 0; i < points; i++) {
      session.submitText(`${i},${i}`);
      for (let k = 0; k < 4; k++) await Promise.resolve();
    }
    const prompt = session.prompt;
    session.cancel();
    return prompt;
  }

  it("NEVER claims Enter closes the boundary, because Enter cancels", async () => {
    // The first version said "or press Enter to close". `getPoint` has no
    // default here, so an empty Enter reaches `session.cancel()` — it would have
    // thrown away the boundary at the exact moment the drafter thought they were
    // finishing it. A prompt that names a key must name what the key does.
    expect(await polygonPrompt(3)).not.toMatch(/Enter/);
  });

  it("offers Done only once there are enough points to close", async () => {
    expect(await polygonPrompt(2)).not.toMatch(/Done/);
    expect(await polygonPrompt(3)).toMatch(/\[Done\]/);
  });

  it("says how many points there are, and how many are still needed", async () => {
    // Two in, a drafter has no other way to know how far they are from a
    // boundary the command will accept.
    expect(await polygonPrompt(2)).toMatch(/2 so far, 3 needed/);
  });
});

describe("⚠⚠ a refusal in the MIDDLE of a selection", () => {
  /**
   * The before/after lists handed to `modify` must describe the SAME objects.
   *
   * ⚠⚠ **They were paired by POSITION** — `refs.slice(0, after.length)` — and
   * `after` skips whatever refused. So with three selected and the MIDDLE one
   * refused, `before` was `[A, B]` and `after` was `[A', C']`.
   *
   * ⚠⚠ **The consequence is that B is ERASED, and this was MEASURED rather than
   * reasoned about.** `ModifyEntitiesCommand.swap` removes anything in `before`
   * that `after` does not mention by id — so the refused object is deleted from
   * the drawing. A and C both get their boundaries; B silently ceases to exist.
   *
   * ⚠ The first reading of this defect, from the `slice` alone, was that B would
   * be replaced by C's clipped copy. That was wrong. **Reading a call site names
   * a suspect; only running it names the mechanism**, and the difference here is
   * between "two objects swap boundaries" and "an object is destroyed".
   *
   * ⚠ **It was never reachable.** The only refusal is a zero-scale reference and
   * no command can create one; it takes a hand-edited file, which is exactly
   * what this test builds. It was found by reading what the `slice` was for
   * while adding a second clippable kind — not by making it fire.
   *
   * ⚠ Two parallel lists kept in step by a LENGTH is the shape
   * `gripSweep.test.ts` exists for: index alignment maintained by arithmetic
   * rather than by construction. The arithmetic is right only while nothing is
   * skipped, and "nothing is skipped" is a property of today's refusal set.
   */
  it("pairs each before with its OWN after, not with the next survivor", async () => {
    const d = new Drawing("d", "D");
    d.setBlock({
      id: "site",
      name: "site",
      basePoint: { x: 0, y: 0 },
      entities: [makeLine("s1", { x: 0, y: 0 }, { x: 20, y: 0 }, "0")],
    });
    const make = (id: string, zero: boolean): BlockRefEntity =>
      ({
        id,
        layerId: d.activeLayer,
        color: "BYLAYER",
        linetype: "BYLAYER",
        lineweight: -1,
        ...makeBlockRefFields("site", { x: 0, y: 0 }),
        // A zero scale is the one thing this command refuses, and nothing can
        // create it — so it is built here by hand, which is the only way the
        // middle-of-selection case exists at all.
        ...(zero ? { scale: { x: 0, y: 0 } } : {}),
      }) as BlockRefEntity;
    const a = make("A", false);
    const b = make("B", true);
    const c = make("C", false);
    for (const e of [a, b, c]) d.add(e as Entity);
    d.setSelection(["A", "B", "C"]);

    await clipRectangle(d, "0,0", "10,10");

    const by = (id: string) =>
      [...d.modelSpace().ordered()].find((e): e is BlockRefEntity => e.id === id);
    // ⚠⚠ THE ASSERTION THAT FAILS ON THE OLD CODE, and it is about SURVIVAL
    // rather than about clipping: B was erased. Asserted first and by name,
    // because reaching for `.clip` on a deleted object throws a TypeError, and
    // a guard that catches a defect by crashing describes it badly.
    expect(by("B"), "B refused and was DELETED from the drawing").toBeDefined();
    expect(by("B")!.clip, "B refused, so it must have no boundary").toBeUndefined();
    expect(by("A")!.clip, "A should have been clipped").toBeDefined();
    expect(by("C")!.clip, "C should have been clipped").toBeDefined();
  });
});

describe("what XCLIP refuses", () => {
  it("names what it can act on when the selection holds no reference", async () => {
    // Selecting a line and running XCLIP is an ordinary mistake, and "nothing
    // happened" teaches that the command is broken.
    const d = new Drawing("d", "D");
    const l = makeLine(d.nextId(), { x: 0, y: 0 }, { x: 5, y: 0 }, d.activeLayer) as Entity;
    d.add(l);
    d.setSelection([l.id]);
    const { log } = await promptAfterStart(d);
    expect(log.join(" ")).toMatch(/Nothing there is a block reference/);
    // ⚠ And it names UNDERLAYS too, since §7.5b made them clippable through this
    // same command. A refusal that lists two of the three kinds is worse than
    // one that lists none, because it reads as authoritative.
    expect(log.join(" ")).toMatch(/underlay/);
    // And it points at the command that DOES cut ordinary geometry, rather than
    // leaving a drafter to guess.
    expect(log.join(" ")).toMatch(/TRIM/);
  });
});


/**
 * §7.5b's UNDERLAY through the SAME command (spec.md §7.5b).
 *
 * ⚠⚠ **This is the path nobody re-drives.** CLIP became a branch rather than a
 * second command — one dispatch, one set of prompts, two coordinate conversions
 * — and the whole risk of that choice is that the second kind inherits the
 * prompts without anybody walking them. Every case above is repeated here for an
 * underlay, plus the one that only exists because there are now two kinds: a
 * MIXED selection.
 */

const PAGE: UnderlayEntity["source"] = { path: "/plans/A-101.pdf", page: 1 };

/** A drawing holding one underlay, selected, ready for a verb. */
function withUnderlay(clip?: { loop: Point[]; enabled: boolean }): Drawing {
  const d = new Drawing("d", "D");
  const u: UnderlayEntity = {
    id: d.nextId(),
    layerId: d.activeLayer,
    color: "BYLAYER",
    linetype: "BYLAYER",
    lineweight: -1,
    type: "underlay",
    source: PAGE,
    at: { x: 5, y: 7 },
    // ⚠ NOT 1, and NOT at the origin: page units and world units must differ, or
    // a conversion that never ran would satisfy every assertion below.
    scale: 2,
    rotation: 0,
    size: { width: 40, height: 20 },
    fade: 0.5,
    ...(clip ? { clip } : {}),
  };
  d.add(u as Entity);
  d.setSelection([u.id]);
  return d;
}

/** Drive CLIP all the way through a rectangular boundary, and return the drawing. */
async function clipRectangle(d: Drawing, a: string, b: string): Promise<string[]> {
  const log: string[] = [];
  const session = new CommandSession(d, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => {
      if (kind === "info" || kind === "error") log.push(text);
    },
  });
  const done = session.run(registry.get("xref.xclip")!);
  const settle = async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve();
  };
  await settle();
  session.submitText("Rectangular");
  await settle();
  session.submitText(a);
  await settle();
  session.submitText(b);
  await settle();
  await done;
  return log;
}

describe("CLIP on an underlay", () => {
  it("⚠⚠ stores the boundary in PAGE coordinates, not world ones", async () => {
    // The one thing that genuinely differs between the two kinds. A boundary
    // left in world coordinates would clip the right SHAPE in the wrong PLACE,
    // and would then move when the underlay did — twice wrong, and looking like
    // the underlay had drifted.
    const d = withUnderlay();
    await clipRectangle(d, "5,7", "45,47");
    const u = [...d.modelSpace().ordered()].find(
      (e): e is UnderlayEntity => e.type === "underlay",
    )!;
    expect(u.clip, "no boundary was stored at all").toBeDefined();
    expect(u.clip!.enabled).toBe(true);
    // World (5,7)-(45,47) on a page placed at (5,7) at scale 2 is page
    // (0,0)-(20,20). Stored in world it would read (5,7)-(45,47).
    const xs = u.clip!.loop.map((q) => q.x).sort((m, n) => m - n);
    const ys = u.clip!.loop.map((q) => q.y).sort((m, n) => m - n);
    expect(xs[0]).toBeCloseTo(0, 9);
    expect(xs[3]).toBeCloseTo(20, 9);
    expect(ys[0]).toBeCloseTo(0, 9);
    expect(ys[3]).toBeCloseTo(20, 9);
  });

  it("⚠ round-trips through the underlay's own map", async () => {
    // Stated as the property rather than as four numbers: whatever the drafter
    // picked in the world must come back out of `unplacePagePoint` unchanged,
    // which is the contract the renderer's clip relies on.
    const d = withUnderlay();
    await clipRectangle(d, "9,11", "29,31");
    const u = [...d.modelSpace().ordered()].find(
      (e): e is UnderlayEntity => e.type === "underlay",
    )!;
    for (const corner of [
      { x: 9, y: 11 },
      { x: 29, y: 31 },
    ]) {
      const want = unplacePagePoint(u, corner);
      expect(
        u.clip!.loop.some(
          (q) => Math.hypot(q.x - want.x, q.y - want.y) < 1e-9,
        ),
        `${JSON.stringify(corner)} is not in the stored loop`,
      ).toBe(true);
    }
  });

  it("⚠ counts in the noun that fits — UNDERLAYS, not references", async () => {
    // Calling an underlay a reference would be wrong in English and worse in
    // French, where the two are not the same gender.
    const log = await clipRectangle(withUnderlay(), "5,7", "45,47");
    expect(log.join(" ")).toMatch(/underlay/);
    expect(log.join(" ")).not.toMatch(/reference/);
  });

  it("⚠⚠ a MIXED selection clips BOTH, each into its own coordinate space", async () => {
    // ⚠ The path neither the old tests nor a careful reader would reach: it is
    // the only one where the two kinds interact, and it is the whole risk of
    // having made CLIP a branch instead of a second command. One world boundary
    // becomes a DIFFERENT local boundary for each object, and the two
    // conversions are not the same function.
    const d = withReference();
    const u: UnderlayEntity = {
      id: d.nextId(),
      layerId: d.activeLayer,
      color: "BYLAYER",
      linetype: "BYLAYER",
      lineweight: -1,
      type: "underlay",
      source: PAGE,
      at: { x: 5, y: 7 },
      scale: 2,
      rotation: 0,
      size: { width: 40, height: 20 },
      fade: 0.5,
    };
    d.add(u as Entity);
    d.addToSelection([u.id]);

    const log = await clipRectangle(d, "5,7", "45,47");

    const ref = [...d.modelSpace().ordered()].find(
      (e): e is BlockRefEntity => e.type === "blockref",
    )!;
    const under = [...d.modelSpace().ordered()].find(
      (e): e is UnderlayEntity => e.type === "underlay",
    )!;
    expect(ref.clip, "the reference was skipped").toBeDefined();
    expect(under.clip, "the underlay was skipped").toBeDefined();

    // ⚠ And they are DIFFERENT loops. The reference sits at the origin at scale
    // 1, so its local boundary is the world one; the underlay is at (5,7) at
    // scale 2, so its is (0,0)-(20,20). A branch that ran one conversion for
    // both would store the same four points twice, and this is the assertion
    // that says so.
    const refX = ref.clip!.loop.map((q) => q.x).sort((m, n) => m - n);
    const undX = under.clip!.loop.map((q) => q.x).sort((m, n) => m - n);
    expect(refX[3]).toBeCloseTo(45, 9);
    expect(undX[3]).toBeCloseTo(20, 9);

    // ⚠ And the echo says OBJECTS, because neither noun is true of the pair.
    expect(log.join(" ")).toMatch(/object/);
    expect(log.join(" ")).not.toMatch(/reference|underlay/);
  });

  it("⚠⚠ asks the mode question on the SAME terms as a reference does", async () => {
    // The one-answer-prompt defect, checked on the second path. An underlay with
    // no boundary must NOT be offered a menu of one item that is also its
    // default; one WITH a boundary must be offered all four.
    expect((await promptAfterStart(withUnderlay())).prompt).not.toMatch(/\[New\]/);
    const clipped = withUnderlay({
      loop: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ],
      enabled: true,
    });
    expect((await promptAfterStart(clipped)).prompt).toMatch(/New\/ON\/OFf\/Delete/);
  });
});
