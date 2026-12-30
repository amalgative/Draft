import { describe, expect, it } from "vitest";
import { registry } from "../commands/registry";
import { commandIcon } from "./commandIcons";
import { ACTIVITY_PANELS } from "../commands/panels";

/**
 * The commands a drafter would put on their own palette all have a glyph.
 *
 * ⚠⚠ **Reported in use:** §11.8's tool palette takes ANY command, and the
 * ribbon and toolbars were the only surfaces anybody had checked — so a drafter
 * building a palette out of `SAVE`, `ZOOM` and `VMARK` got a row of empty boxes.
 * `ribbonIconsComplete.test.ts` could not catch it: it walks the ribbon, and
 * none of these are on it.
 *
 * ⚠ **Five NAMESPACES rather than a list of ids**, so a command added to any of
 * them arrives here on the day it is written rather than the day somebody
 * notices its palette entry is blank.
 *
 * ⚠ `settings.*` and `help.*` are deliberately NOT covered — 69 commands, mostly
 * value prompts (`CMDFONT`, `ZOOMSPEED`, `TEXTSIZE`) where a geometric glyph
 * says less than the label does. That is a decision, not a gap, and the count
 * below records it so it cannot quietly grow.
 *
 * ## ⚠⚠ The last test's NAME promised a count and its body never made one
 *
 * *"records what is deliberately UNCOVERED, so it cannot creep"* asserted only
 * that every uncovered command is in `settings.` or `help.` — a property, not a
 * count. So the exemption could grow by any number of settings commands and
 * nothing would notice; the figure in its comment drifted from 67 to 68 with
 * the assertion sitting green beside it, which is what a claim with no gate
 * under it does. **A heading that promises a number is a claim, and this one
 * was false for eleven days.** The count is asserted now, and the property
 * assertion stays: they catch different things, and the one that survived was
 * not the one the name advertised.
 */
const COVERED = ["edit", "file", "view", "version", "panel"] as const;

describe("§11.8's palette", () => {
  it("has a glyph for every command in the covered namespaces", () => {
    const missing = registry
      .all()
      .filter((c) => COVERED.some((ns) => c.id.startsWith(`${ns}.`)))
      .filter((c) => !commandIcon(c.id))
      .map((c) => c.id);
    expect(missing, "these would show as empty boxes on a custom palette").toEqual([]);
  });

  it("⚠ the sweep is looking at a real number of commands", () => {
    // A namespace renamed would empty the filter and pass vacuously.
    const covered = registry
      .all()
      .filter((c) => COVERED.some((ns) => c.id.startsWith(`${ns}.`)));
    expect(covered.length, "the namespace filter matched almost nothing").toBeGreaterThan(40);
  });

  it("⚠⚠ resolves `panel.*` from the RAIL rather than from a second drawing", () => {
    // The rail and the palette must not draw two different Layers icons. This is
    // the assertion that keeps `commandIcon`'s derivation honest: every panel in
    // the inventory resolves, so adding a tenth cannot silently miss.
    for (const p of ACTIVITY_PANELS) {
      expect(commandIcon(`panel.${p.id}`), `panel.${p.id} has no glyph`).not.toBeNull();
    }
  });

  it("⚠ records what is deliberately UNCOVERED, so it cannot creep", () => {
    // 69 as of 2026-08-30: settings 61, help 8. (67/59/8 as of 2026-08-19 — the
    // figure this comment carried while nothing checked it.) If this moves,
    // either somebody added a command to those namespaces (fine — bump it) or
    // the covered namespaces sprouted a hole (not fine — the test above catches
    // that first).
    const uncovered = registry.all().filter((c) => !commandIcon(c.id));
    expect(
      uncovered.every((c) => c.id.startsWith("settings.") || c.id.startsWith("help.")),
      "a command outside settings/help has no glyph — the exemption is not what it says",
    ).toBe(true);

    // ⚠⚠ The assertion this test's NAME has promised since it was written, and
    // did not make. Without it the exemption can grow without limit and the
    // property above still passes — every new offender is a `settings.` command,
    // which is precisely the shape that would go unnoticed.
    //
    // ⚠ Split by namespace rather than pinned as one total: 68 could be reached
    // by settings falling two and help rising two, and a single number cannot
    // tell that apart from nothing having happened.
    expect({
      settings: uncovered.filter((c) => c.id.startsWith("settings.")).length,
      help: uncovered.filter((c) => c.id.startsWith("help.")).length,
    // ⚠ 2026-09-07: settings 67 -> 68. §358's `settings.spellcheck`, which asks
    //   the WEBVIEW to underline misspellings. A settings command, same
    //   exemption — and it is not a drawing tool by any reading: it draws no
    //   geometry and a drafter reaches it once and forgets it.
    // ⚠ 2026-08-31: settings 61 -> 60. §11.8's `settings.toolpalette` was
    // retired with the tool palette panel, and it was one of the glyph-less
    // settings commands — so this number falls because a command LEFT, which is
    // the one direction this floor is happy to move in.
    // ⚠ 2026-09-06: settings 66 -> 67. §7.3's `settings.assistant` (alias `AI`),
    //   which reports what the assistant can and cannot do. A settings command,
    //   same exemption.
    // ⚠ 2026-09-06: settings 65 -> 66. §7.3's `settings.aikey`, which gives a
    //   provider its API key. A settings command, same exemption — and it is
    //   emphatically not a drawing tool.
    // ⚠ 2026-09-06: settings 64 -> 65. Phase 6's `settings.aiaccess`. A settings
    //   command, same exemption.
    // ⚠ 2026-09-06: settings 63 -> 64. Phase 6's `settings.plugins`, the folder
    //   Draft loads plugins from. A settings command, same exemption.
    // ⚠ 2026-09-29: settings 71 -> 72. §6.11's `settings.gripcolor`, the grip
    //   colours. A settings command, same exemption: it colours grips and draws
    //   nothing.
    // ⚠ 2026-09-23: settings 69 -> 71. §13.3's `settings.autosave` and
    //   `settings.savetime`, the recovery-copy switch and its interval. Settings
    //   commands, same exemption: they protect drawings and draw nothing.
    // ⚠ 2026-09-17: settings 68 -> 69. §11.6's `settings.propbardock`, which
    //   edge the properties bar docks to. A settings command, same exemption —
    //   and the palette is for DRAWING TOOLS, while this arranges the chrome
    //   around them. `settings.ribbondock` sits here for the identical reason.
    // ⚠ 2026-10-13: help 9 -> 10. `help.github`, Help ▸ Open an Issue on
    //   GitHub…. No glyph, on the same reasoning as Report an Issue… beside it:
    //   it opens a browser and draws nothing.
    // ⚠ 2026-09-07: help 8 -> 9. `help.reference`, the generated command
    //   reference. No glyph, on the same reasoning as the rest of the Help
    //   namespace: the palette is for DRAWING TOOLS, and a command that
    //   describes other commands draws nothing.
    // ⚠ 2026-10-31: settings 72 -> 73. fix/111's `settings.propbarsize`, the
    //   properties bar's size. A settings command, the same exemption.
    // ⚠ 2026-09-06: settings 62 -> 63. Phase 6's `settings.mcpbridge`, the AI
    //   bridge endpoint. A settings command, so it takes the same exemption —
    //   and it is emphatically not a drawing tool.
    // ⚠ 2026-09-02: settings 61 -> 62. §5.15's `settings.sketchmax`, the SKETCH
    //   vertex budget. A settings command, so it takes the same exemption.
    // ⚠ 2026-09-01: settings 60 -> 61. §16.3's `settings.dynucs` (F6), a
    // drafting toggle in the same family as ORTHO and OSNAP — none of which
    // carry a palette glyph either, because the palette is for drawing tools and
    // these live on the status bar.
    }).toEqual({ settings: 88, help: 11 }); // fix/125 + 0.9.4 + 0.9.5 + 0.9.39 (help.shortcuts) + 0.9.6 CAMPOST/CAMTOOL + 0.9.29 PERFMODE
  });
});
