import { t } from "../../i18n/t";
import type { StringKey } from "../../i18n/catalog";
import { isoplaneName, nextIsoplane, type Isoplane } from "../../engine/snap/isometric";
import { useSettingsStore } from "../../state/settingsStore";
import type { CommandDef } from "../types";

/**
 * ISOPLANE — §2.3's isometric drafting, as ONE command.
 *
 * ⚠ **The style and the plane are one command rather than two**, and that is a
 * decision about what a drafter is actually doing: nobody turns on an isometric
 * grid without also being on a face of the cube, and nobody picks a face while
 * the grid is square. Naming a plane turns the style ON; `Off` returns to §2.3's
 * square lattice. Two commands would make "isometric but no plane" and "a plane
 * but not isometric" expressible states that mean nothing.
 *
 * Empty Enter CYCLES, which is what F5 does and what the conventional ISOPLANE does
 * at its prompt — a drafter changes face far more often than they choose one, so
 * the commonest action is the one that costs no typing.
 */

const PLANES: Record<string, Isoplane> = {
  L: "left",
  LEFT: "left",
  T: "top",
  TOP: "top",
  R: "right",
  RIGHT: "right",
};

/**
 * Which pair of axes Ortho locks to on each face.
 *
 * ⚠ *vertical* is a WORD, not a symbol — it has to translate, which is why
 * these are keys rather than a string built from the degrees.
 */
const AXES: Record<Isoplane, StringKey> = {
  top: "isoplane.axes.top",
  left: "isoplane.axes.left",
  right: "isoplane.axes.right",
};

/**
 * What a drafter is told after the change — the plane AND what it does.
 *
 * ⚠ Named `…Message` deliberately: `echoInventory`'s one allowance is a helper
 * whose name says it resolves the catalogue, and this one now does exactly
 * that. `filletMessage` and `chamferMessage` are the precedent. ⚠⚠ It is NOT
 * the rename that file refuses — `purgeBlock` and `setSpace` ACT, so calling
 * either a message would lie; this one only reads.
 */
const isoplaneMessage = (plane: Isoplane): string =>
  t("isoplane.echo.set", { plane: isoplaneName(plane), axes: t(AXES[plane]) });

export const isoplaneCommand: CommandDef = {
  id: "settings.isoplane",
  title: "Isoplane",
  aliases: ["isoplane", "isometric"],

  async run(ctx) {
    const draft = () => useSettingsStore.getState().drafting;
    const current = draft();

    const res = await ctx.getString({
      // ⚠⚠ The keyword list is written by HAND here and that is correct: no
      // `keywords:` is passed, so the session appends nothing and there is
      // nothing to duplicate. ⚠ `Left/Top/Right/Off` stay CANONICAL inside the
      // key, in every language — they are what `PLANES` above parses, and a
      // translated list would name words the parser rejects.
      prompt: t("isoplane.prompt.which", {
        default: current.isometric ? t("isoplane.prompt.cycle") : "Left",
      }),
      keywords: ["Left", "Top", "Right", "Off"],
      defaultValue: "",
      validate: (v) =>
        v.trim() === "" || PLANES[v.trim().toUpperCase()] || /^(o|off)$/i.test(v.trim())
          ? null
          : t("isoplane.validate.oneOf"),
    });
    // ⚠ An empty Enter means CYCLE here and returns `defaultValue` — the empty
    // string — as a `string`, so the keyword branch must not swallow it.
    if (res.kind === "cancelled") return;
    const answer = (res.kind === "keyword" ? res.keyword : res.value).trim().toUpperCase();

    if (/^(O|OFF)$/.test(answer)) {
      useSettingsStore.getState().setDrafting({ isometric: false });
      ctx.echo(t("toggle.isometric.off"));
      return;
    }

    // An empty answer CYCLES when already isometric, and turns it on at Left
    // when it is not: the drafter asked for something, so doing nothing would be
    // the one outcome that cannot be what they meant.
    const plane = PLANES[answer] ?? (current.isometric ? nextIsoplane(current.isoplane) : "left");
    useSettingsStore.getState().setDrafting({ isometric: true, isoplane: plane });
    ctx.echo(isoplaneMessage(plane));
  },
};

/**
 * The isoplane CYCLE, with no prompt — what F5 runs (spec.md §2.3, §15.1).
 *
 * ⚠ **A second command, and a GATE is what said so.** `toggleCommands.test.ts`
 * asserts that every F-key names something `flipToggle` recognises, because the
 * key handler falls through to running the command otherwise — and a command
 * that PROMPTS, bound to a function key, opens a prompt where a drafter expected
 * an instant change. Binding F5 to `ISOPLANE` would have shipped exactly that.
 *
 * So cycling and CHOOSING are two actions, which is also how other CAD programs
 * have them: their F5 cycles and their ISOPLANE command asks. Both are reachable
 * by typing (§11.1), and the pairing is `MSPACE`'s with §9's activation gesture —
 * the key does the common thing instantly, the command does everything.
 */
export const isoplaneNextCommand: CommandDef = {
  id: "settings.isoplanenext",
  title: "Next Isoplane",
  aliases: ["isoplanenext"],

  async run(ctx) {
    const d = useSettingsStore.getState().drafting;
    /**
     * ⚠ **FOUR STOPS: Left → Top → Right → OFF**, and the fourth is a deliberate
     * divergence from other CAD programs, whose F5 cycles the three planes for ever.
     *
     * Requested, and the question that asked for it is the argument: once F5
     * has reached the triangle grid, how does a drafter get back to the square grid?
     * With three stops the answer is a command or the status bar — a key that can
     * only turn a very visible mode ON is a key that strands whoever pressed it by
     * accident. Other CAD programs get away with it because their grid style is a
     * dialog setting a drafter goes looking for; F5 here is one keystroke from a
     * square grid, so it has to be one keystroke back.
     *
     * Off → on at Left, so the key always does something visible.
     */
    if (d.isometric && d.isoplane === "right") {
      useSettingsStore.getState().setDrafting({ isometric: false });
      ctx.echo(t("toggle.isometric.off"));
      return;
    }
    const plane = d.isometric ? nextIsoplane(d.isoplane) : "left";
    useSettingsStore.getState().setDrafting({ isometric: true, isoplane: plane });
    ctx.echo(isoplaneMessage(plane));
  },
};
