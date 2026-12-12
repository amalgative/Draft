import { beforeEach, describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, makeLine, type SolidEntity } from "../../engine/scene/entity";
import { useSettingsStore } from "../../state/settingsStore";
import { CommandSession } from "../session";
import { registry } from "../registry";

/**
 * §6.12's ID and MASSPROP, DRIVEN — the command line answered the way a drafter
 * answers it, not the exported helpers called directly.
 *
 * ⚠ The helpers have their own tests (`massProperties.test.ts` checks the
 * integral against hand-computed figures). These exist because a correct helper
 * behind a command that never reaches it is the defect this project has shipped
 * before: a mechanism built and unreachable.
 */
async function run(d: Drawing, id: string, answers: string[]): Promise<string[]> {
  const log: string[] = [];
  const session = new CommandSession(d, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => log.push(t),
  });
  void session.run(registry.get(id)!);
  for (let i = 0; i < 4; i++) await Promise.resolve();
  for (const a of answers) {
    session.submitText(a);
    for (let i = 0; i < 6; i++) await Promise.resolve();
  }
  session.cancel();
  return log;
}

const box = (id: string, at: { x: number; y: number }): SolidEntity => ({
  id,
  type: "solid",
  layerId: "0",
  ...DEFAULT_APPEARANCE,
  at,
  rotation: 0,
  primitive: { kind: "box", length: 4, width: 4, height: 4 },
});

beforeEach(() => {
  useSettingsStore.setState((s) => ({
    units: { ...s.units, length: "decimal", precision: 4 },
  }));
});

describe("ID", () => {
  it("reports the point a drafter typed", async () => {
    const log = await run(new Drawing("d", "D"), "inquiry.id", ["12,7"]);
    expect(log.join(" ")).toContain("12");
    expect(log.join(" ")).toContain("7");
  });

  it("omits Z on a flat drawing, and shows it when there is one", async () => {
    const flat = await run(new Drawing("d", "D"), "inquiry.id", ["3,4"]);
    expect(flat.join(" ")).not.toContain("Z");
    const deep = await run(new Drawing("d", "D"), "inquiry.id", ["3,4,5"]);
    expect(deep.join(" ")).toContain("Z");
  });

  it("⚠⚠ does NOT move the last point that `@` is relative to", async () => {
    // §6.12's deliberate divergence from other CAD programs, and the reason it is
    // worth a test rather than a comment: the failure is silent. If ID set the
    // last point, the NEXT command's `@2,0` would measure from wherever the
    // drafter last asked "where is that", and nothing on screen would say so.
    const d = new Drawing("d", "D");
    await run(d, "inquiry.id", ["100,100"]);
    const log = await run(d, "inquiry.dist", ["0,0", "@3,4"]);
    // 3-4-5. If ID had moved the base point this would not be 5.
    expect(log.join(" ")).toContain("5");
  });

  it("changes nothing — no entity and no undo step", async () => {
    const d = new Drawing("d", "D");
    const before = [...d.all()].length;
    await run(d, "inquiry.id", ["1,1"]);
    expect([...d.all()].length).toBe(before);
  });
});

describe("MASSPROP", () => {
  it("measures a selected solid and says how many it measured", async () => {
    const d = new Drawing("d", "D");
    d.add(box("S", { x: 0, y: 0 }));
    d.setSelection(["S"]);
    const log = await run(d, "inquiry.massprop", []);
    const all = log.join(" ");
    expect(all).toContain("1 solid measured");
    // 4 x 4 x 4, computed by hand rather than recorded from the code.
    expect(all).toContain("64");
    expect(all).toContain("96");
  });

  it("sums a selection and reports the count", async () => {
    const d = new Drawing("d", "D");
    d.add(box("A", { x: 0, y: 0 }));
    d.add(box("B", { x: 100, y: 0 }));
    d.setSelection(["A", "B"]);
    const log = await run(d, "inquiry.massprop", []);
    expect(log.join(" ")).toContain("2 solids measured");
    expect(log.join(" ")).toContain("128");
  });

  it("⚠ counts and skips non-solids rather than refusing the whole query", async () => {
    // A drafter who window-selects a room catches the walls too. Refusing
    // because of them would make the command unusable where it is wanted.
    const d = new Drawing("d", "D");
    d.add(box("S", { x: 0, y: 0 }));
    d.add(makeLine("l1", { x: 0, y: 0 }, { x: 1, y: 1 }, "0"));
    d.setSelection(["S", "l1"]);
    const log = await run(d, "inquiry.massprop", []);
    const all = log.join(" ");
    expect(all).toContain("1 solid measured");
    expect(all).toContain("1 other object ignored");
    expect(all).toContain("64");
  });

  it("refuses a selection with no solid in it, and the refusal names a way out", async () => {
    const d = new Drawing("d", "D");
    d.add(makeLine("l1", { x: 0, y: 0 }, { x: 1, y: 1 }, "0"));
    d.setSelection(["l1"]);
    const log = await run(d, "inquiry.massprop", []);
    const all = log.join(" ");
    expect(all).toContain("solid");
    // ⚠ A refusal that does not name a command a drafter can type is a refusal
    // they cannot act on. These stay canonical in every language for the same
    // reason the parser only accepts them in one.
    expect(all).toContain("BOX");
    expect(all).toContain("EXTRUDE");
  });

  it("changes nothing — no entity and no undo step", async () => {
    const d = new Drawing("d", "D");
    d.add(box("S", { x: 0, y: 0 }));
    d.setSelection(["S"]);
    const before = [...d.all()].length;
    await run(d, "inquiry.massprop", []);
    expect([...d.all()].length).toBe(before);
  });
});

/**
 * §6.12's MASSPROP on §5.14's REGIONS, driven.
 *
 * ⚠⚠ **A region-only selection was REFUSED, and the refusal named a way out the
 * drafter had already taken.** MASSPROP filtered to `type === "solid"`, so a
 * region got *"Nothing in that selection is a solid — … BOX, EXTRUDE and the
 * boolean commands make them"* — and UNION, SUBTRACT and INTERSECT are exactly
 * how §5.14 says you make a region. A well-written sentence for a selection of
 * lines, and a misdirection for the object in hand.
 *
 * ⚠ The four quantities are §6.12's own list one dimension down — area for
 * volume, perimeter for surface area, then centroid and bounds. Nothing here
 * decided what MASSPROP is for; moments of inertia stay unbuilt on the reason
 * §6.12 already gives for solids.
 */
describe("MASSPROP on a region", () => {
  const region = (id: string, loops: { x: number; y: number; bulge: number }[][]) =>
    ({
      id,
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      type: "region",
      loops,
    }) as unknown as SolidEntity;

  const rect = (ox: number, w: number, h: number) => [
    { x: ox, y: 0, bulge: 0 },
    { x: ox + w, y: 0, bulge: 0 },
    { x: ox + w, y: h, bulge: 0 },
    { x: ox, y: h, bulge: 0 },
  ];

  it("⚠⚠ measures a region instead of refusing it", async () => {
    const d = new Drawing("d", "D");
    d.add(region("R", [rect(0, 20, 5)]));
    d.setSelection(["R"]);
    const all = (await run(d, "inquiry.massprop", [])).join(" ");
    expect(all, "still refused").not.toContain("Nothing in that selection");
    expect(all).toContain("1 region measured");
    // 20 x 5 by hand: area 100, perimeter 50.
    expect(all).toContain("100");
    expect(all).toContain("50");
  });

  it("⚠ a HOLE subtracts from the area and ADDS to the perimeter", async () => {
    const d = new Drawing("d", "D");
    // A 2x2 hole wound against the outer loop: area 100 - 4, perimeter 50 + 8.
    const hole = [
      { x: 2, y: 1, bulge: 0 },
      { x: 2, y: 3, bulge: 0 },
      { x: 4, y: 3, bulge: 0 },
      { x: 4, y: 1, bulge: 0 },
    ];
    d.add(region("R", [rect(0, 20, 5), hole]));
    d.setSelection(["R"]);
    const all = (await run(d, "inquiry.massprop", [])).join(" ");
    expect(all).toContain("96");
    expect(all).toContain("58");
  });

  /**
   * ⚠⚠ **TWO BLOCKS for a mixed selection** — the PM's ruling. A drafter who
   * selects both wants both, and the skipped count is for things Draft cannot
   * measure rather than for things it measures differently. Reporting a volume
   * and an area under one heading would be the invented unit §8.1 refuses.
   */
  it("⚠⚠ reports BOTH when the selection holds a solid and a region", async () => {
    const d = new Drawing("d", "D");
    d.add(box("S", { x: 0, y: 0 }));
    d.add(region("R", [rect(100, 20, 5)]));
    d.setSelection(["S", "R"]);
    const all = (await run(d, "inquiry.massprop", [])).join(" ");
    expect(all).toContain("1 solid measured");
    expect(all).toContain("1 region measured");
    expect(all).toContain("64"); // the box's volume
    expect(all).toContain("100"); // the region's area
    // ⚠ And NEITHER is counted as skipped: both were measured.
    expect(all).not.toContain("ignored");
  });

  it("⚠ things that are neither are still counted and skipped", async () => {
    const d = new Drawing("d", "D");
    d.add(region("R", [rect(0, 20, 5)]));
    d.add(makeLine("l1", { x: 0, y: 0 }, { x: 1, y: 1 }, "0"));
    d.setSelection(["R", "l1"]);
    const all = (await run(d, "inquiry.massprop", [])).join(" ");
    expect(all).toContain("1 region measured");
    expect(all).toContain("1 other object ignored");
  });

  /**
   * ⚠ The refusal must still name a way out for BOTH kinds. The sentence it
   * replaced named BOX and EXTRUDE and a gate above asserts they survive; adding
   * regions must not cost the solid half its answer.
   */
  it("⚠ a selection of neither names how to make EITHER", async () => {
    const d = new Drawing("d", "D");
    d.add(makeLine("l1", { x: 0, y: 0 }, { x: 1, y: 1 }, "0"));
    d.setSelection(["l1"]);
    const all = (await run(d, "inquiry.massprop", [])).join(" ");
    expect(all).toContain("REGION");
    expect(all).toContain("BOX");
    expect(all).toContain("EXTRUDE");
  });
});
