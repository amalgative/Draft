import { describe, expect, it } from "vitest";
import { effectiveLanguage, languageMeta, OFFERED_LANGUAGES } from "./localeMeta";
import { resolveUnitSystem } from "../engine/units/unitSystem";

describe("RTL & script metadata (ar-SA)", () => {
  it("exposes ar-SA with RTL direction, Arabic script, and offered status", () => {
    const meta = languageMeta("ar-SA");
    expect(meta.dir).toBe("rtl");
    expect(meta.script).toBe("arabic");
    expect(meta.endonym).toBe("العربية");
    expect(effectiveLanguage("ar-SA")).toBe("ar-SA");
    expect(OFFERED_LANGUAGES.some((l) => l.tag === "ar-SA")).toBe(true);
    expect(resolveUnitSystem("ar-SA", "auto")).toBe("metric");
  });
});

describe("RTL & script metadata (he-IL, hi-IN, and 0.9.7 locales)", () => {
  it("exposes he-IL with RTL direction, Hebrew script, and offered status", () => {
    const meta = languageMeta("he-IL");
    expect(meta.dir).toBe("rtl");
    expect(meta.script).toBe("hebrew");
    expect(meta.endonym).toBe("עברית");
    expect(effectiveLanguage("he-IL")).toBe("he-IL");
    expect(OFFERED_LANGUAGES.some((l) => l.tag === "he-IL")).toBe(true);
    expect(resolveUnitSystem("he-IL", "auto")).toBe("metric");
  });

  it("exposes hi-IN with Devanagari script and auto-metric units", () => {
    const meta = languageMeta("hi-IN");
    expect(meta.dir ?? "ltr").toBe("ltr");
    expect(meta.script).toBe("devanagari");
    expect(meta.endonym).toBe("हिन्दी");
    expect(effectiveLanguage("hi-IN")).toBe("hi-IN");
    expect(OFFERED_LANGUAGES.some((l) => l.tag === "hi-IN")).toBe(true);
    expect(resolveUnitSystem("hi-IN", "auto")).toBe("metric");
  });

  it("offers all 9 added Redline-parity locales with auto-metric units", () => {
    for (const tag of [
      "zh-TW",
      "pl-PL",
      "sv-SE",
      "nb-NO",
      "da-DK",
      "tr-TR",
      "vi-VN",
      "hi-IN",
      "he-IL",
    ] as const) {
      expect(effectiveLanguage(tag), tag).toBe(tag);
      expect(OFFERED_LANGUAGES.some((l) => l.tag === tag), tag).toBe(true);
      expect(resolveUnitSystem(tag, "auto"), tag).toBe("metric");
    }
  });
});
