import { describe, expect, it } from "vitest";
import {
  currentColorCommand,
  currentLineweightCommand,
  currentLinetypeCommand,
} from "./layer/currentStyleCommands";
import { lineCommand } from "./draw/line";
import { copyCommand } from "./modify/transformCommands";
import { CommandSession } from "./session";
import { Drawing } from "../engine/scene/drawing";
import { BY_LAYER, makeLine, type Entity } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import type { CommandDef } from "./types";

/**
 * §7.1's CURRENT appearance for new geometry — CECOLOR / CELTYPE / CELWEIGHT.
 *
 * Draft had none of these: every entity was created ByLayer, and the only way to
 * give one its own colour was to draw it and then change it. §11.6's properties
 * bar names all three as things it shows, which is what turned the omission up.
 *
 * **Stamped in `ctx.commit`**, the one path new entities take — the same place
 * §16.8's elevation is stamped and for the same reason: fifty draw commands get
 * it without one of them being edited.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

async function run(session: CommandSession, def: CommandDef, lines: readonly string[]) {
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

function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  return { drawing, session, echoes };
}

const drawn = (d: Drawing): Entity => [...d.all()].find((e) => e.type === "line")!;

describe("the current appearance reaches new geometry", () => {
  it("defaults to ByLayer, and writes NOTHING while it is", async () => {
    // Sparseness is the compatibility rule every optional field here follows: a
    // drawing that never sets one carries no field and its file is unchanged.
    const { drawing, session } = harness();
    expect(drawing.currentColor).toBe(BY_LAYER);
    await run(session, lineCommand, ["0,0", "10,0", ""]);
    const line = drawn(drawing);
    expect(line.color).toBe(BY_LAYER);
    expect(line.linetype).toBe(BY_LAYER);
    expect(line.lineweight).toBe(BY_LAYER);
  });

  it("stamps a current COLOUR onto the next thing drawn", async () => {
    const { drawing, session } = harness();
    await run(session, currentColorCommand, ["#ff0000"]);
    expect(drawing.currentColor).toBe("#ff0000");
    await run(session, lineCommand, ["0,0", "10,0", ""]);
    expect(drawn(drawing).color).toBe("#ff0000");
  });

  it("adds the hash a drafter left off, and takes ByLayer back", async () => {
    const { drawing, session } = harness();
    await run(session, currentColorCommand, ["00ff00"]);
    expect(drawing.currentColor).toBe("#00ff00");
    await run(session, currentColorCommand, ["ByLayer"]);
    expect(drawing.currentColor).toBe(BY_LAYER);
  });

  it("stamps a LINETYPE and a LINEWEIGHT too, normalising the linetype's case", async () => {
    const { drawing, session } = harness();
    await run(session, currentLinetypeCommand, ["dashed"]);
    await run(session, currentLineweightCommand, ["0.5"]);
    expect(drawing.currentLinetype).toBe("Dashed");
    await run(session, lineCommand, ["0,0", "10,0", ""]);
    expect(drawn(drawing).linetype).toBe("Dashed");
    expect(drawn(drawing).lineweight).toBe(0.5);
  });

  it("refuses a colour that is not one, and a linetype that does not exist", async () => {
    const { drawing, session } = harness();
    await run(session, currentColorCommand, ["reddish"]);
    expect(drawing.currentColor).toBe(BY_LAYER);
    await run(session, currentLinetypeCommand, ["Squiggly"]);
    expect(drawing.currentLinetype).toBe(BY_LAYER);
  });

  it("does NOT recolour a COPY of something that has its own colour", async () => {
    // The real case, and it took two tries to find. EXTRUDE inherits its
    // profile's colour (§16.11) but goes through `ctx.modify`, which does not
    // stamp at all — so a test against it could not see this guard either way.
    // COPY commits CLONES, which carry the original's appearance, so copying a
    // red line while the current colour is blue is where an unconditional stamp
    // would silently recolour someone's geometry.
    const { drawing, session } = harness();
    const red = { ...makeLine(drawing.nextId(), pt(0, 0), pt(10, 0), drawing.activeLayer), color: "#ff0000" };
    drawing.add(red);

    await run(session, currentColorCommand, ["#0000ff"]);
    drawing.setSelection([red.id]);
    // `getSelection` with `useExisting` and a live selection RESOLVES WITHOUT
    // PROMPTING, so the drive must not answer it — the trap this project has now
    // been caught by three times.
    await run(session, copyCommand, ["0,0", "0,20"]);

    const copies = [...drawing.all()].filter((e) => e.type === "line" && e.id !== red.id);
    expect(copies).toHaveLength(1);
    expect(copies[0].color).toBe("#ff0000");
  });

  it("⛔ does NOT colour a copy that was ByLayer either: a copy keeps ByLayer", async () => {
    // ⚠⚠ This pinned the OPPOSITE until fix/066-ucs-commands — "DOES colour a
    // copy that was ByLayer", as a decision left open. It was ruled (2026-10-06)
    // that a copy keeps ByLayer, as the conventional COPY does. The current linetype
    // and lineweight are set too, so a copy that kept one and took another
    // cannot pass.
    const { drawing, session } = harness();
    const plain = makeLine(drawing.nextId(), pt(0, 0), pt(10, 0), drawing.activeLayer);
    drawing.add(plain);
    await run(session, currentColorCommand, ["#0000ff"]);
    drawing.currentLinetype = "DASHED";
    drawing.currentLineweight = 0.5;
    drawing.setSelection([plain.id]);
    await run(session, copyCommand, ["0,0", "0,20"]);
    const copies = [...drawing.all()].filter((e) => e.type === "line" && e.id !== plain.id);
    expect(copies).toHaveLength(1);
    expect(copies[0].color).toBe(BY_LAYER);
    expect(copies[0].linetype).toBe(BY_LAYER);
    expect(copies[0].lineweight).toBe(BY_LAYER);
  });

  it("…while a NEW object drawn beside it still takes the current appearance", async () => {
    // The other half of that ruling: new objects take the current properties.
    const { drawing, session } = harness();
    await run(session, currentColorCommand, ["#0000ff"]);
    await run(session, lineCommand, ["0,0", "10,0", ""]);
    expect(drawn(drawing).color).toBe("#0000ff");
  });
});
