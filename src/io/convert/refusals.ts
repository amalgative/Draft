/**
 * The refusals for formats Draft identifies but cannot read (spec.md §13.2).
 *
 * Kept as data rather than as prose in the command layer so the refusal is the
 * same sentence everywhere it appears, and so adding a licensed adapter later
 * means deleting a row rather than hunting for messages.
 *
 * ⚠ These lived in `external.ts` beside the external-converter hook until
 * 2026-10-19, when the hook was removed by ruling: Draft never runs an outside
 * program when opening a file. The refusals were never about that hook, so they
 * moved here, and the guard that keeps product names and internal documents out
 * of them moved with them (`refusals.test.ts`).
 *
 * ⚠⚠ **These are read by a USER, and were rewritten on 2026-08-18 because they
 * did not read like it.** They named the originating application of each format
 * and the specific SDK that would be needed, and — worse — they cited this
 * project's own internal documents: a tester opening a 3DM was told the format
 * was "[OPEN] in spec.md §13.2". A refusal has to say what did not happen and
 * whether the person can do anything about it. Where the reason lives is our
 * business, not theirs.
 *
 * ⚠ The extension still names the format (`.rvt`, `.skp`, `.3dm`) because the
 * user has the file in front of them and cannot act without it. That is the
 * same line the documentation draws: a format identifier is not a product name.
 */

import type { FormatId } from "./sniff";
import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";

/**
 * The refusal for a format with NO entry in `NO_CONVERTER` below.
 *
 * ⚠⚠ **This lived as an inline template in `convert.ts`'s `default:` branch and
 * said *"See spec.md §13.2 for the format table."*** — a user told to read a file
 * they do not have, which is exactly what the 2026-08-18 pass removed from the
 * four refusals below. It survived because the guard in `refusals.test.ts`
 * iterated `NO_CONVERTER`, **and this string was not in it.** It fires for every
 * format the switch does not name — IFC, STEP, STL, OBJ, glTF and an
 * unrecognised file among them, so it is the refusal a drafter is MOST likely to
 * meet.
 *
 * It lives here so that "the refusals" is one place rather than one place and
 * an inline literal somewhere else.
 */
// ⚠ `({format})` is a PARENTHETICAL. *"Draft cannot read a DWG drawing"*
// forces French to pick an article for a noun the catalogue supplies, and
// *dessin* is masculine where *famille* is feminine — the rule of
// 2026-08-22, met again in a directory that has nothing to do with entities.
export const noReaderFor = (label: string): string =>
  t("convert.refuse.noReader", { format: label });

// ⚠⚠ KEYS, resolved by `noConverterFor` at CALL time. A `Record<FormatId,
// string>` built with `t(…)` here would resolve at MODULE LOAD and freeze in
// the boot language — the same fault `sniff.ts`'s label table had.
export const NO_CONVERTER: Partial<Record<FormatId, StringKey>> = {
  rvt: "convert.refuse.rvt",
  rfa: "convert.refuse.rfa",
  skp: "convert.refuse.skp",
  "3dm": "convert.refuse.3dm",
};

/** The refusal for one format, resolved now rather than at import. */
export const noConverterFor = (format: FormatId, label: string): string => {
  const key = NO_CONVERTER[format];
  return key ? t(key) : noReaderFor(label);
};
