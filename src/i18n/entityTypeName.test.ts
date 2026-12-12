import { afterEach, describe, expect, it } from "vitest";
import { CATALOG } from "./catalog";
import { LANGUAGES, type LanguageTag } from "./locales";
import { resetLanguageSource, setLanguageSource } from "./t";
import { entityTypeName } from "./entityTypeName";
import type { EntityType } from "../engine/scene/entity";

afterEach(resetLanguageSource);

/**
 * ⚠⚠ **Keys the orphan guard cannot see, so they are checked here.**
 *
 * `entityTypeName()` builds `entity.type.${type}`, which means no literal key
 * appears anywhere in source and `entity.type.` had to be added to the orphan
 * sweep's `TEMPLATED` list. **Every entry on that list is a hole**, and this is
 * the patch for this one: it asserts the nouns exist, in every language, and that
 * the set matches the entity union exactly.
 *
 * ⚠⚠⚠ **IT SAID THAT BEFORE, AND IT WAS NOT TRUE.** The list below was sixteen
 * hand-written literals, and the comment claimed "a seventeenth entity type fails
 * here rather than rendering `entity.type.mesh` to a drafter". §5.14's REGION was
 * that seventeenth, on 2026-09-04. The catalogue had sixteen keys, this array had
 * sixteen names, they matched each other perfectly, and the test passed — **two
 * lists of the same length, both missing the same member**. `entity.type.region`
 * rendered raw into `AREA`'s refusal, and into every other sentence naming a
 * region's type, for a day.
 *
 * ⚠⚠ **A raw key is not a missing translation**, which is why the whole i18n
 * suite was blind to it by construction: `entity.type.region` renders identically
 * in French and in English, so no language comparison can see it. Only a check
 * against the UNION could, and this one only claimed to be that.
 *
 * ⚠ So the union is now enumerated by the COMPILER. `satisfies Record<EntityType,
 * true>` fails to build if a member is missing, which is strictly better than a
 * test that counts: an eighteenth entity type cannot compile until its noun is
 * listed, and the compiler cannot forget. ⚠ `labelTables.test.ts` already did the
 * equivalent for view presets — `Object.keys(PRESET_VIEWS)`, derived from a
 * runtime object — so the pattern existed and this file was the one that
 * hand-listed.
 */
const TYPE_NOUNS = {
  arc: true, array: true, blockref: true, circle: true, dimension: true,
  ellipse: true, hatch: true, line: true, point: true, polyline: true,
  region: true,
  image: true,
  underlay: true, solid: true, spline: true, surface: true, table: true, text: true,
  viewport: true, xline: true,
} satisfies Record<EntityType, true>;

const TYPES = Object.keys(TYPE_NOUNS) as EntityType[];

describe("⚠⚠ every entity type has a display noun, in every language", () => {
  it("covers something, and the list matches the catalogue exactly", () => {
    const inCatalog = Object.keys(CATALOG).filter((k) => k.startsWith("entity.type."));
    expect(inCatalog.length).toBe(TYPES.length);
    expect(inCatalog.sort()).toEqual(TYPES.map((t) => `entity.type.${t}`).sort());
  });

  it.each(LANGUAGES.map((l) => l.tag as LanguageTag))("%s names every entity type", (tag) => {
    setLanguageSource(() => tag);
    const missing = TYPES.filter((type) => {
      const name = entityTypeName(type);
      // ⚠ An unresolved key renders as the key itself — that is the failure
      // this catches, and it is invisible without asking.
      return !name || name.startsWith("entity.type.");
    });
    expect(missing, `${tag} has no noun for these`).toEqual([]);
  });

  /**
   * ⚠ `xline` reads *construction line*, not *xline*. The token is the DXF
   * spelling and a drafter never sees it; getting this wrong would put a file
   * format's word on screen.
   */
  it("⚠ and the noun is what a drafter calls it, not the token", () => {
    setLanguageSource(() => "en-US");
    expect(entityTypeName("xline")).toBe("construction line");
    expect(entityTypeName("blockref")).toBe("block reference");
  });
});
