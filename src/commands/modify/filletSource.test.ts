import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { makeArc, makeLine, type Entity } from "../../engine/scene/entity";
import { makeLayer } from "../../engine/scene/layer";
import { pt } from "../../engine/geometry/vec";
import { chamferCommand, filletCommand } from "./filletCommands";
import type { CommandDef } from "../types";

/**
 * The arc FILLET adds and the line CHAMFER adds take the FIRST-PICKED object's
 * layer and properties — never the current ones (spec.md §6.9; other CAD
 * programs do the same). fix/066-small-five.
 *
 * ⚠⚠ **Measured before the fix, two ways wrong:**
 * - In **No trim** mode the connector went through `ctx.commit`'s door for NEW
 *   geometry, which stamped the current colour, linetype and lineweight over a
 *   ByLayer source's, and ELEV and THICKNESS over a source that had none.
 * - With an ARC in the corner, the connector was built from the first object's
 *   layer and three appearance fields only, so it dropped the source's
 *   ELEVATION, plane and thickness: in Trim mode (no stamping) a corner at Z 3
 *   was rounded by an arc at Z 0.
 *
 * Every ambient state is set to something the source does NOT have, and the
 * source has an elevation the current state does not, so a connector that took
 * anything from the current state differs from one that took it from the source.
 */

function harness() {
  const drawing = new Drawing("d1", "Drawing1");
  drawing.addLayer(makeLayer("WALLS"));
  drawing.addLayer(makeLayer("NOTES"));
  const log: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => log.push(text),
  });
  drawing.setActiveLayer("NOTES");
  drawing.currentElevation = 10;
  drawing.currentThickness = 2;
  drawing.currentColor = "#ff0000";
  drawing.currentLinetype = "DASHED";
  drawing.currentLineweight = 0.5;
  return { drawing, session, log };
}

/** On layer WALLS, ByLayer throughout, at Z 3, with a transparency of its own. */
const source = <E extends Entity>(e: E): E => ({ ...e, layerId: "WALLS", elevation: 3, transparency: 40 });

const settle = () => new Promise((r) => setTimeout(r, 0));

const MODES = ["No trim", "Trim", "Join"] as const;
type Mode = (typeof MODES)[number];

/** The `Trim` presses that take the mode from whatever it is to `want`. */
function pressesTo(log: readonly string[], want: Mode): string[] {
  const line = [...log].reverse().find((t) => t.startsWith("Current settings:"));
  const current = MODES.find((m) => line?.endsWith(`Trim = ${m}`));
  if (!current) throw new Error(`could not read the mode from ${line}`);
  const steps = (MODES.indexOf(want) - MODES.indexOf(current) + 3) % 3;
  return Array.from({ length: steps }, () => "T");
}

const KEPT = ["layerId", "color", "linetype", "lineweight", "transparency", "elevation", "thickness", "normal"] as const;

interface Case {
  name: string;
  cmd: CommandDef;
  /** The size option and its answers. */
  size: string[];
  shape: "lines" | "arc";
  picks: string[];
  connector: "arc" | "line";
}

const CASES: Case[] = [
  { name: "FILLET, two lines", cmd: filletCommand, size: ["R", "2"], shape: "lines", picks: ["2,0", "10,12"], connector: "arc" },
  { name: "FILLET, a line and an arc", cmd: filletCommand, size: ["R", "2"], shape: "arc", picks: ["25,0", "7.0711,7.0711"], connector: "arc" },
  { name: "CHAMFER, two lines", cmd: chamferCommand, size: ["D", "2", "2"], shape: "lines", picks: ["2,0", "10,12"], connector: "line" },
  { name: "CHAMFER, a line and an arc", cmd: chamferCommand, size: ["D", "3", "3"], shape: "arc", picks: ["25,0", "7.0711,7.0711"], connector: "line" },
];

describe("⛔ FILLET's arc and CHAMFER's line take the FIRST-PICKED object's properties (fix/066-small-five)", () => {
  for (const c of CASES) {
    for (const mode of ["No trim", "Trim"] as const) {
      it(`${c.name}, ${mode}`, async () => {
        const { drawing, session, log } = harness();
        const first =
          c.shape === "lines"
            ? source(makeLine("l1", pt(0, 0), pt(10, 0), "0"))
            : source(makeLine("l1", pt(0, 0), pt(40, 0), "0"));
        const second =
          c.shape === "lines"
            ? source(makeLine("l2", pt(10, 0), pt(10, 16), "0"))
            : source(makeArc("a2", { center: pt(0, 0), radius: 10, startAngle: 0, endAngle: Math.PI / 2 }, "0"));
        drawing.add(first);
        drawing.add(second);
        const running = session.run(c.cmd);
        for (const line of [...pressesTo(log, mode), ...c.size, ...c.picks]) {
          await settle();
          session.submitText(line);
        }
        await settle();
        session.cancel();
        await running;

        const made = [...drawing.all()].filter((e) => e.id !== "l1" && e.id !== "a2" && e.id !== "l2");
        expect(made.map((e) => e.type), log.join("\n")).toEqual([c.connector]);
        const got = made[0]!;
        for (const k of KEPT) expect(got[k], k).toEqual(first[k]);
      });
    }
  }
});
