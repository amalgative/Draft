import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { t } from "../../i18n/t";
import {
  documentationCommand,
  openOrSayForTest,
  reportIssueCommand,
  requestFeatureCommand,
  supportCommand,
} from "./helpCommands";
import type { CommandContext } from "../types";

/**
 * The four Help commands that leave Draft — and the rule that they must not
 * claim to have done so when they did not.
 *
 * ⚠⚠ **The defect these gate was a LOUD SUCCESS OVER A FAILURE.** The vendored
 * `openDocumentation`/`reportIssue`/`requestFeature`/`supportDevelopment`
 * helpers return `void` and drop the host's promise, and the commands echoed
 * *"Opening…"* unconditionally. Found on 2026-09-05 by running all 298
 * registered commands headless: four unhandled rejections underneath four
 * success messages. ⚠ The date is the point — 298 is what the registry held
 * when the sweep ran, not a live count to be bumped.
 *
 * ⚠ **The integration half deliberately runs in an environment where the open
 * genuinely fails**, rather than stubbing one. `draftHost.openExternal` falls
 * back to `window.open` when there is no Tauri, and vitest's node environment
 * has no `window` — so the host really does reject and the command really does
 * take its failure branch. Stubbing a module singleton would have tested the
 * stub.
 */

/** The instrument, checked before any negative below is believed. */
const noWindow = typeof (globalThis as { window?: unknown }).window === "undefined";

function fakeCtx(): { ctx: CommandContext; said: { text: string; kind: string }[] } {
  const said: { text: string; kind: string }[] = [];
  const ctx = {
    echo: (text: string, kind: "info" | "error" = "info") => said.push({ text, kind }),
  } as unknown as CommandContext;
  return { ctx, said };
}

describe("openOrSay reports which of the two things happened", () => {
  it("echoes the SUCCESS line only after the open has resolved", async () => {
    const { ctx, said } = fakeCtx();
    let resolved = false;
    await openOrSayForTest(
      ctx,
      async () => {
        resolved = true;
      },
      "opened",
      "could not open",
    );
    expect(resolved).toBe(true);
    expect(said).toEqual([{ text: "opened", kind: "info" }]);
  });

  it("⚠⚠ echoes the FAILURE line and NOT the success line when the open rejects", async () => {
    const { ctx, said } = fakeCtx();
    await openOrSayForTest(
      ctx,
      () => Promise.reject(new Error("no handler")),
      "opened",
      "could not open",
    );
    // Both halves matter. The first is the message a drafter can act on; the
    // second is the defect — a success line printed over a failure.
    expect(said).toEqual([{ text: "could not open", kind: "error" }]);
    expect(said.map((s) => s.text)).not.toContain("opened");
  });

  it("does not let the rejection escape to the caller", async () => {
    // ⚠ `session.run` catches a throwing command and echoes "{command} failed:
    // {error}" — an internal string a drafter cannot act on. Swallowing it HERE
    // is what lets the named reason be shown instead.
    const { ctx } = fakeCtx();
    await expect(
      openOrSayForTest(ctx, () => Promise.reject(new Error("no handler")), "ok", "not ok"),
    ).resolves.toBeUndefined();
  });
});

describe("the four Help commands, driven where the open really fails", () => {
  // ⚠ Anti-vacuity: every assertion below is a NEGATIVE about a failure path,
  // and all four would pass trivially if the open started succeeding.
  it("the environment really has no window, so the host really does reject", () => {
    expect(noWindow, "vitest is no longer a bare node environment — see the file header").toBe(
      true,
    );
  });

  const cases = [
    { def: documentationCommand, ok: "help.echo.openingDocs", bad: "help.refuse.couldNotOpenBrowser" },
    { def: reportIssueCommand, ok: "help.echo.openingMailWithBuild", bad: "help.refuse.couldNotOpenMail" },
    { def: requestFeatureCommand, ok: "help.echo.openingMail", bad: "help.refuse.couldNotOpenMail" },
    { def: supportCommand, ok: "help.echo.openingDonationPage", bad: "help.refuse.couldNotOpenBrowser" },
  ] as const;

  for (const c of cases) {
    it(`${c.def.id} says it could not open, and does NOT say it did`, async () => {
      // ⚠ A bare `Drawing` is NOT the shell drawing — `isShellDrawing` compares
      // identity against the store's shell, and one never added to the store is
      // not it (`documents.ts:247`). That matters here: §11.9 refuses every
      // command on the shell drawing, and a refusal would make these pass for
      // the wrong reason, with the command never running at all. The last
      // assertion in this test is what would catch that.
      const drawing = new Drawing(`help-${c.def.id}`, "Help");
      const said: { text: string; kind: string }[] = [];
      const session = new CommandSession(drawing, {
        onRepaint: () => {},
        onPromptChange: () => {},
        onEcho: (text, kind) => said.push({ text, kind }),
      });
      try {
        await session.run(c.def);
      } finally {
        session.dispose();
      }

      const texts = said.map((s) => s.text);
      // The first substituted fragment is enough to identify the string without
      // rebuilding its arguments here.
      const badStem = t(c.bad, { url: "", address: "" }).split("{")[0].split(" — ")[0].slice(0, 24);
      expect(texts.some((x) => x.startsWith(badStem)), `no refusal in ${JSON.stringify(texts)}`).toBe(
        true,
      );
      expect(said.some((s) => s.kind === "error")).toBe(true);
      // ⚠⚠ THE DEFECT: this line was echoed over the failure.
      expect(texts).not.toContain(t(c.ok));
      // And it must not have fallen through to `session.run`'s catch either —
      // that message names an internal error rather than something to do.
      expect(texts.some((x) => / failed: /.test(x))).toBe(false);
    });
  }
});
