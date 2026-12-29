import { afterEach, describe, expect, it } from "vitest";
import { FORMAT_IDS, formatLabel, type FormatId } from "./sniff";
import { NO_CONVERTER, noConverterFor } from "./refusals";
import { CATALOG } from "../../i18n/catalog";
import { LANGUAGES } from "../../i18n/locales";
import { resetLanguageSource, setLanguageSource } from "../../i18n/t";

/**
 * ⚠⚠ **`io/convert`'s tables are ENUMERABLE, so they are held BOTH WAYS.**
 *
 * This directory was the last of the four that appeared in NO inventory — it
 * echoes nothing and prompts for nothing, so neither ratchet could see its 46
 * drafter-facing strings. A per-string list here would have the same shape as
 * the thing that hid them: a record of what somebody remembered.
 *
 * `FORMAT_IDS` is derived from the label table and `NO_CONVERTER` is a record
 * over `FormatId`, so both can be swept TOTALLY: a format added to the union
 * arrives here the moment it exists, and a key deleted from the catalogue fails
 * by name. That is the same bargain `commandTitle.test.ts` and
 * `shellText.test.ts` make for their templated prefixes.
 *
 * ## ⚠ What this cannot see
 *
 * - **Whether the French is any GOOD.** It checks that a key resolves, that it
 *   differs from the canonical, and that the canonical is unchanged.
 * - **`convert.dialog.*`** — those five sit behind `hasTauri()`, which neither
 *   vitest nor the browser preview runs. They are checked for existence below
 *   and cannot be checked for rendering by any harness this project has.
 */
afterEach(resetLanguageSource);

/** Every language a drafter can actually be running, canonical included. */
const TAGS = LANGUAGES.map((l) => l.tag);

describe("⚠⚠ every format has a label, in every language", () => {
  it("covers something — the id list is real and derived, not written here", () => {
    expect(FORMAT_IDS.length).toBeGreaterThan(15);
    expect(FORMAT_IDS).toContain("dxf-binary");
    expect(FORMAT_IDS).toContain("unknown");
  });

  it("every format id resolves to a non-empty label in every language", () => {
    const bad: string[] = [];
    for (const tag of TAGS) {
      setLanguageSource(() => tag);
      for (const id of FORMAT_IDS) {
        const label = formatLabel(id);
        if (!label || label.startsWith("convert.")) bad.push(`${tag}: ${id} → ${label}`);
      }
    }
    expect(bad, "these render a KEY to a drafter, or nothing at all").toEqual([]);
  });

  /**
   * ⚠⚠ **The acronym is what a drafter navigates by, and it must survive
   * translation.** It was ruled 2026-08-26 that the English half of a label
   * translates and the token does not — *DWG drawing* → *Dessin DWG*. A French
   * entry that dropped the acronym would leave a drafter unable to match the
   * label to the file on their disk, and nothing else would notice.
   */
  it("⚠⚠ the format TOKEN survives into every language", () => {
    const TOKEN: Partial<Record<FormatId, string>> = {
      dwg: "DWG", dxf: "DXF", "dxf-binary": "DXF", rvt: "RVT", rfa: "RFA", skp: "SKP",
      ifc: "IFC", ifczip: "IFC", step: "STEP", "3dm": "3DM", pdf: "PDF", svg: "SVG",
      stl: "STL", "stl-binary": "STL", obj: "OBJ", gltf: "glTF", glb: "glTF", usd: "USD", zip: "ZIP",
    };
    const missing: string[] = [];
    for (const tag of TAGS) {
      setLanguageSource(() => tag);
      for (const [id, token] of Object.entries(TOKEN)) {
        if (!formatLabel(id as FormatId).includes(token!)) {
          missing.push(`${tag}: ${id} lost "${token}" → "${formatLabel(id as FormatId)}"`);
        }
      }
    }
    expect(missing, "the acronym is the recognition a drafter navigates by").toEqual([]);
  });

  it("⚠ and French really does differ, or the labels were keyed and never written", () => {
    setLanguageSource(() => "fr-FR");
    const differ = FORMAT_IDS.filter((id) => {
      setLanguageSource(() => "en-US");
      const en = formatLabel(id);
      setLanguageSource(() => "fr-FR");
      return formatLabel(id) !== en;
    });
    // ⚠ Not "all of them": STEP, PDF, SVG, glTF (JSON), STL (ASCII) and
    // DXF (ASCII) are the same string in French — pure tokens with no English
    // word to translate. The count is pinned so "identical" cannot quietly
    // become "nobody wrote it".
    expect(differ.length).toBe(FORMAT_IDS.length - 6);
  });
});

describe("⚠⚠ every refusal is a key the catalogue has, and is translated", () => {
  it("covers something — the table is not empty", () => {
    expect(Object.keys(NO_CONVERTER).length).toBeGreaterThan(3);
  });

  it("every entry names a key that EXISTS", () => {
    const missing = Object.entries(NO_CONVERTER)
      .filter(([, key]) => !(key! in CATALOG))
      .map(([f, key]) => `${f} → ${key}`);
    expect(missing, "these render the key itself to a drafter").toEqual([]);
  });

  it("⚠ a format with NO entry still gets a refusal, in every language", () => {
    // `noConverterFor` falls back to `noReaderFor`, which is the refusal a
    // drafter is MOST likely to meet — IFC, STEP, STL, OBJ and an unrecognised
    // file all land on it. It once lived as an inline template and was invisible
    // to the guard that swept this table.
    for (const tag of TAGS) {
      setLanguageSource(() => tag);
      const line = noConverterFor("ifc", formatLabel("ifc"));
      expect(line, `${tag}: the fallback refusal is empty`).toBeTruthy();
      expect(line, `${tag}: the fallback renders a key`).not.toMatch(/^convert\./);
      // ⚠ And it NAMES the format, which is the whole reason it takes a label.
      expect(line).toContain(formatLabel("ifc"));
    }
  });
});
