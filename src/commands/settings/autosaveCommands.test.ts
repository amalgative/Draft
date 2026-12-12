import { afterEach, describe, expect, it } from "vitest";
import { autosaveCommand, savetimeCommand } from "./autosaveCommands";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { useSettingsStore } from "../../state/settingsStore";
import { registry } from "../registry";
import { ALL_SETTING_ROWS } from "../../ui/settings/settingsSchema";
import { AUTOSAVE_DEFAULT_MINUTES } from "../../recovery/autosave";
import { flipPrompt, onOffPrompt } from "../format";
import { t, tIn } from "../../i18n/t";

/**
 * §13.3's two settings — `AUTOSAVE` (the switch) and `SAVETIME` (the interval),
 * each a command AND a settings row, the §11.1 rule.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

/** Read at import, before any case below moves it: what a fresh profile gets. */
const FRESH = { ...useSettingsStore.getState().drafting };

afterEach(() => {
  useSettingsStore.getState().setDrafting({ autosave: true, autosaveMinutes: AUTOSAVE_DEFAULT_MINUTES });
});

function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  return { session, echoes };
}

async function run(session: CommandSession, def: Parameters<CommandSession["run"]>[0], lines: readonly string[]) {
  const running = session.run(def);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  await running;
}

const drafting = () => useSettingsStore.getState().drafting;

describe("§13.3 the defaults are the owner's", () => {
  it("ON, every 10 minutes", () => {
    expect(FRESH.autosave).toBe(true);
    expect(FRESH.autosaveMinutes).toBe(10);
    expect(AUTOSAVE_DEFAULT_MINUTES).toBe(FRESH.autosaveMinutes);
  });
});

describe("§13.3 AUTOSAVE", () => {
  it("OFf turns it off and says what that costs; ON turns it back on", async () => {
    const { session, echoes } = harness();
    await run(session, autosaveCommand, ["OFf"]);
    expect(drafting().autosave).toBe(false);
    expect(echoes.join(" ")).toMatch(/crash/i);
    await run(session, autosaveCommand, ["ON"]);
    expect(drafting().autosave).toBe(true);
  });

  it("⛔ the prompt agrees with its PLURAL subject, in both languages — 0.6.4 drive test", async () => {
    // It read "Recovery copies is ON — Enter turns it off, or". The state is a
    // LABEL now, as the French already was, so no verb has to agree.
    const { session } = harness();
    const seen: string[] = [];
    const running = session.run(autosaveCommand);
    await settle();
    seen.push(session.pendingPrompt?.prompt ?? "");
    session.cancel();
    await settle();
    await running;
    expect(seen[0]).toBe("Recovery copies: ON — Enter switches to OFF, or");
    expect(flipPrompt(t("flip.subject.autosave"), false)).toBe("Recovery copies: OFF — Enter switches to ON, or");
    expect(tIn("fr-FR", "flip.prompt.on", { subject: tIn("fr-FR", "flip.subject.autosave") })).toBe(
      "Les copies de récupération : ON — Entrée pour passer à OFF, ou",
    );
    // ⚠ The sibling that had the same defect: "Automatic update checks is ON".
    expect(flipPrompt(t("flip.subject.autoUpdate"), true)).not.toMatch(/\bis\b|\bit\b/);
  });

  it("⛔ and `onOffPrompt`, the other toggle assembler, had it too: \"Toolbars is ON — ... hide it\"", () => {
    const toolbars = onOffPrompt(t("subject.toolbars"), true, t("onoff.action.show"), t("onoff.action.hide"));
    expect(toolbars).toBe("Toolbars: ON — Enter or OFf to hide, ON to show, or");
  });

  it("a bare Enter FLIPS it, as every toggle here does", async () => {
    const { session } = harness();
    await run(session, autosaveCommand, [""]);
    expect(drafting().autosave).toBe(false);
    await run(session, autosaveCommand, [""]);
    expect(drafting().autosave).toBe(true);
  });
});

describe("§13.3 SAVETIME", () => {
  it("sets the minutes and says so, in the right number", async () => {
    const { session, echoes } = harness();
    await run(session, savetimeCommand, ["5"]);
    expect(drafting().autosaveMinutes).toBe(5);
    expect(echoes[echoes.length - 1]).toContain("5 minutes");
    await run(session, savetimeCommand, ["1"]);
    expect(echoes[echoes.length - 1]).toContain("1 minute ");
  });

  it("refuses 0, a fraction and too long — rather than clamping", async () => {
    const { session, echoes } = harness();
    const running = session.run(savetimeCommand);
    for (const bad of ["0", "2.5", "121"]) {
      await settle();
      session.submitText(bad);
    }
    await settle();
    expect(drafting().autosaveMinutes).toBe(AUTOSAVE_DEFAULT_MINUTES);
    // ⚠ The refusal NAMES the switch, since the conventional 0 meant "off".
    expect(echoes.join(" ")).toContain("AUTOSAVE");
    session.submitText("30");
    await settle();
    await running;
    expect(drafting().autosaveMinutes).toBe(30);
  });
});

describe("§13.3 both are reachable — command, alias and settings row", () => {
  it("the registry has them under their conventional, familiar names", () => {
    expect(registry.get("settings.autosave")).toBe(autosaveCommand);
    expect(registry.get("settings.savetime")).toBe(savetimeCommand);
  });

  it("⚠ the settings rows name them, the switch is a TOGGLE, the interval a number", () => {
    const sw = ALL_SETTING_ROWS.find((r) => r.key === "autosave");
    const every = ALL_SETTING_ROWS.find((r) => r.key === "autosaveMinutes");
    expect(sw?.command).toBe("AUTOSAVE");
    expect(sw?.control.kind, "the owner's standing rule: a toggle, never a checkbox").toBe("toggle");
    expect(every?.command).toBe("SAVETIME");
    expect(every?.control).toMatchObject({ kind: "number", min: 1, max: 120 });
  });
});
