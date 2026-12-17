// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CATALOG } from "./catalog";
import { toCsv } from "./exchange";
import { resetLanguageSource, setLanguageSource, t, tPlural } from "./t";
import {
  clearCustomOverlay,
  customOverlaySummary,
  importCustomOverlayText,
} from "./customOverlay";

describe("customOverlay & CLDR plural overlay lookup", () => {
  beforeEach(() => {
    localStorage.clear();
    clearCustomOverlay("fr-FR");
    clearCustomOverlay("en-US");
    resetLanguageSource();
  });

  afterEach(() => {
    clearCustomOverlay("fr-FR");
    clearCustomOverlay("en-US");
    localStorage.clear();
    resetLanguageSource();
  });

  it("imports a CSV language pack, applies it to t(), persists, and clears cleanly", () => {
    const csv = toCsv([
      {
        key: "snap.center.label",
        english: CATALOG["snap.center.label"],
        translation: "Custom Centre",
      },
    ]);
    const res = importCustomOverlayText("fr-FR", csv);
    expect(res.problems).toEqual([]);
    expect(res.acceptedCount).toBe(1);
    expect(customOverlaySummary("fr-FR").count).toBe(1);

    setLanguageSource(() => "fr-FR");
    expect(t("snap.center.label")).toBe("Custom Centre");

    expect(clearCustomOverlay("fr-FR")).toBe(true);
    expect(customOverlaySummary("fr-FR").count).toBe(0);
    expect(t("snap.center.label")).not.toBe("Custom Centre");
  });

  it("imports a JSON overlay and rejects invalid placeholder mismatches", () => {
    const bad = JSON.stringify({ "views.defaultName": "Vue sans placeholder" });
    const badRes = importCustomOverlayText("en-US", bad);
    expect(badRes.problems.length).toBeGreaterThan(0);

    const good = JSON.stringify({ "views.defaultName": "Vista #{n}" });
    const goodRes = importCustomOverlayText("en-US", good);
    expect(goodRes.problems).toEqual([]);
    expect(goodRes.acceptedCount).toBe(1);
    setLanguageSource(() => "en-US");
    expect(t("views.defaultName", { n: 4 })).toBe("Vista #4");
  });

  it("resolves CLDR .other/.one safely via tPlural even with custom overlays", () => {
    const json = JSON.stringify({
      "langPack.echo.statusActive.one": "Custom active: {count} key for {language}.",
      "langPack.echo.statusActive.other": "Custom active: {count} keys for {language}.",
    });
    const res = importCustomOverlayText("en-US", json);
    expect(res.problems).toEqual([]);
    expect(tPlural("langPack.echo.statusActive", 1, { language: "English" })).toBe(
      "Custom active: 1 key for English.",
    );
    expect(tPlural("langPack.echo.statusActive", 3, { language: "English" })).toBe(
      "Custom active: 3 keys for English.",
    );
  });
});
