import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { draftHost } from "../../licensing/draftHost";
import { KOFI_URL } from "../../licensing/core/host";
import { supportCommand } from "./helpCommands";
import { registry } from "../registry";
import { submitLine } from "../submitLine";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { logLines, resetLog } from "../../state/commandLog";
import { menuBar, shorthandOf } from "../../ui/menu";
import { resetLanguageSource, setLanguageSource, t } from "../../i18n/t";

/**
 * ⛔ **Help ▸ Support Development… answers to SUPPORT and DONATE, and NOT to the donation
 * service's own name** (decided 2026-10-13). That name was the company's, and the rule for other
 * companies' product names is "replace everywhere". The link is unchanged.
 *
 * ⚠ Asked through every door a typed name reaches: the registry's `resolve`, the idle command
 * line (`submitLine`, which is what a drafter's Enter and a macro replay both use), the
 * autocomplete (`search`, whose first result Enter runs — so a prefix match would run Support
 * by another route), and the Help menu's shorthand column, which read "SUPPORT · KOFI".
 */

const DROPPED = "kofi";

function harness(): CommandSession {
  return new CommandSession(new Drawing("d", "D"), {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
}

const lastText = (): string => logLines()[logLines().length - 1]?.text ?? "";
const lastKind = (): string => logLines()[logLines().length - 1]?.kind ?? "";

beforeEach(() => resetLog());
afterEach(() => {
  resetLanguageSource();
  vi.restoreAllMocks();
});

describe("⛔ the donation service's name is not a command", () => {
  it("⛔ Support Development… declares SUPPORT and DONATE, and nothing else", () => {
    expect(supportCommand.aliases).toEqual(["support", "donate"]);
  });

  it("⛔ the registry resolves it to nothing, in any case", () => {
    expect(registry.resolve(DROPPED)).toBeUndefined();
    expect(registry.resolve(DROPPED.toUpperCase())).toBeUndefined();
  });

  it("⛔ no registered command carries it, so no other command picked it up either", () => {
    const owners = registry.all().filter((d) => d.aliases.some((a) => a.toLowerCase() === DROPPED));
    expect(owners.map((d) => d.id)).toEqual([]);
  });

  it("⛔ the autocomplete offers nothing for it, so Enter cannot run Support by a prefix", () => {
    expect(registry.search(DROPPED).map((d) => d.id)).toEqual([]);
  });

  it("⛔ typed at the idle command line it is an UNKNOWN COMMAND", () => {
    setLanguageSource(() => "en-US");
    const opened = vi.spyOn(draftHost, "openExternal").mockImplementation(async () => {});
    const session = harness();
    expect(session.isBusy, "the session is busy — the idle branch is unreachable").toBe(false);
    submitLine(session, "KOFI");
    expect(lastKind()).toBe("error");
    expect(lastText()).toBe(t("commandLine.refuse.unknownCommand", { command: "KOFI" }));
    expect(opened).not.toHaveBeenCalled();
    session.dispose();
  });

  it("⛔ the Help menu's shorthand for Support Development… is not it", () => {
    setLanguageSource(() => "en-US");
    const help = menuBar().find((m) => m.title === "Help");
    const item = help?.items.find((i) => i.command === "help.support");
    expect(item, "Support Development… is not in the Help menu").toBeDefined();
    // ⚠ Derived, not authored: `shorthandAlias` shows the shortest alias shorter than the
    // canonical `support`, which with the company name gone is `donate`.
    expect(shorthandOf(item!)).toBe("DONATE");
  });
});

describe("⛔ SUPPORT still works, and still opens the same page", () => {
  it("SUPPORT and DONATE resolve to Support Development…", () => {
    expect(registry.resolve("SUPPORT")?.id).toBe("help.support");
    expect(registry.resolve("donate")?.id).toBe("help.support");
  });

  it("⛔ typed at the idle command line, SUPPORT opens the donation page the module names", async () => {
    setLanguageSource(() => "en-US");
    const opened: string[] = [];
    vi.spyOn(draftHost, "openExternal").mockImplementation(async (url: string) => {
      opened.push(url);
    });
    const session = harness();
    submitLine(session, "SUPPORT");
    await vi.waitFor(() => expect(opened).toEqual([KOFI_URL]));
    expect(logLines().some((l) => l.text === t("commandLine.refuse.unknownCommand", { command: "SUPPORT" }))).toBe(
      false,
    );
    session.dispose();
  });
});
