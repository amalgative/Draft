import { t } from "../../i18n/t";
import type { CommandContext, CommandDef } from "../types";
import { bus } from "../../ipc/bus";
import { draftHost } from "../../licensing/draftHost";
import {
  KOFI_URL,
  SUPPORT_EMAIL,
  githubIssueUrl,
  issueMailBody,
  issueMailSubject,
} from "../../licensing/core/host";
import { reportTextOf } from "../../licensing/core/text";
import { isOpenLicence } from "../../licensing/core/types";

/**
 * The Help menu, as COMMANDS — §11.1's rule, and `menu.ts`'s type leaves no
 * alternative: every menu item is a registry command id, so a Help menu built
 * from callbacks could not be represented at all.
 *
 * That rule pays off here rather than merely being obeyed. `ACKNOWLEDGEMENTS`
 * and `EULA` become typeable, bindable, and visible to anything driving Draft —
 * and the five that open no dialog (docs, report, feature, github, support) are
 * actions with ids rather than clicks that reach into React state.
 *
 * ⚠ The five mail/browser ones talk to `draftHost` directly and emit nothing:
 * there is no shell state to change, so asking the shell to do it would be
 * ceremony. The three that open a dialog ask, exactly as `settings.settings` does.
 * ⚠⚠ This paragraph once said THREE of the mail/browser group while listing four
 * of them one line below, and the second "three" — eula, about, acknowledgements —
 * was right all along. A counting word contradicting its own body, in the file
 * whose defect was that nobody re-read it. (Four became five on 2026-10-13 with
 * `help.github`; the list beside the number is what to re-read.)
 */

/**
 * Open something outside Draft, and SAY SO WHEN IT DOES NOT WORK.
 *
 * ⚠⚠ **These four commands used to echo success unconditionally over a failed
 * launch.** The vendored `openDocumentation` / `reportIssue` / `requestFeature` /
 * `supportDevelopment` helpers return `void` and discard the host's promise
 * (`licensing/ui/HelpDialogs.tsx:219`–`235`), so nothing could observe a failure
 * — and the command then printed *"Opening…"* regardless. Measured on
 * 2026-09-05 by running all 298 registered commands headless: **four unhandled
 * rejections underneath four success messages.**
 *
 * ⚠ **The date is load-bearing and the number is NOT to be bumped.** 298 is what
 * the registry held when the sweep ran, not a live figure — re-numbering it to
 * match today's registry would claim a measurement nobody took. A count that
 * records a MEASUREMENT gets a date; a count that records a live property gets
 * re-derived or replaced by the query that produces it. That is the loud-success-over-a-failure shape
 * `types.ts` already records at `ctx.modify`, and it is worse for a driver than
 * for a person: a drafter can at least see that no browser appeared.
 *
 * ⚠ **The success line moved to AFTER the await, and that is the whole fix.**
 * Echoing first is what made the message unfalsifiable.
 *
 * ⚠ **What a resolved promise actually means is "the OS accepted the request",
 * not "a browser is now showing the page".** No host can promise the second, so
 * this is the strongest signal available rather than the one we would want.
 *
 * ⚠⚠ **The ROOT fix is upstream and is deliberately not made here.**
 * `src/licensing/` is VENDORED from `amalgative-support/licence` — the same four
 * lines are at 216/220/228/232 there, and at 219/223/231/235 in Redline and in
 * Sequence, so all three products carry this. Draft cannot edit its copy. What
 * Draft owns is the awaiting; every PART of what is opened (the address, the
 * subject, the body, the URLs) is still the vendored module's own export, so a
 * bug report's wording cannot drift from upstream by way of this file.
 */
async function openOrSay(
  ctx: CommandContext,
  open: () => Promise<void>,
  said: string,
  failed: string,
): Promise<void> {
  try {
    await open();
  } catch {
    // ⚠ The error itself is not shown. It is a host/OS string a drafter cannot
    // act on, where the message it replaces names the two things they can do:
    // reach the destination by hand, or set a default handler.
    ctx.echo(failed, "error");
    return;
  }
  ctx.echo(said);
}

/** ⚠ Exported for its own test — nothing else calls it. */
export { openOrSay as openOrSayForTest };

export const eulaCommand: CommandDef = {
  id: "help.eula",
  title: "License",
  aliases: ["eula", "licence", "license", "agreement"],
  async run(ctx) {
    bus.emit("help:open", { kind: "eula" });
    // ⚠ An open product's dialog shows its licence, and there is no acceptance or date to speak of.
    ctx.echo(isOpenLicence(draftHost.eula) ? t("help.echo.license") : t("help.echo.agreement"));
  },
};

export const aboutCommand: CommandDef = {
  id: "help.about",
  title: `About ${draftHost.build.product}`,
  // ⚠ NOT "version": `version.mark` owns that alias, and the registry's
  // no-duplicate-alias invariant caught the collision. A drafter typing VERSION
  // means the document's version history, not the build number.
  aliases: ["about", "buildinfo"],
  async run(ctx) {
    bus.emit("help:open", { kind: "about" });
    // ⚠ Echoed as well as shown: with no licence key issued in beta, this string
    // is the only thing identifying a build, and the command line is where a
    // drafter can select and copy it without opening anything.
    ctx.echo(draftHost.build.full);
  },
};

export const acknowledgementsCommand: CommandDef = {
  id: "help.acknowledgements",
  title: "Acknowledgements",
  aliases: ["acknowledgements", "acknowledgments", "notices", "credits", "thirdparty"],
  async run(ctx) {
    bus.emit("help:open", { kind: "acknowledgements" });
    ctx.echo(t("help.echo.acknowledgements"));
  },
};

export const documentationCommand: CommandDef = {
  id: "help.docs",
  title: "Documentation…",
  aliases: ["docs", "documentation", "manual", "guide"],
  async run(ctx) {
    await openOrSay(
      ctx,
      () => draftHost.openExternal(draftHost.docsUrl),
      t("help.echo.openingDocs"),
      t("help.refuse.couldNotOpenBrowser", { url: draftHost.docsUrl }),
    );
  },
};

export const reportIssueCommand: CommandDef = {
  id: "help.report",
  title: "Report an Issue…",
  aliases: ["report", "bug", "issue"],
  async run(ctx) {
    await openOrSay(
      ctx,
      () =>
        draftHost.openMail(
          SUPPORT_EMAIL,
          issueMailSubject(draftHost.build, "Issue"),
          // ⚠ The licence goes in so an OPEN build's report says nothing about expiry (§6.5).
          issueMailBody(draftHost.build, "Issue", draftHost.eula),
        ),
      // ⚠ Says what was prefilled. A tester who deletes the diagnostics block has
      // sent a report nobody can place, and the only defence is telling them what
      // it is for before they do.
      t("help.echo.openingMailWithBuild"),
      t("help.refuse.couldNotOpenMail", { address: SUPPORT_EMAIL }),
    );
  },
};

export const requestFeatureCommand: CommandDef = {
  id: "help.feature",
  title: "Request a Feature…",
  aliases: ["feature", "request", "suggest"],
  async run(ctx) {
    await openOrSay(
      ctx,
      () =>
        draftHost.openMail(
          SUPPORT_EMAIL,
          issueMailSubject(draftHost.build, "Feature request"),
          issueMailBody(draftHost.build, "Feature request", draftHost.eula),
        ),
      t("help.echo.openingMail"),
      t("help.refuse.couldNotOpenMail", { address: SUPPORT_EMAIL }),
    );
  },
};

/**
 * Help ▸ Open an Issue on GitHub… (ruled 2026-10-13: beside Report an Issue…, and About keeps
 * its button too). The vendored module's `openIssueOnGitHub(host)` behaviour, AWAITED.
 *
 * ⚠⚠ **Why not call `openIssueOnGitHub` itself.** It is two lines — `githubIssueUrl(build, eula)`,
 * then `void host.openExternal(url)` — and the `void` is the defect `openOrSay` exists to undo:
 * the success line would print over a browser that never opened. So this is the same two lines
 * with the promise kept, as `help.report` keeps `reportIssue`'s. The URL — repository, title,
 * the PUBLIC line at the top of the body, the diagnostics — is still the module's own export,
 * and `helpGitHub.test.ts` pins this command to open exactly what `openIssueOnGitHub(draftHost)`
 * opens.
 *
 * ⚠ **The public warning is the module's own `ReportText.githubIsPublic`**, echoed after the
 * success line: the sentence About shows beside its button, in the language About shows it in
 * (`ui/licenseText.ts` pins the module's words to a reviewed language). The module asks for it
 * "beside wherever this is offered", and a typed GITHUB is offered on the command line.
 *
 * ⚠ **A build with no public repository REFUSES** rather than doing nothing. The menu item is
 * absent there (`menu.ts` lays the report items out from the module's `reportItems`), but a
 * command is typeable in every build whatever the menu shows, and the vendored function's
 * silent no-op would leave a drafter who typed GITHUB with no answer at all.
 */
export const openIssueOnGitHubCommand: CommandDef = {
  id: "help.github",
  title: "Open an Issue on GitHub…",
  // ⚠ One alias, its own name, as REPORT is Report an Issue…'s. No two-letter code: none is
  // conventional, and Help's other short names (`bug`, `donate`) are words, not codes.
  aliases: ["github"],
  async run(ctx) {
    const url = githubIssueUrl(draftHost.build, draftHost.eula);
    if (url === null) {
      ctx.echo(t("help.refuse.noPublicRepo", { command: t("menuItem.help.report") }), "error");
      return;
    }
    let opened = false;
    await openOrSay(
      ctx,
      async () => {
        await draftHost.openExternal(url);
        opened = true;
      },
      t("help.echo.openingGitHub"),
      // ⚠ The bare /issues/new, not the prefilled URL: a drafter copying it by hand needs the page,
      // and the prefilled one is several hundred characters of encoded diagnostics.
      t("help.refuse.couldNotOpenBrowser", { url: `${draftHost.eula.publicRepo}/issues/new` }),
    );
    if (opened) ctx.echo(reportTextOf(draftHost).githubIsPublic);
  },
};

export const supportCommand: CommandDef = {
  id: "help.support",
  title: "Support Development…",
  // ⛔ The donation service's own name is NOT an alias (decided 2026-10-13): another company's
  // product name is replaced everywhere. SUPPORT stays the typed command; the link is
  // unchanged (`KOFI_URL` is the vendored module's export name, and the module is not edited
  // here). `helpSupportAliases.test.ts` asserts the name is gone from typing, from the
  // autocomplete and from the menu's shorthand. ⚠ With it gone, the menu's shorthand column
  // reads DONATE: `shorthandAlias` shows the shortest alias shorter than the canonical name.
  aliases: ["support", "donate"],
  async run(ctx) {
    await openOrSay(
      ctx,
      () => draftHost.openExternal(KOFI_URL),
      // ⚠ The agreement says this and so does the donation page; saying it here too is
      // deliberate. A contribution buys nothing, and a drafter should meet that
      // sentence before they open their wallet rather than after.
      t("help.echo.openingDonationPage"),
      t("help.refuse.couldNotOpenBrowser", { url: KOFI_URL }),
    );
  },
};

export const shortcutsCommand: CommandDef = {
  id: "help.shortcuts",
  title: "Keyboard & Trackpad Shortcuts",
  aliases: ["shortcuts", "keys", "cheatsheet"],
  async run() {
    bus.emit("ui:shortcuts", { open: true });
  },
};

export const helpCommands = [
  documentationCommand,
  eulaCommand,
  aboutCommand,
  acknowledgementsCommand,
  shortcutsCommand,
  reportIssueCommand,
  requestFeatureCommand,
  openIssueOnGitHubCommand,
  supportCommand,
];
