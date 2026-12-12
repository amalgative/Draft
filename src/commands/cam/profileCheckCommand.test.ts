import { beforeEach, describe, expect, it } from "vitest";
import { historyFor } from "../../engine/commands/historyFor";
import { Drawing } from "../../engine/scene/drawing";
import { makeCircle, makeLine, makePolyline, makeText } from "../../engine/scene/entity";
import { t, tPlural } from "../../i18n/t";
import { useSettingsStore } from "../../state/settingsStore";
import { registry } from "../registry";
import { CommandSession } from "../session";

/**
 * PROFILECHECK, DRIVEN — through a real `CommandSession`, the way a drafter
 * reaches it. `profileCheck.test.ts` proves the detectors; this proves they are
 * reachable and that what the drafter reads is what they found.
 */
async function run(d: Drawing): Promise<string[]> {
  const log: string[] = [];
  const session = new CommandSession(d, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => log.push(text),
  });
  // ⚠ Awaited, NOT cancelled afterwards: Escape with no command running CLEARS
  // THE SELECTION, which is how this harness first reported the command as
  // disturbing it. Every fixture here has a selection, so nothing prompts.
  await session.run(registry.get("cam.profilecheck")!);
  return log;
}

beforeEach(() => {
  useSettingsStore.setState((s) => ({ units: { ...s.units, length: "decimal", precision: 4 } }));
});

const v = (x: number, y: number, bulge = 0) => ({ x, y, bulge });

function plate(): Drawing {
  const d = new Drawing("d", "D");
  d.add(makePolyline("sq", [v(0, 0), v(40, 0), v(40, 40), v(0, 40)], true, "0"));
  d.add(makeCircle("bore", { x: 10, y: 10 }, 3, "0"));
  // A slot outline left open by a quarter unit.
  d.add(makeLine("s1", { x: 20, y: 20 }, { x: 30, y: 20 }, "0"));
  d.add(makeLine("s2", { x: 30, y: 20 }, { x: 30, y: 25 }, "0"));
  d.add(makeLine("s3", { x: 30, y: 25 }, { x: 20.25, y: 25 }, "0"));
  d.add(makeText("label", { x: 2, y: 2 }, "PLATE A", 1, "0"));
  d.setSelection(["sq", "bore", "s1", "s2", "s3", "label"]);
  return d;
}

describe("PROFILECHECK", () => {
  it("is registered under the aliases it documents, in the CAM namespace", () => {
    expect(registry.resolve("profilecheck")?.id).toBe("cam.profilecheck");
  });

  it("reports parts, holes, the open chain's gap and what it did not examine", async () => {
    const log = await run(plate());
    expect(log).toContain(tPlural("profileCheck.echo.parts", 1));
    expect(log).toContain(tPlural("profileCheck.echo.holes", 1));
    expect(log).toContain(tPlural("profileCheck.echo.open", 1));
    const chain = log.find((l) => l.startsWith("Open chain"));
    expect(chain, log.join("\n")).toBeDefined();
    // The slot's ends are (20,20) and (20.25,25): hypot(0.25, 5).
    expect(chain).toContain(Math.hypot(0.25, 5).toFixed(4));
    expect(log).toContain(t("profileCheck.echo.unexamined.notLinework", { types: "text (1)" }));
  });

  it("⚠ a gap below the display precision is given in full, never as 0.0000", async () => {
    const d = new Drawing("d", "D");
    d.add(makeLine("a", { x: 0, y: 0 }, { x: 10, y: 0 }, "0"));
    d.add(makeLine("b", { x: 10, y: 0 }, { x: 0, y: 1e-7 }, "0"));
    d.setSelection(["a", "b"]);
    const chain = (await run(d)).find((l) => l.startsWith("Open chain"))!;
    expect(chain).not.toContain(" 0.0000 apart");
    expect(chain).toContain("1.0e-7");
  });

  it("says the selection is clean only when it is", async () => {
    const d = new Drawing("d", "D");
    d.add(makePolyline("sq", [v(0, 0), v(40, 0), v(40, 40), v(0, 40)], true, "0"));
    d.add(makePolyline("hole", [v(5, 5, -1), v(15, 5, -1)], true, "0"));
    d.setSelection(["sq", "hole"]);
    const log = await run(d);
    expect(log).toContain(t("profileCheck.echo.clean"));
    expect(log.some((l) => l.includes("cutting convention"))).toBe(false);
    expect((await run(plate())).includes(t("profileCheck.echo.clean"))).toBe(false);
  });

  it("changes nothing — no entity, no undo step, the selection as it was", async () => {
    const d = plate();
    const before = JSON.stringify([...d.all()]);
    const selected = [...d.selected].sort();
    await run(d);
    expect(JSON.stringify([...d.all()])).toBe(before);
    expect(historyFor(d).entries()).toHaveLength(0);
    expect([...d.selected].sort()).toEqual(selected);
  });
});
