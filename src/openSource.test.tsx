// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { HelpDialog } from "./licensing/ui/HelpDialogs";
import { draftHost } from "./licensing/draftHost";
import { firstRunSteps } from "./licensing/core/gate";
import { EMPTY_STATE, isOpenLicence } from "./licensing/core/types";
import { EXPIRES_AT_MS, VERSION } from "./version";
import { eulaCommand, reportIssueCommand, requestFeatureCommand } from "./commands/help/helpCommands";
import { labelOf, menuBar } from "./ui/menu";
import { resetLanguageSource, setLanguageSource, t } from "./i18n/t";
import type { LanguageTag } from "./i18n/locales";

/**
 * ⛔ **Draft is OPEN SOURCE from 0.6.6** (ruled 2026-10-10): Apache-2.0, with no licence screen at
 * start-up, and a build that never expires. The mode is the vendored module's, chosen by the
 * compiled-in document (`src/licensing/eula.ts`, generated from Draft's record in
 * amalgative-support's `licence/eula/products.json`); what this file asks is what a DRAFTER sees
 * through Draft's own host, menus and commands — the module's own tests cannot see those.
 *
 * ⚠ The first-render half (no overlay, `license.json` never read) is driven in
 * `ui/eulaSaveChooserStacking.test.ts` beside the gate it used to drive.
 */

let root: Root | null = null;
let container: HTMLDivElement | null = null;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  document.body.innerHTML = "";
  root = null;
  container = null;
  resetLanguageSource();
  vi.restoreAllMocks();
});

async function flush() {
  await act(async () => {
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
  });
}

async function about(lang: LanguageTag = "en-US"): Promise<HTMLElement> {
  setLanguageSource(() => lang);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(h(HelpDialog, { kind: "about", host: draftHost, onClose: () => {} })));
  await flush();
  const dlg = document.querySelector<HTMLElement>(".lic-overlay.lic-help");
  expect(dlg, "Help ▸ About did not open").not.toBeNull();
  return dlg!;
}

/** The About box's facts as label → value. */
const facts = (dlg: HTMLElement): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const dt of dlg.querySelectorAll("dt")) out[dt.textContent ?? ""] = dt.nextElementSibling?.textContent ?? "";
  return out;
};

describe("⛔ Draft is open source: what the drafter sees", () => {
  it("⚠ the compiled-in document IS the open licence — every case below depends on it", () => {
    expect(isOpenLicence(draftHost.eula), "draftHost carries the beta agreement, not the open licence").toBe(true);
  });

  it("⛔ nothing stands between launch and the application, whatever the clock says", () => {
    const build = { ...draftHost.build, expiresAtMs: Date.UTC(2026, 0, 1) };
    // ⚠ A build that WOULD have expired years ago, and an install that never accepted anything.
    expect(firstRunSteps(EMPTY_STATE, build, draftHost.eula, Date.UTC(2030, 0, 1))).toEqual([]);
  });

  /**
   * ⚠ `version.json`'s `expiryDays` goes `null` AT THE 0.6.6 CUT (decided 2026-10-13). The control
   * below asserted the beta clock unconditionally, so the cut's own gate would have failed on the
   * decision it carries out. While the clock exists it still proves the null is draftHost's
   * choice; once it is gone there is nothing for draftHost to override, and the case is the
   * plain claim — the build never expires.
   */
  it("⛔ the build carries no expiry, whether or not version.json still has one for the beta channel", () => {
    expect(draftHost.build.expiresAtMs).toBeNull();
    // ⚠ The control, while version.json has a clock: it is really there underneath, so the null
    // above is draftHost's choice and not the version's.
    if (VERSION.expiryDays !== null) {
      expect(EXPIRES_AT_MS, "EXPIRES_AT_MS is null though expiryDays is not — the control proves nothing").not.toBeNull();
    }
  });

  it("⛔ About says License: Apache License 2.0 (Apache-2.0), and nothing about expiry or an agreement", async () => {
    const dlg = await about();
    const f = facts(dlg);
    expect(f["License"]).toBe("Apache License 2.0 (Apache-2.0)");
    expect(Object.keys(f), "About still shows an expiry row").not.toContain("Expires");
    expect(Object.keys(f), "About still shows an agreement row").not.toContain("Agreement");
    expect(dlg.textContent).toContain("Copyright © 2026 Amalgative LLC");
    expect(dlg.textContent, "an open build reserves every right").not.toContain("All rights reserved");
  });

  it("⛔ About is translated end to end — the open product's words are Draft's, not the module's English", async () => {
    const dlg = await about("fr-FR");
    expect(facts(dlg)["Licence"]).toBe("Apache License 2.0 (Apache-2.0)");
    expect(dlg.textContent).toContain("est un logiciel libre");
    expect(dlg.textContent).toContain("Lire la licence");
  });

  it("⛔ About offers Open an Issue on GitHub… after the two emails, with the public warning, to Draft's tracker", async () => {
    const opened: string[] = [];
    vi.spyOn(draftHost, "openExternal").mockImplementation(async (url: string) => {
      opened.push(url);
    });
    const dlg = await about();
    const buttons = [...dlg.querySelectorAll<HTMLButtonElement>(".lic-report button")].map((b) => b.textContent);
    expect(buttons).toEqual(["Report an Issue…", "Request a Feature…", "Open an Issue on GitHub…"]);
    expect(dlg.querySelector(".lic-report")?.textContent).toContain("GitHub issues are public");
    const gh = [...dlg.querySelectorAll<HTMLButtonElement>(".lic-report button")].find((b) => b.textContent === "Open an Issue on GitHub…")!;
    act(() => gh.click());
    await flush();
    expect(opened).toHaveLength(1);
    expect(opened[0]).toMatch(/^https:\/\/github\.com\/amalgative\/Draft\/issues\/new\?/);
    expect(decodeURIComponent(opened[0]!), "the issue body speaks of expiry").not.toMatch(/expires/);
  });

  it("⛔ Help's report emails carry no expiry line", async () => {
    const bodies: string[] = [];
    vi.spyOn(draftHost, "openMail").mockImplementation(async (_to: string, _subject: string, body: string) => {
      bodies.push(body);
    });
    const ctx = { echo: () => {} } as never;
    // ⚠ With the beta clock put BACK on the build, so the only thing keeping "expires" out of the
    // body is the commands handing the licence to `issueMailBody` — not draftHost's null.
    // ⚠ A fixed date, not EXPIRES_AT_MS: that goes null at the 0.6.6 cut, and a null put back
    // would make this case pass on nothing.
    const build = draftHost.build as { expiresAtMs: number | null };
    build.expiresAtMs = Date.UTC(2027, 0, 1);
    try {
      await reportIssueCommand.run(ctx);
      await requestFeatureCommand.run(ctx);
    } finally {
      build.expiresAtMs = null;
    }
    expect(bodies).toHaveLength(2);
    for (const b of bodies) {
      expect(b, "the diagnostics block went missing — this check reads nothing").toContain(draftHost.build.full);
      expect(b).not.toMatch(/expires/);
    }
  });

  it("⛔ Help ▸ License… names the licence, not an end user agreement — in the menu, the command and the echo", async () => {
    setLanguageSource(() => "en-US");
    const help = menuBar().find((m) => m.title === "Help");
    expect(help, "no Help menu").toBeDefined();
    const item = help!.items.find((i) => i.command === "help.eula");
    expect(item && labelOf(item)).toBe("License…");
    expect(t("menuItem.help.eula")).toBe("License…");
    expect(eulaCommand.title).toBe("License");
    const said: string[] = [];
    await eulaCommand.run({ echo: (s: string) => said.push(s) } as never);
    expect(said).toEqual([t("help.echo.license")]);
    setLanguageSource(() => "en-GB");
    expect(t("menuItem.help.eula")).toBe("Licence…");
  });
});
