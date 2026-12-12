import { afterEach, describe, expect, it } from "vitest";
import { severWarning } from "./subobjectEdit";
import { clashName } from "./interfereCommand";
import { DEFAULT_APPEARANCE, type SolidEntity } from "../../engine/scene/entity";
import type { SolidPrimitive } from "../../engine/scene/solid";
import { resetLanguageSource, setLanguageSource } from "../../i18n/t";
import { pt } from "../../engine/geometry/vec";

/**
 * The two other sentences that named a solid by its kind ID — the family of the
 * FILLETSOLID / CHAMFERSOLID defect (`solidEdgeRefusals.test.ts`), found by
 * grepping for `primitive.kind` reaching a `t()` call. §16.9's sever warning read
 * *"(cylinder)"* in French, and INTERFERE's clash list *"boolean 12"* in every
 * language.
 */

afterEach(resetLanguageSource);

const solid = (primitive: SolidPrimitive, id = "s1"): SolidEntity => ({
  id,
  type: "solid",
  layerId: "0",
  ...DEFAULT_APPEARANCE,
  at: pt(0, 0),
  rotation: 0,
  primitive,
});

const CYLINDER = { kind: "cylinder", radius: 5, height: 10 } as SolidPrimitive;

describe("a solid's kind, said where a sentence names it, is the drafter's word", () => {
  it("§16.9's sever warning, in French", () => {
    setLanguageSource(() => "fr-FR");
    const s = severWarning(solid(CYLINDER));
    expect(s).toContain("(cylindre)");
    expect(s).not.toContain("(cylinder)");
  });

  it("INTERFERE's clash list, in French — and a boolean is not called `boolean`", () => {
    setLanguageSource(() => "fr-FR");
    expect(clashName(solid(CYLINDER, "12"))).toBe("cylindre 12");
    const b = solid({ kind: "boolean", op: "union", operandIds: [], mesh: { verts: [], tris: [] }, plan: [] } as unknown as SolidPrimitive, "7");
    expect(clashName(b)).toBe("résultat booléen 7");
  });

  it("CONTROL: English reads the same noun the id spelled, where they agree", () => {
    expect(clashName(solid(CYLINDER, "12"))).toBe("cylinder 12");
  });
});
