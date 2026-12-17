import { afterEach, describe, expect, it } from "vitest";
import { filletSolidCommand } from "./filletCommand";
import { chamferRefusalMessage, chamferSolidCommand } from "./chamferCommand";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, type SolidEntity } from "../../engine/scene/entity";
import type { SolidPrimitive } from "../../engine/scene/solid";
import type { SolidKindTerm } from "../../engine/scene/solidKindTerm";
import { solidKindName } from "./solidKindName";
import { CATALOG } from "../../i18n/catalog";
import { LANGUAGES, type LanguageTag } from "../../i18n/locales";
import { resetLanguageSource, setLanguageSource, t } from "../../i18n/t";
import { pt } from "../../engine/geometry/vec";
import { runUnless } from "../../testing/privateFixtures";
import { KERNEL_CHAMFERS_ROUND_EDGES, NEEDS_FLAT_ONLY_KERNEL } from "../../testing/roundEdgeKernel";

/**
 * What FILLETSOLID and CHAMFERSOLID SAY when they refuse — found writing spec
 * §16.13a and §16.13b (2026-10-18), driven through a real session.
 *
 * - **A number nobody computed.** For a wedge, pyramid, extrusion or revolution
 *   Draft has no radius limit, so the kernel refuses an over-large radius — and
 *   the sentence quoted Draft's limit anyway: *"The largest that does is NaN."*
 *   A box at EXACTLY its limit read *"A radius of 10 does not fit… The largest
 *   that does is 10."*
 * - **The kind's id, as English.** The gap sentence spliced `p.kind` after "A":
 *   *"A extrusion cannot be filleted yet…"*, with the English id in every
 *   language and less than the kernel had said (it names a TAPERED extrusion).
 */

afterEach(resetLanguageSource);

const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => echoes.push(text),
  });
  return { drawing, session, echoes };
}

function add(drawing: Drawing, primitive: SolidPrimitive): SolidEntity {
  const solid: SolidEntity = {
    id: drawing.nextId(),
    type: "solid",
    layerId: drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    at: pt(0, 0),
    rotation: 0,
    primitive,
  };
  drawing.add(solid);
  return solid;
}

/** Select the solid, run FILLETSOLID, type the radius; the echoes. */
async function fillet(primitive: SolidPrimitive, radius: number): Promise<string[]> {
  const { drawing, session, echoes } = harness();
  const s = add(drawing, primitive);
  drawing.setSelection([s.id]);
  const running = session.run(filletSolidCommand);
  await settle();
  session.submitText(String(radius));
  await settle();
  await settle();
  session.cancel();
  await running;
  return echoes;
}

/** Select the solid and run CHAMFERSOLID, which refuses before any prompt; the echoes. */
async function chamfer(primitive: SolidPrimitive): Promise<string[]> {
  const { drawing, session, echoes } = harness();
  const s = add(drawing, primitive);
  drawing.setSelection([s.id]);
  const running = session.run(chamferSolidCommand);
  await settle();
  session.cancel();
  await running;
  return echoes;
}

const SQUARE = [pt(-5, -5), pt(5, -5), pt(5, 5), pt(-5, 5), pt(-5, -5)];
const WEDGE = { kind: "wedge", length: 10, width: 10, height: 10 } as SolidPrimitive;
const PYRAMID = { kind: "pyramid", sides: 4, radius: 5, topRadius: 0, height: 10 } as SolidPrimitive;
const EXTRUSION = { kind: "extrusion", profileId: "p", loop: SQUARE, height: 10 } as SolidPrimitive;
const REVOLUTION = {
  kind: "revolution",
  profileId: "p",
  section: [
    { t: 0, r: 0 },
    { t: 10, r: 0 },
    { t: 10, r: 5 },
    { t: 0, r: 5 },
  ],
  angle: 2 * Math.PI,
} as unknown as SolidPrimitive;
const TAPERED = { kind: "extrusion", profileId: "p", loop: SQUARE, height: 10, taper: 0.1 } as SolidPrimitive;
const SHEARED = { kind: "extrusion", profileId: "p", loop: SQUARE, height: 10, slide: pt(2, 0) } as SolidPrimitive;

describe("⚠⚠ a radius that does not fit never quotes a number nobody computed", () => {
  for (const [name, p] of [
    ["wedge", WEDGE],
    ["pyramid", PYRAMID],
    ["extrusion", EXTRUSION],
    ["revolution", REVOLUTION],
  ] as const) {
    it(`a ${name}, which Draft has no limit for`, async () => {
      const echoes = await fillet(p, 50);
      expect(echoes.join("\n")).not.toMatch(/NaN/);
      expect(echoes).toContain(t("filletSolid.refuse.radiusDoesNotFit", { asked: 50 }));
    });
  }

  it("⚠ a box at EXACTLY its limit is not told the largest that fits is the radius it refused", async () => {
    // The kernel's bound is strict (2r must be under the shortest side), and the
    // prompt's is not, so r = 10 on a 20-high box reaches the kernel and fails.
    const box = { kind: "box", length: 40, width: 30, height: 20 } as SolidPrimitive;
    const echoes = await fillet(box, 10);
    expect(echoes).not.toContain(t("filletSolid.refuse.radiusTooLarge", { asked: 10, limit: 10 }));
    expect(echoes).toContain(t("filletSolid.refuse.radiusDoesNotFit", { asked: 10 }));
  });

  it("CONTROL: over a limit Draft computed, both numbers are still said", async () => {
    const { drawing, session, echoes } = harness();
    const s = add(drawing, { kind: "box", length: 40, width: 30, height: 20 } as SolidPrimitive);
    drawing.setSelection([s.id]);
    const running = session.run(filletSolidCommand);
    await settle();
    session.submitText("12");
    await settle();
    session.cancel();
    await running;
    // Refused AT the prompt, with the limit.
    expect(echoes.join("\n")).toContain(t("filletSolid.refuse.radiusTooLarge", { asked: 12, limit: 10 }));
  });
});

describe("⚠⚠ a refusal names the kind of solid in the drafter's words, in every language", () => {
  it("a tapered extrusion is named as one — the kernel's detail kept — and not as `A extrusion`", async () => {
    // Tapered extrusions now fillet via polygonal bevel rather than refusing as "A extrusion".
    const f = await fillet(TAPERED, 1);
    expect(f.join("\n")).not.toMatch(/\bA extrusion\b/);
    const fMsg = t("filletSolid.refuse.notPrimitive", { kind: solidKindName("taperedExtrusion") });
    expect(fMsg).toContain("tapered extrusion");
    expect(fMsg).not.toMatch(/\bA extrusion\b/);
    const cMsg = chamferRefusalMessage({ key: "chamferSolid.refuse.notPrimitive", kind: "taperedExtrusion" });
    expect(cMsg).toContain("(tapered extrusion)");
    expect(cMsg).not.toMatch(/\bA extrusion\b/);
  });

  it("a sheared extrusion is named as one", async () => {
    const f = await fillet(SHEARED, 1);
    expect(f.join("\n")).not.toMatch(/\bA extrusion\b/);
    const fMsg = t("filletSolid.refuse.notPrimitive", { kind: solidKindName("shearedExtrusion") });
    expect(fMsg).toContain("sheared extrusion");
  });

  it("⚠ in French the noun is French and the sentence agrees with it", async () => {
    setLanguageSource(() => "fr-FR");
    const fMsg = t("filletSolid.refuse.notPrimitive", { kind: solidKindName("taperedExtrusion") });
    expect(fMsg).toContain("extrusion avec dépouille");
    expect(fMsg).not.toMatch(/\(extrusion\)|tapered|Un extrusion/);
    const cMsg = chamferRefusalMessage({ key: "chamferSolid.refuse.notPrimitive", kind: "taperedExtrusion" });
    expect(cMsg).toContain("(extrusion avec dépouille)");
    // ⚠ And the list of what CAN, in French too, is the installed kernel's.
    expect(cMsg.includes("cylindres")).toBe(KERNEL_CHAMFERS_ROUND_EDGES);
    const s = (await fillet({ kind: "sphere", radius: 5 } as SolidPrimitive, 1)).join("\n");
    expect(s).toContain("(sphère)");
    const tCh = (await chamfer({ kind: "torus", radius: 5, tubeRadius: 1 } as SolidPrimitive)).join("\n");
    expect(tCh).toContain("(tore)");
  });

  /** ⚠ After the switch to the public kernel this never runs (`src/testing/roundEdgeKernel.ts`). */
  runUnless(NEEDS_FLAT_ONLY_KERNEL).it("⚠ in French, the kernel pinned before the switch refuses a cylinder, and names it in French", async () => {
    setLanguageSource(() => "fr-FR");
    const c = (await chamfer({ kind: "cylinder", radius: 5, height: 10 } as SolidPrimitive)).join("\n");
    expect(c).toContain("(cylindre)");
    expect(c).not.toContain("cylindres");
  });

  /** The term union, enumerated by the COMPILER (`entityTypeName.test.ts`'s rule). */
  const TERMS = Object.keys({
    box: true, cylinder: true, cone: true, sphere: true, torus: true, wedge: true, pyramid: true,
    extrusion: true, taperedExtrusion: true, shearedExtrusion: true, revolution: true, sweep: true,
    loft: true, boolean: true, fillet: true, chamfer: true, imported: true,
  } satisfies Record<SolidKindTerm, true>) as SolidKindTerm[];

  it("every term has a noun in the catalogue, and the catalogue holds no other", () => {
    const keys = Object.keys(CATALOG).filter((k) => k.startsWith("solid.kind."));
    expect(keys.sort()).toEqual(TERMS.map((k) => `solid.kind.${k}`).sort());
  });

  it.each(LANGUAGES.map((l) => l.tag as LanguageTag))("%s names every kind with a word, not a key or an id", (tag) => {
    setLanguageSource(() => tag);
    for (const term of TERMS) {
      const noun = solidKindName(term);
      expect(noun).not.toMatch(/^solid\.kind\.|[a-z][A-Z]/);
      expect(noun.trim().length).toBeGreaterThanOrEqual(
        tag === "ja-JP" || tag === "zh-CN" || tag === "zh-TW" || tag === "ko-KR" ? 1 : 3,
      );
    }
  });
});
