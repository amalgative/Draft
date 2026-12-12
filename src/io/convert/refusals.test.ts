import { afterEach, describe, expect, test } from "vitest";
import { LANGUAGES } from "../../i18n/locales";
import { resetLanguageSource, setLanguageSource, t } from "../../i18n/t";
import { NO_CONVERTER } from "./refusals";
import { FORMAT_IDS, formatLabel } from "./sniff";
import { describeRvt, type RvtInfo } from "./rvt";
import { describeSkp, type SkpInfo } from "./skp";
import { describeDwg, type DwgHeader } from "./dwg";

/**
 * ⚠ The refusals' guards, moved here on 2026-10-19 with the refusals themselves,
 * from the test file of the deleted external-converter module. That file's other half — the external converter's
 * candidate table and command line — went with the hook, removed by ruling:
 * Draft never runs an outside program when opening a file.
 */

afterEach(resetLanguageSource);

/**
 * The marks, and our own documents, as one pair of patterns.
 *
 * ⚠ Deliberately WIDER than `tools/bundle-audit.config.json` allows: the audit
 * has three exemptions for magic-byte literals, and a string a DRAFTER READS has
 * none. Nothing here should ever need an exception.
 */
const PRODUCT = /AutoCAD|Autodesk|Acrobat|Revit|SketchUp|Rhino|Bentley|MicroStation|Solidworks|Bluebeam|Revu|Navisworks|BricsCAD|Procore|ODA|BimRv/i;
const OUR_DOCS = /plan\.md|spec\.md|ROADMAP|STATUS\.md|\[OPEN\]|§\d/;

/** Every branch of `describeRvt`: known year, unknown code, no format, each kind. */
const rvtCases: RvtInfo[] = [
  { format: "2024", kind: "model", build: "20230413_1200", worksharing: "enabled", lastSavePath: null, locale: null, hasPreview: false, entries: [], notes: [] },
  { format: "2022", kind: "family", build: null, worksharing: null, lastSavePath: null, locale: null, hasPreview: false, entries: [], notes: [] },
  { format: "2031", kind: "model", build: null, worksharing: null, lastSavePath: null, locale: null, hasPreview: false, entries: [], notes: [] },
  { format: null, kind: "unknown", build: null, worksharing: null, lastSavePath: null, locale: null, hasPreview: false, entries: [], notes: [] },
];

/** Both `describeSkp` branches, plus the CFB note and the unmapped-release note. */
const skpCases: SkpInfo[] = [
  { version: null, product: null, container: "cfb", entries: [], notes: [
    "This is a CFB-wrapped SKP model, which is how releases before 2013 stored them.",
  ] },
  { version: { major: 30, minor: 2 }, product: null, container: "native", entries: [], notes: [
    "Header version 30.2 — this build cannot map that to a known SKP release.",
  ] },
];

/** A named release and one this build has no name for. */
const dwgCases: DwgHeader[] = [
  { signature: "AC1032", release: "2018 and later", generation: "r2007+", maintenance: null, codepage: null, previewOffset: null, securityFlags: null, encrypted: false, sections: [] },
  { signature: "AC9999", release: null, generation: "unknown", maintenance: null, codepage: null, previewOffset: null, securityFlags: null, encrypted: false, sections: [] },
];

describe("the refusals say a license is missing, not a feature", () => {
  /**
   * ⚠ `NO_CONVERTER` holds KEYS since 2026-08-26, so every case here resolves
   * one rather than reading it. The wording being asserted is unchanged — it is
   * the 2026-08-18 rewrite these cases exist to hold — and going through the
   * catalogue is also what proves each key EXISTS: a missing one would render
   * `convert.refuse.rvt` to a drafter, and the fallback makes that silent.
   */
  const refusal = (f: "rvt" | "rfa" | "skp" | "3dm") => t(NO_CONVERTER[f]!);

  test("a BIM model says the component is licensed, not absent", () => {
    expect(refusal("rvt")).toMatch(/licensed component/);
    expect(refusal("rvt")).toMatch(/geometry was not/);
  });

  test("a BIM family is refused separately from a model", () => {
    // Two rows rather than one, because the message a drafter gets should name what
    // they actually opened.
    expect(refusal("rfa")).toMatch(/family/);
  });

  test("a sketch model says the terms are unsettled", () => {
    expect(refusal("skp")).toMatch(/license terms are not settled/);
  });

  test("⚠ and every refusal really is translated, not just keyed", () => {
    // The half a key-existence check cannot see: `t` falls back to canonical, so
    // four keys with no French entry would satisfy every case above.
    setLanguageSource(() => "fr-FR");
    for (const f of ["rvt", "rfa", "skp", "3dm"] as const) {
      expect(refusal(f), `${f} is untranslated`).toMatch(/[éèêàç]/);
    }
  });

  /**
   * ⚠⚠ **The guard that made the 2026-08-18 rewrite stick.** These strings are
   * shown to a user, and every one of them previously cited an internal
   * document — "(Build plan.md B10)", "against plan.md A11", "[OPEN] in
   * spec.md §13.2". Nothing caught that, because each individual assertion
   * above was happily matching on the leak.
   *
   * ⚠ Both halves, deliberately: a product name and an internal reference are
   * different mistakes, and a test for one would not have found the other.
   */
  test("⚠⚠ no refusal names another company's product or one of our documents", () => {
    for (const [format, message] of Object.entries(NO_CONVERTER)) {
      expect(message, `${format} names a third-party product`).not.toMatch(PRODUCT);
      expect(message, `${format} cites an internal document`).not.toMatch(OUR_DOCS);
    }
  });

  /**
   * ⚠⚠ **THE GUARD ABOVE READ `NO_CONVERTER` AND NOTHING ELSE, AND THE LEAK WAS
   * ONE LINE AWAY.** `describe()` runs for every format and its report is echoed
   * to the drafter by `echoReport` — the SAME surface, in the SAME command,
   * immediately BEFORE the refusal that was so carefully cleaned on 2026-08-18.
   * It was still naming the authoring application in front of `2024 model.` for
   * an RVT, and in front of `DWG` for a drawing.
   *
   * ⚠⚠ **The proof that this was a defect rather than a preference is that the
   * DOCS had already moved**: `amalgative-support/site/content/draft/files.md`
   * quotes "a 2024-format BIM model, worksharing enabled" as what Draft reports.
   * **The published documentation was describing output the app did not
   * produce**, and nothing compared the two. `PLAN.md` §7 O-h, settled
   * 2026-08-19.
   *
   * ⚠ Swept over `FORMAT_IDS` rather than a list written here, so a format added
   * later cannot arrive unchecked — which is exactly how `"3dm"` came to ship
   * a label naming the 3DM authoring application, with no exemption and a
   * clean audit.
   */
  test("⚠⚠ no format LABEL names another company's product, IN ANY LANGUAGE", () => {
    // ⚠⚠ **The language loop was added on 2026-08-26 and it closes a gap that
    // opened the same day.** `formatLabel` resolves through the catalogue now,
    // so this sweep used to check only whatever language happened to be
    // active — canonical, in a test — while a French entry naming the SKP
    // authoring application would have sailed past the very guard written to
    // stop the 3DM label naming its own. Migrating a string does not carry its
    // guard with it.
    expect(FORMAT_IDS.length).toBeGreaterThan(15);
    for (const tag of LANGUAGES.map((l) => l.tag)) {
      setLanguageSource(() => tag);
      for (const id of FORMAT_IDS) {
        expect(
          formatLabel(id),
          `${tag}: the label for ${id} names a third-party product`,
        ).not.toMatch(PRODUCT);
      }
    }
  });

  test("⚠⚠ no probe REPORT line names another company's product", () => {
    const lines = [
      ...rvtCases.flatMap(describeRvt),
      ...skpCases.flatMap(describeSkp),
      ...dwgCases.flatMap((h) => describeDwg(h, 4096)),
    ];
    // The vacuity guard: a report that produced nothing would pass every
    // assertion below it, which is the shape this repo has been bitten by.
    expect(lines.length).toBeGreaterThan(8);
    for (const line of lines) {
      expect(line, "a probe report line names a third-party product").not.toMatch(PRODUCT);
      expect(line, "a probe report line cites an internal document").not.toMatch(OUR_DOCS);
    }
  });

  /**
   * ⛔⛔ **Was "the no-converter message lists every route with its license".
   * REMOVED 2026-09-18 with the message it covered.**
   *
   * `noConverterMessage` named three third-party DWG converters and their
   * licences, and `readDwg` echoes that report as INFO **after a SUCCESSFUL native
   * import** — so a drafter whose drawing opened correctly read *"No DWG converter
   * was found"*. Reported from the app.
   *
   * ⚠ A test that pins wording is what makes removing wording feel risky, so it
   * goes with its subject rather than being loosened into something vaguer.
   */
});
