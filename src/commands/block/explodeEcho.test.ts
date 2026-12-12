import { afterEach, describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, makeLine, type Entity } from "../../engine/scene/entity";
import { makeBlockRefFields } from "../../engine/scene/block";
import { pt } from "../../engine/geometry/vec";
import { explodeCommand } from "./blockCommands";
import { resetLanguageSource, setLanguageSource } from "../../i18n/t";

/**
 * What `EXPLODE` SAYS — two counts in one sentence, each needing its own plural.
 *
 * ⚠⚠ **The defect (0.6.4 drive test):** "1 block exploded into 1 objects." The
 * key chose its plural by the BLOCK count, so the object count had none of its
 * own — right only when there happened to be several of both. And in French
 * the skipped count had the same fault: "1 ignorés".
 */

afterEach(resetLanguageSource);

function harness(parts: number) {
  const drawing = new Drawing("d", "D");
  drawing.setBlock({
    id: "B",
    name: "B",
    basePoint: pt(0, 0),
    entities: Array.from({ length: parts }, (_, i) => makeLine(`p${i}`, pt(0, i), pt(1, i), "0")),
  });
  const log: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => log.push(text),
  });
  const place = (id: string): string => {
    drawing.add({ id, layerId: "0", ...DEFAULT_APPEARANCE, ...makeBlockRefFields("B", pt(0, 0)) } as Entity);
    return id;
  };
  return { drawing, session, log, place };
}

async function explode(parts: number, blocks: number, loose = 0) {
  const { drawing, session, log, place } = harness(parts);
  const ids: string[] = [];
  for (let i = 0; i < blocks; i++) ids.push(place(`r${i}`));
  for (let i = 0; i < loose; i++) {
    const e = makeLine(`l${i}`, pt(5, i), pt(6, i), "0");
    drawing.add(e);
    ids.push(e.id);
  }
  drawing.setSelection(ids);
  await session.run(explodeCommand);
  return log[log.length - 1];
}

describe("EXPLODE's sentence counts each thing in its own plural", () => {
  it("⚠⚠ one block into ONE object", async () => {
    expect(await explode(1, 1)).toBe("1 block exploded into 1 object.");
  });

  it("one block into several, several into one each", async () => {
    expect(await explode(3, 1)).toBe("1 block exploded into 3 objects.");
    expect(await explode(1, 2)).toBe("2 blocks exploded into 2 objects.");
  });

  it("⚠ with something skipped, the skipped count reads right as well", async () => {
    expect(await explode(1, 1, 1)).toBe("1 block exploded into 1 object, 1 skipped.");
    expect(await explode(2, 1, 2)).toBe("1 block exploded into 2 objects, 2 skipped.");
  });

  it("⚠⚠ in FRENCH, where 'skipped' agrees with its count", async () => {
    setLanguageSource(() => "fr-FR");
    expect(await explode(1, 1)).toBe("1 bloc décomposé en 1 objet.");
    expect(await explode(1, 1, 1)).toBe("1 bloc décomposé en 1 objet, 1 ignoré.");
    expect(await explode(2, 2, 2)).toBe("2 blocs décomposés en 4 objets, 2 ignorés.");
  });
});
