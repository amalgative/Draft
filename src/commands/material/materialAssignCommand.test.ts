import { afterEach, describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, makeLine, type SolidEntity } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { newMaterial } from "../../engine/scene/materialEdit";
import { historyFor } from "../../engine/commands/historyFor";
import { CommandSession } from "../session";
import { materialAssignCommand } from "./materialAssignCommand";
import { registry } from "../registry";
import { resetLanguageSource, setLanguageSource } from "../../i18n/t";

/**
 * MATERIALASSIGN (`docs/internal/MATERIALS_SCOPE.md` §9) driven through a real session —
 * typed, the way a drafter or a macro reaches it.
 */
afterEach(resetLanguageSource);

const settle = () => new Promise((r) => setTimeout(r, 0));

const box = (id: string, material?: string): SolidEntity => ({
  id,
  type: "solid",
  layerId: "0",
  ...DEFAULT_APPEARANCE,
  at: pt(0, 0),
  rotation: 0,
  primitive: { kind: "box", length: 10, width: 6, height: 4 },
  ...(material !== undefined ? { material } : {}),
});

async function drive(drawing: Drawing, lines: readonly string[]) {
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  const running = session.run(materialAssignCommand);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  session.cancel();
  await settle();
  const result = await running;
  session.dispose();
  return { echoes, result };
}

function drawing() {
  const d = new Drawing("d", "D");
  d.setMaterial(newMaterial("m-brick", "Brick"));
  d.setMaterial(newMaterial("m-w1", "White"));
  d.setMaterial(newMaterial("m-w2", "White"));
  d.add(box("A"));
  d.add(box("B", "m-w1"));
  d.add(makeLine("L", pt(0, 0), pt(5, 0), "0"));
  return d;
}

describe("MATERIALASSIGN", () => {
  it("is registered under its canonical alias", () => {
    expect(registry.resolve("materialassign")?.id).toBe("material.assign");
    // The panel's generated command carries the word a drafter types elsewhere.
    expect(registry.resolve("materials")?.id).toBe("panel.materials");
    expect(materialAssignCommand.aliases).toEqual(["materialassign"]);
  });

  it("assigns by name to the selection as ONE undo step, skipping what cannot carry one", async () => {
    setLanguageSource(() => "en-US");
    const d = drawing();
    d.setSelection(["A", "B", "L"]);
    const depth = historyFor(d).entries().length;
    const { echoes } = await drive(d, ["brick"]);
    expect(d.get("A")!.material).toBe("m-brick");
    expect(d.get("B")!.material).toBe("m-brick");
    expect(d.get("L")!.material).toBeUndefined();
    expect(echoes).toContain("1 object skipped: only solids, surfaces and regions take a material.");
    expect(echoes).toContain('"Brick" assigned to 2 objects.');
    expect(historyFor(d).entries().length).toBe(depth + 1);
    historyFor(d).undo();
    expect(d.get("A")!.material).toBeUndefined();
    expect(d.get("B")!.material).toBe("m-w1");
  });

  it("⚠ the canonical keyword None clears — in French too", async () => {
    setLanguageSource(() => "fr-FR");
    const d = drawing();
    d.setSelection(["B"]);
    const { echoes } = await drive(d, ["None"]);
    expect("material" in d.get("B")!).toBe(false);
    expect(echoes.join("\n")).toMatch(/Matériau retiré de 1 objet\./);
  });

  it("⛔ a name several materials share is REFUSED, never guessed", async () => {
    setLanguageSource(() => "en-US");
    const d = drawing();
    d.setSelection(["A"]);
    const { echoes } = await drive(d, ["White"]);
    expect(d.get("A")!.material).toBeUndefined();
    expect(echoes.join("\n")).toMatch(/2 materials are called "White"\. Choose one in the Materials panel \(MATERIALS\)\./);
  });

  it("an unknown name is refused and nothing changes", async () => {
    setLanguageSource(() => "en-US");
    const d = drawing();
    d.setSelection(["A"]);
    const { echoes } = await drive(d, ["Granite"]);
    expect(d.get("A")!.material).toBeUndefined();
    expect(echoes.join("\n")).toMatch(/No material is called "Granite"\./);
  });

  it("refuses in a drawing with no materials, naming the panel's command", async () => {
    setLanguageSource(() => "en-US");
    const d = new Drawing("d", "D");
    d.add(box("A"));
    d.setSelection(["A"]);
    const { echoes, result } = await drive(d, []);
    expect(echoes.join("\n")).toMatch(/no materials\. Make one in the Materials panel \(MATERIALS\)/);
    // Recorded as a REFUSAL, so a caller that is not a person learns of it too.
    expect(result).toBe("unavailable");
  });
});
