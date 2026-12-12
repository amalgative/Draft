import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readdirSync, readFileSync } from "node:fs";
import {
  DEFAULT_LANGUAGE,
  LANGUAGES,
  OFFERED_LANGUAGES,
  effectiveLanguage,
  type LanguageDef,
} from "./locales";

/**
 * ⚠⚠⚠ **A LANGUAGE CHOOSER MUST BE ABLE TO DISPLAY ITS OWN CURRENT VALUE.**
 *
 * A chooser over `OFFERED_LANGUAGES` lists only the languages we ship. The
 * STORED tag is not confined to that set — `offered` is a flag on a language
 * that already exists, so withdrawing one (incomplete, unreviewed, renamed)
 * leaves it in `settings.json` while removing it from the list. The stored tag
 * then matches no option, and `Select` renders its fallback:
 *
 * ```tsx
 * {buttonLabel ?? selected?.label ?? placeholder}   // Select.tsx
 * ```
 *
 * ⚠ That default was **`"Select…"`** — English, and shown at the exact moment
 * the app is speaking something else. It is an em dash since 2026-08-28, so the
 * failure is no longer in the wrong LANGUAGE; it is still a chooser unable to
 * name its own value, which is what this guard is about.
 *
 * ## ⚠⚠ This is not hypothetical, and it has now happened TWICE
 *
 * | where | when | how it was found |
 * |---|---|---|
 * | `SettingsPanel`'s chooser | 2026-08-28 | DRIVING — the French probe left `fr-FR` stored, `offered` went back to `false`, and the control read *"Select…"* |
 * | `GateLanguage` | 2026-08-28 | READING — the fix above was never carried to the gate, which was written the same day |
 *
 * ⛔⛔ **The gate is the worse of the two.** `LicenseGate` wraps the whole
 * application, so this is the ONLY language control reachable before a legal
 * agreement is accepted. Its whole reason for existing is a reader who does not
 * read English; the failure put English on it, for that reader, on that screen.
 *
 * ## ⚠ Why `effectiveLanguage` is the whole fix
 *
 * It is already the function that answers *what is the app actually speaking*,
 * and `en-US` can never be unoffered, so its result is always in the list. The
 * chooser then shows WHAT IS IN USE rather than what is recorded — and the
 * stored value is deliberately left alone, so a withdrawn language that comes
 * back brings the drafter's choice with it.
 *
 * ⚠ `SettingsPanel` reaches the same place by a different road
 * (`options.includes(v) ? v : options[0]`) because it is generic over every
 * choice row and knows nothing about languages. **That is why the source guard
 * below names what it CAN see and this comment names what it cannot.**
 */

const walk = (dir: URL, base = ""): { path: string; text: string }[] =>
  (readdirSync(dir, { withFileTypes: true }) as { name: string; isDirectory(): boolean }[]).flatMap(
    (e) =>
      e.isDirectory()
        ? walk(new URL(`${e.name}/`, dir), `${base}${e.name}/`)
        : e.name.endsWith(".tsx") && !e.name.includes(".test.")
          ? [
              {
                path: `ui/${base}${e.name}`,
                text: readFileSync(new URL(e.name, dir), "utf8") as string,
              },
            ]
          : [],
  );

/**
 * The text of one `<Select …>` opening tag, brace-aware so a `{…}` prop holding
 * a `>` (an arrow function, a comparison) cannot end the tag early.
 */
function selectTags(src: string): string[] {
  const out: string[] = [];
  for (let i = src.indexOf("<Select"); i >= 0; i = src.indexOf("<Select", i + 1)) {
    let depth = 0;
    for (let j = i; j < src.length; j++) {
      const c = src[j];
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) {
        out.push(src.slice(i, j + 1));
        break;
      }
    }
  }
  return out;
}

/** Every `<Select>` in `src/ui/` whose options are built from the offered list. */
const languageChoosers = (): { path: string; tag: string }[] =>
  walk(new URL("../ui/", import.meta.url)).flatMap((f) =>
    selectTags(f.text)
      .filter((tag) => tag.includes("OFFERED_LANGUAGES"))
      .map((tag) => ({ path: f.path, tag })),
  );

describe("⚠⚠ a language chooser can always display its own value", () => {
  it("⚠ the scan really finds the choosers — this guard is not vacuous", () => {
    const found = languageChoosers();
    expect(
      found.map((f) => f.path),
      "no <Select> over OFFERED_LANGUAGES found — the scan or the shape has changed",
    ).toContain("ui/GateLanguage.tsx");
  });

  it("⚠ the tag reader stops at the TAG, not at the first `>` inside a prop", () => {
    // `onChange` below holds a `=>`; a naive reader would cut the tag there and
    // never see `value=`. This is the shortcut this guard is built on, proven.
    const tags = selectTags(
      '<Select value={x} onChange={(v: string) => set(v)} options={OFFERED_LANGUAGES} />',
    );
    expect(tags).toHaveLength(1);
    expect(tags[0]).toContain("options={OFFERED_LANGUAGES}");
  });

  it("⛔ every one of them routes its value through `effectiveLanguage`", () => {
    const raw = languageChoosers().filter((f) => !f.tag.includes("effectiveLanguage("));
    expect(
      raw.map((f) => f.path),
      "this chooser shows the STORED tag; a withdrawn language leaves it unable to name its own value",
    ).toEqual([]);
  });

  it("⛔ and the reason that is sufficient — the result is always in the list", () => {
    const offered = OFFERED_LANGUAGES.map((l) => l.tag);
    const stored = [
      ...LANGUAGES.map((l) => l.tag), // including any that are NOT offered
      "xx-XX", // a tag from a newer build, or a hand-edited file
      "",
    ];
    const stranded = stored.filter((s) => !offered.includes(effectiveLanguage(s)));
    expect(stranded, "these stored tags would strand the chooser").toEqual([]);
  });

  /**
   * ⚠⚠⚠ **THIS CASE'S SUBJECT SHIPPED, AND THAT IS NOT THE SAME AS THE DEFECT
   * BEING FIXED.**
   *
   * It read the real `LANGUAGES` for a member with `offered: false`, and
   * asserted such a member existed so the case could not pass vacuously. On
   * 2026-08-28 French was offered — the only one — and this failed its OWN
   * vacuity check. **Correctly**: the check was doing its job.
   *
   * ⚠ The rule it guards has not gone anywhere. A stored tag can still be one
   * the chooser cannot list — a language withdrawn, renamed, or shipped and
   * pulled — and `GateLanguage` still has to route through `effectiveLanguage`
   * or it renders a control that cannot display its own value. So the case is
   * pointed at a SYNTHETIC unoffered language instead of deleted with its
   * example.
   *
   * ⚠⚠ A tag that is not in `LANGUAGES` at all is the other half, and it needs
   * no fixture — a settings file from a newer build, or a hand-edited one.
   */
  it("⚠⚠ and the defect is REAL — an unlistable tag matches no option", () => {
    // The condition itself, not a proxy for it: this is what `Select` computes
    // (`options.findIndex((o) => o.value === value)`) before falling back.
    const HELD_BACK: LanguageDef = {
      tag: "en-GB",
      endonym: "Synthetic",
      offered: false,
      overlay: {},
    };
    expect(
      effectiveLanguage(HELD_BACK.tag, [HELD_BACK]),
      "a held-back language was displayed rather than fallen back from",
    ).toBe(DEFAULT_LANGUAGE);

    // ⚠ And a tag the build has never heard of — no fixture needed, and it is
    // the case that survives every language being offered.
    expect(OFFERED_LANGUAGES.findIndex((l) => l.tag === ("xx-XX" as never))).toBe(-1);
    expect(effectiveLanguage("xx-XX"), "and this is what must be shown instead").toBe(
      DEFAULT_LANGUAGE,
    );
  });
});
