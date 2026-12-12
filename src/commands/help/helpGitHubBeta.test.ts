import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * ⛔ **A BETA build's Help menu has no Open an Issue on GitHub…** — the whole menu bar, built over
 * a beta agreement compiled in where Draft's open licence is. Draft's beta records never named a
 * public repository, and About shows no GitHub button without one; the menu follows the same test.
 *
 * ⚠ `vi.mock` replaces the compiled-in document for THIS FILE only, so the rest of the suite still
 * runs over the real open licence (`helpGitHub.test.ts`, `openSource.test.tsx`).
 */
vi.mock("../../licensing/eula", () => ({
  EULA: {
    id: "amalgative-draft-beta-2026-08",
    product: "Amalgative Draft",
    version: "2026-09-14",
    effectiveDate: "2026-09-14",
    effectiveMs: 1789344000000,
    sha256: "0",
    markdown: "# BETA TEST LICENSE AGREEMENT\n",
  },
}));

const { draftHost } = await import("../../licensing/draftHost");
const { menuBar } = await import("../../ui/menu");
const { openIssueOnGitHubCommand } = await import("./helpCommands");
const { isOpenLicence } = await import("../../licensing/core/types");
const { t } = await import("../../i18n/t");

afterEach(() => vi.restoreAllMocks());

describe("⛔ beta: no GitHub item, and GITHUB typed says why", () => {
  it("⚠ the instrument: the host really is carrying a beta agreement here", () => {
    expect(isOpenLicence(draftHost.eula)).toBe(false);
    expect(draftHost.eula.publicRepo).toBeUndefined();
  });

  it("⛔ the Help menu has no Open an Issue on GitHub…, and keeps the two emails", () => {
    const help = menuBar().find((m) => m.title === "Help");
    expect(help, "no Help menu").toBeDefined();
    const ids = help!.items.map((i) => i.command);
    expect(ids, "a beta build's Help menu offers a public tracker").not.toContain("help.github");
    // ⚠ The control: the group is there — it is the GitHub item alone that is missing.
    expect(ids).toContain("help.report");
    expect(ids).toContain("help.feature");
  });

  it("⛔ typed anyway, it refuses, names Report an Issue…, and opens nothing", async () => {
    const open = vi.spyOn(draftHost, "openExternal").mockResolvedValue(undefined);
    const said: { text: string; kind: string }[] = [];
    await openIssueOnGitHubCommand.run({
      echo: (text: string, kind = "info") => said.push({ text, kind }),
    } as never);
    expect(open).not.toHaveBeenCalled();
    expect(said).toEqual([
      { text: t("help.refuse.noPublicRepo", { command: t("menuItem.help.report") }), kind: "error" },
    ]);
    expect(said[0]!.text).toContain("Report an Issue…");
  });
});
