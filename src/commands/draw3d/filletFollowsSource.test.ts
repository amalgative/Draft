import { describe, expect, it } from "vitest";
import { filletSolidCommand } from "./filletCommand";
import { sourceEditCommand } from "./sourceEditCommands";
import { mirrorCommand } from "../modify/transformCommands";
import { CommandSession } from "../session";
import type { CommandDef } from "../types";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, solidFacesOf, type Entity, type SolidEntity } from "../../engine/scene/entity";
import type { FilletParams, SolidPrimitive } from "../../engine/scene/solid";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import { historyFor } from "../../engine/commands/historyFor";
import { pt } from "../../engine/geometry/vec";

/**
 * ⚠⚠ **SOURCE on a fillet regenerated nothing** (found writing spec §16.13a,
 * 2026-10-18). FILLETSOLID consumes its source rather than erasing it — *"so the
 * fillet can be regenerated from it, exactly as a boolean's operands are kept"*
 * — and SOURCE opens that source for editing. But the fillet registered no
 * dependency on it, so an edit made there reached nothing a drafter could see.
 *
 * Driven: FILLETSOLID through a session, SOURCE on the result, the edit as the
 * one undo step a palette or grip edit commits.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => echoes.push(text),
  });
  return { drawing, session, echoes };
}

async function drive(session: CommandSession, def: CommandDef, lines: readonly string[]) {
  const running = session.run(def);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  session.cancel();
  await settle();
  await running;
}

function add(drawing: Drawing, primitive: SolidPrimitive): SolidEntity {
  const solid: SolidEntity = {
    id: drawing.nextId(),
    type: "solid",
    layerId: drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    at: pt(0, 0),
    rotation: 0,
    primitive,
  };
  drawing.add(solid);
  return solid;
}

/** The live rounded body. */
const filleted = (d: Drawing): SolidEntity => {
  const f = [...d.all()].find(
    (e): e is SolidEntity => e.type === "solid" && !e.consumedBy && e.primitive.kind === "fillet",
  );
  if (!f) throw new Error("no filleted solid");
  return f;
};

/** A box 40 × 30 × 20 at the origin, filleted at r through the command. */
async function filletedBox(r = 2) {
  const h = harness();
  const box = add(h.drawing, { kind: "box", length: 40, width: 30, height: 20 } as SolidPrimitive);
  h.drawing.setSelection([box.id]);
  await drive(h.session, filletSolidCommand, [String(r)]);
  return { ...h, sourceId: box.id };
}

/** The source as it stands, edited by `edit` as ONE undo step. */
function editSource(d: Drawing, id: string, edit: (p: SolidPrimitive) => SolidPrimitive) {
  const before = d.get(id) as SolidEntity;
  const after: SolidEntity = { ...before, primitive: edit(before.primitive) };
  historyFor(d).execute(new ModifyEntitiesCommand(d, [before], [after], "Properties"));
}

const xs = (m: { verts: readonly number[] }) => m.verts.filter((_, i) => i % 3 === 0);
const halfLength = (e: SolidEntity) => Math.max(...xs((e.primitive as FilletParams).mesh));

describe("⚠⚠ a fillet follows its source", () => {
  it("SOURCE opens the box; lengthening it there lengthens the rounded body", async () => {
    const { drawing, session, echoes, sourceId } = await filletedBox();
    expect(halfLength(filleted(drawing))).toBeCloseTo(20, 9);
    // SOURCE, picked on the rounded body's +x face.
    await drive(session, sourceEditCommand, ["20,0"]);
    expect(echoes.join("\n")).not.toMatch(/nothing/i);
    expect(drawing.selectable(drawing.get(sourceId)!)).toBe(true);

    editSource(drawing, sourceId, (p) => ({ ...p, length: 60 }) as SolidPrimitive);
    const f = filleted(drawing);
    expect(halfLength(f)).toBeCloseTo(30, 9);
    expect((f.primitive as FilletParams).radius).toBe(2);
    // The plan is cut from the new mesh, not left from the old one.
    expect(Math.max(...(f.primitive as FilletParams).plan.flat().map((q) => q.x))).toBeCloseTo(30, 9);
  });

  it("undo puts the rounded body back with its source", async () => {
    const { drawing, sourceId } = await filletedBox();
    editSource(drawing, sourceId, (p) => ({ ...p, length: 60 }) as SolidPrimitive);
    historyFor(drawing).undo();
    expect(halfLength(filleted(drawing))).toBeCloseTo(20, 9);
  });

  it("an edit the radius no longer fits keeps the last good body, as every operation solid does", async () => {
    const { drawing, sourceId } = await filletedBox(2);
    const before = (filleted(drawing).primitive as FilletParams).mesh;
    // 3 high: two rounds of 2 cannot fit.
    editSource(drawing, sourceId, (p) => ({ ...p, height: 3 }) as SolidPrimitive);
    expect((filleted(drawing).primitive as FilletParams).mesh).toEqual(before);
  });

  it("⚠ a fillet turned on its OWN stays where it was put — its shape follows, not its place", async () => {
    const { drawing, sourceId } = await filletedBox();
    const f = filleted(drawing);
    // As 3DROTATE and the grips do: the fillet moves, its consumed source does not.
    drawing.replace({ ...f, at: pt(100, 0), rotation: Math.PI / 2 });
    editSource(drawing, sourceId, (p) => ({ ...p, length: 60 }) as SolidPrimitive);
    const after = filleted(drawing);
    expect(after.at).toEqual(pt(100, 0));
    expect(after.rotation).toBe(Math.PI / 2);
    expect(halfLength(after)).toBeCloseTo(30, 9);
  });

  it.each([
    ["the original erased", "Yes"],
    ["a mirrored COPY", "No"],
  ])("⚠⚠ an odd pyramid MIRRORED with its fillet (%s) still rounds the right way round", async (_name, erase) => {
    const { drawing, session } = harness();
    const src = add(drawing, { kind: "pyramid", sides: 5, radius: 10, topRadius: 0, height: 20 } as SolidPrimitive);
    drawing.setSelection([src.id]);
    await drive(session, filletSolidCommand, ["0.5"]);
    const f0 = filleted(drawing);
    drawing.setSelection([f0.id]);
    // Mirrored in the X axis: the pentagon's point swings from +Y to −Y, which
    // the source can only express as half a turn.
    await drive(session, mirrorCommand, ["-10,0", "10,0", erase]);
    const mirroredFillet = (): SolidEntity => {
      const all = [...drawing.all()].filter(
        (e): e is SolidEntity => e.type === "solid" && !e.consumedBy && e.primitive.kind === "fillet",
      );
      return all[all.length - 1]!;
    };
    const yRange = (e: Entity) => {
      const ys = solidFacesOf(e as SolidEntity).flat().map((q) => q.y);
      return [Math.min(...ys), Math.max(...ys)];
    };
    const sourceId = () => (mirroredFillet().primitive as FilletParams).sourceId;
    const check = () => {
      const f = mirroredFillet();
      const s = drawing.get(sourceId())!;
      const [fLo, fHi] = yRange(f);
      const [sLo, sHi] = yRange(s);
      // The point is at −Y now: the rounded body reaches further down than up,
      // as its source does.
      expect(-fLo).toBeGreaterThan(fHi + 1);
      expect(fLo).toBeCloseTo(sLo, 0);
      expect(fHi).toBeCloseTo(sHi, 0);
    };
    check();
    editSource(drawing, sourceId(), (p) => ({ ...p, height: 25 }) as SolidPrimitive);
    check();
  });

  it("CONTROL: a fillet whose source is not touched is not re-run, so its mesh is the object it was", async () => {
    const { drawing } = await filletedBox();
    const m = (filleted(drawing).primitive as FilletParams).mesh;
    const other = add(drawing, { kind: "box", length: 1, width: 1, height: 1 } as SolidPrimitive);
    drawing.replace({ ...other, at: pt(50, 50) });
    expect((filleted(drawing).primitive as FilletParams).mesh).toBe(m);
  });
});
