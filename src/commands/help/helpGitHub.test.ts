import { afterEach, describe, expect, it, vi } from "vitest";
import { draftHost } from "../../licensing/draftHost";
import { openIssueOnGitHub } from "../../licensing/ui/HelpDialogs";
import { reportTextOf } from "../../licensing/core/text";
import type { Eula } from "../../licensing/core/types";
import { openIssueOnGitHubCommand } from "./helpCommands";
import { registry } from "../registry";
import { labelOf, menuBar, reportMenuItems } from "../../ui/menu";
import { resetLanguageSource, setLanguageSource, t } from "../../i18n/t";
import { LANGUAGES } from "../../i18n/locales";
import { CATALOG } from "../../i18n/catalog";
import type { CommandContext } from "../types";

/**
 * ⛔ **Help ▸ Open an Issue on GitHub…** (ruled 2026-10-13): beside Report an Issue…, opening
 * the vendored module's pre-filled new issue in Draft's public repository, and absent from any
 * build whose licence record names no public repository. About keeps its own button
 * (`openSource.test.tsx`); this file asks about the MENU and the COMMAND.
 *
 * ⚠ The beta half — a whole menu bar built over a beta agreement — is `helpGitHubBeta.test.ts`,
 * because it mocks the compiled-in document and a mock is per file.
 */

afterEach(() => {
  resetLanguageSource();
  vi.restoreAllMocks();
});

const helpMenu = () => {
  const help = menuBar().find((m) => m.title === "Help");
  expect(help, "no Help menu").toBeDefined();
  return help!;
};

function fakeCtx(): { ctx: CommandContext; said: { text: string; kind: string }[] } {
  const said: { text: string; kind: string }[] = [];
  const ctx = {
    echo: (text: string, kind: "info" | "error" = "info") => said.push({ text, kind }),
  } as unknown as CommandContext;
  return { ctx, said };
}

/** Every URL `draftHost.openExternal` is asked for, without opening anything. */
function captureOpens(): string[] {
  const opened: string[] = [];
  vi.spyOn(draftHost, "openExternal").mockImplementation(async (url: string) => {
    opened.push(url);
  });
  return opened;
}

describe("⛔ the Help menu offers Open an Issue on GitHub…", () => {
  it("⚠ the compiled-in record names Draft's public repository — every case below depends on it", () => {
    expect(draftHost.eula.publicRepo).toBe("https://github.com/amalgative/Draft");
  });

  it("⛔ it is in the Help menu, straight after the two emails, in the module's order", () => {
    setLanguageSource(() => "en-US");
    const ids = helpMenu().items.map((i) => i.command);
    const at = ids.indexOf("help.github");
    expect(at, "Help ▸ Open an Issue on GitHub… is missing").toBeGreaterThan(-1);
    expect(ids.slice(at - 2, at + 1)).toEqual(["help.report", "help.feature", "help.github"]);
    expect(labelOf(helpMenu().items[at]!)).toBe("Open an Issue on GitHub…");
  });

  it("⚠ the group's separator is still on Report an Issue…, not on the new item", () => {
    const items = helpMenu().items;
    expect(items.find((i) => i.command === "help.report")?.separatorBefore).toBe(true);
    expect(items.find((i) => i.command === "help.feature")?.separatorBefore).toBeUndefined();
    expect(items.find((i) => i.command === "help.github")?.separatorBefore).toBeUndefined();
  });

  it("⛔ it is a registered command, typed as GITHUB", () => {
    expect(registry.get("help.github")).toBe(openIssueOnGitHubCommand);
    expect(openIssueOnGitHubCommand.aliases).toEqual(["github"]);
  });
});

describe("⛔ the command opens what the module's openIssueOnGitHub opens", () => {
  it("⛔ the SAME URL as the vendored openIssueOnGitHub(draftHost), to Draft's tracker", async () => {
    const opened = captureOpens();
    openIssueOnGitHub(draftHost);
    await openIssueOnGitHubCommand.run(fakeCtx().ctx);
    expect(opened, "one open from the module, one from the command").toHaveLength(2);
    expect(opened[1], "the command opened something other than the module's issue").toBe(opened[0]);
    expect(opened[1]).toMatch(/^https:\/\/github\.com\/amalgative\/Draft\/issues\/new\?/);
    // ⚠ The module's prefill rode along: the public line, and the build that sent it.
    const q = new URL(opened[1]!).searchParams;
    expect(q.get("body")).toContain("This issue will be PUBLIC");
    expect(q.get("body")).toContain(draftHost.build.full);
    expect(q.get("body"), "an open build's issue speaks of expiry").not.toMatch(/expires/);
  });

  it("⛔ it says it is opening, and then the module's own public warning", async () => {
    setLanguageSource(() => "en-US");
    captureOpens();
    const { ctx, said } = fakeCtx();
    await openIssueOnGitHubCommand.run(ctx);
    expect(said).toEqual([
      { text: t("help.echo.openingGitHub"), kind: "info" },
      { text: reportTextOf(draftHost).githubIsPublic, kind: "info" },
    ]);
    expect(said[1]!.text, "the warning is not the public one About shows").toContain("GitHub issues are public");
  });

  it("⚠⚠ a browser that did not open is SAID, with the bare page, and no success or warning", async () => {
    vi.spyOn(draftHost, "openExternal").mockRejectedValue(new Error("no handler"));
    const { ctx, said } = fakeCtx();
    await openIssueOnGitHubCommand.run(ctx);
    expect(said).toEqual([
      {
        text: t("help.refuse.couldNotOpenBrowser", { url: "https://github.com/amalgative/Draft/issues/new" }),
        kind: "error",
      },
    ]);
  });
});

/**
 * ⛔ **Beta, or no public repository → no item.** The layout is the module's `reportItems`, which
 * is the same test About's button passes (`eula.publicRepo`), so these are the records About would
 * show no button for.
 */
describe("⛔ no public repository, no GitHub item", () => {
  const BASE = {
    id: "x",
    product: "Amalgative Draft",
    version: "2026-09-14",
    effectiveDate: "2026-09-14",
    effectiveMs: 0,
    sha256: "0",
    markdown: "",
  };
  const BETA: Eula = { ...BASE };
  const OPEN_NO_REPO: Eula = { ...BASE, kind: "open", spdx: "Apache-2.0", name: "Apache License 2.0", copyright: "c" };
  const ids = (e: Eula) => reportMenuItems(e).map((i) => i.command);

  it("⛔ a beta agreement lays out the two emails it always had", () => {
    expect(ids(BETA)).toEqual(["help.report", "help.feature"]);
  });

  it("⛔ an open licence with no publicRepo does too", () => {
    expect(ids(OPEN_NO_REPO)).toEqual(["help.report", "help.feature"]);
  });

  it("⚠ the control: the same record with Draft's repository gains the item", () => {
    expect(ids({ ...OPEN_NO_REPO, publicRepo: "https://github.com/amalgative/Draft" })).toEqual([
      "help.report",
      "help.feature",
      "help.github",
    ]);
    // ⚠ And the live record lays out exactly what the live menu shows — the menu calls this.
    expect(ids(draftHost.eula)).toEqual(["help.report", "help.feature", "help.github"]);
  });

  it("⚠ the group keeps its separator on its first item, whichever items it has", () => {
    expect(reportMenuItems(BETA).map((i) => i.separatorBefore === true)).toEqual([true, false]);
  });
});

describe("⛔ every UI language names the item", () => {
  const KEYS = ["menuItem.help.github", "cmd.help.github.title", "help.echo.openingGitHub", "help.refuse.noPublicRepo"] as const;

  it("⚠ the four keys are in the catalogue", () => {
    for (const k of KEYS) expect(CATALOG[k], k).toBeTruthy();
  });

  for (const lang of LANGUAGES) {
    if (lang.tag === "en-US" || lang.tag === "en-GB") continue;
    it(`${lang.tag} translates all four, and keeps {command}`, () => {
      const overlay = lang.overlay as Record<string, string | undefined>;
      for (const k of KEYS) {
        expect(overlay[k], `${lang.tag} has no ${k}`).toBeTruthy();
        expect(overlay[k], `${lang.tag}'s ${k} is the English`).not.toBe(CATALOG[k]);
      }
      expect(overlay["help.refuse.noPublicRepo"]).toContain("{command}");
      expect(overlay["menuItem.help.github"]).toContain("GitHub");
    });
  }

  /**
   * ⚠⚠ Two key families for one item: the menu's, and the module's About button
   * (`license.report.openIssueOnGitHub`). In every language the module's words are SHOWN in —
   * the reviewed ones — they must be the same words, or the menu and About name the item twice.
   */
  for (const tag of ["en-US", "en-GB", "fr-FR"] as const) {
    it(`${tag}: the menu item and About's button say the same thing`, () => {
      setLanguageSource(() => tag);
      expect(t("menuItem.help.github")).toBe(t("license.report.openIssueOnGitHub"));
      expect(t("menuItem.help.github")).toBe(reportTextOf(draftHost).openIssueOnGitHub);
    });
  }

  it("⚠ the instrument: French really is a different string", () => {
    setLanguageSource(() => "fr-FR");
    expect(t("menuItem.help.github")).toBe("Ouvrir un ticket sur GitHub…");
  });
});
