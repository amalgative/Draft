import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { makeEllipse, type SplineEntity } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { offsetCommand } from "./trimCommands";
import { CATALOG } from "../../i18n/catalog";

/**
 * OFFSET at the command line (spec.md §6.7), for the half of the feature the
 * geometry tests cannot reach: what the drafter is TOLD.
 *
 * A refused offset used to report one sentence — "that offset would collapse the
 * geometry" — whatever the actual reason was, which is wrong for most of them
 * and useless for the one this work added: a curve that bends tighter than the
 * distance asked for has a largest distance that WOULD work, and that number is
 * the answer to the question the drafter is about to ask.
 */

function harness() {
  const drawing = new Drawing("d1", "Drawing1");
  const log: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => log.push(text),
  });
  return { drawing, session, log };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

async function drive(session: CommandSession, script: string[]) {
  for (const line of script) {
    await settle();
    session.submitText(line);
  }
  await settle();
}

/** A 10 × 5 ellipse: its tightest bend has a radius of b²/a = 2.5. */
const ellipse = (drawing: Drawing) => {
  const e = makeEllipse("e1", { center: pt(0, 0), major: pt(10, 0), ratio: 0.5 }, "0");
  drawing.add(e);
  return e;
};

const splines = (d: Drawing) => [...d.all()].filter((e): e is SplineEntity => e.type === "spline");

describe("OFFSET reports what happened", () => {
  it("offsets an ellipse to a spline and counts it", async () => {
    const { drawing, session, log } = harness();
    ellipse(drawing);
    const running = session.run(offsetCommand);
    // distance, a pick ON the curve, then the side.
    await drive(session, ["2", "10,0", "0,0"]);
    session.cancel();
    await running;

    expect(splines(drawing)).toHaveLength(1);
    // ⚠ Read from the CATALOGUE, not retyped. The English used to be
    // "1 offset(s) created." and this line watched that literal; migrating the
    // string to `offset.echo.created` would have left the guard passing on a
    // sentence the command no longer says — which is how a migration blinds the
    // check that was watching it.
    expect(log.join("\n")).toContain(CATALOG["offset.echo.created.one"].replace("{count}", "1"));
  });

  it("says how far it COULD go when the curve bends tighter than the distance", async () => {
    const { drawing, session, log } = harness();
    ellipse(drawing);
    const running = session.run(offsetCommand);
    await drive(session, ["3", "10,0", "0,0"]);
    session.cancel();
    await running;

    expect(splines(drawing)).toHaveLength(0);
    const said = log.join("\n");
    expect(said).toContain("cross itself");
    expect(said).toContain("2.5");
    // Not the generic message, which is what this used to say for every failure.
    expect(said).not.toContain("collapse");
  });

  it("keeps going after a refusal rather than ending the command", async () => {
    // The loop is what makes OFFSET one gesture (§6.7). A refusal is a bad pick,
    // not a reason to make the drafter start again.
    const { drawing, session } = harness();
    ellipse(drawing);
    const running = session.run(offsetCommand);
    // Too far on the inside, then the same distance on the OUTSIDE, which is
    // always well-formed however large.
    await drive(session, ["3", "10,0", "0,0", "10,0", "40,0"]);
    session.cancel();
    await running;
    expect(splines(drawing)).toHaveLength(1);
  });
});
