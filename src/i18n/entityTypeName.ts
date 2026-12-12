import type { EntityType } from "../engine/scene/entity";
import { t } from "./t";

/**
 * The display noun for an entity type — *polyline*, *polyligne*.
 *
 * ## ⚠⚠ The token is NOT the noun, and this is the whole point
 *
 * `e.type` is `"polyline"` in every language: it is serialised into `.amdr`,
 * matched in `switch` statements, and compared across the collaboration seam.
 * Translating it in place would be the RIBBONALIGN `"centre"` defect at
 * sixteen times the size. This resolves it for READING only.
 *
 * ⚠ Before this existed the type was interpolated raw, so `fillet.echo.joined`
 * rendered **"Fusionné en un seul polyline"** — an English noun, and
 * *polyligne* is feminine so the article was wrong too. Found 2026-08-21.
 *
 * ## ⚠⚠ Callers must not put it where a word has to AGREE with it
 *
 * French needs *un solide* but *une polyligne*, and there is no article the
 * catalogue can supply that fits both. So the English is REWORDED — by
 * ruling, 2026-08-21 — to make the noun a PARENTHETICAL rather than a
 * grammatical constituent:
 *
 * | before | after |
 * |---|---|
 * | `a ${e.type}, which is not a solid.` | `not a solid ({type})` |
 * | `A ${hit.type} has no length along it.` | `That object has no length along it ({type}).` |
 *
 * ⚠ The alternative was a sentence per noun per language, which is sixteen
 * strings times every language for every message that names a type.
 *
 * ⚠ `xline` reads *construction line*, not *xline*. The token is the DXF
 * spelling; the noun is what a drafter calls it.
 */
export const entityTypeName = (type: EntityType): string =>
  t(`entity.type.${type}` as Parameters<typeof t>[0]);
