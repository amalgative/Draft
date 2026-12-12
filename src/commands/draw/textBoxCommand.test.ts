import { beforeEach, describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import type { TextEntity } from "../../engine/scene/entity";
import { useSettingsStore } from "../../state/settingsStore";
import { textCommand } from "./textCommands";
import { rotatedAboutZ, WORLD_UCS } from "../../engine/scene/ucs";
import { exportDxf } from "../../engine/export/dxf";
import { importDxf } from "../../io/dxfImport";
import { exportDwg } from "../../io/dwgExport";
import { importDwg } from "../../io/dwgImport";
import {
  assembleDwgSection,
  readDwgObjectMap,
  readDwgObjectPreamble,
  readDwgPageMap,
  readDwgSectionMap,
  readDwgSystemHeader,
} from "../../io/convert/dwg";

/**
 * TEXT's BOX and its SINGLE-LINE option (spec.md §8.2, ruling of 2026-09-29) —
 * the request: the standard text tool should let a drafter draw a rectangle to
 * create text in, with the option of single-line text.
 *
 * ⚠⚠ **Driven through the COMMAND, then through both writers**, because the
 * requirement is about what reaches a file: a boxed text must leave as MTEXT
 * with its column, and a single-line one as TEXT. A test that built the
 * entities by hand would prove the writers and not the tool.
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
const texts = (d: Drawing) => [...d.all()].filter((e): e is TextEntity => e.type === "text");

/** Answer TEXT's prompts in order, then type `content` into the editor. */
async function drive(session: CommandSession, answers: string[], content: string | null) {
  const running = session.run(textCommand);
  for (const a of answers) {
    await settle();
    session.submitText(a);
  }
  await settle();
  if (content === null) session.cancel();
  else session.submitTextEdit(content);
  await running;
}

beforeEach(() => useSettingsStore.getState().setDrafting({ textSingleLine: false, textHeight: 2.5 }));

describe("⛔ TEXT takes a BOX by default", () => {
  it("⛔ two corners make ONE text that WRAPS to the box's width, anchored top-left", async () => {
    const { drawing, session } = harness();
    await drive(session, ["10,50", "70,20"], "A NOTE LONG ENOUGH TO WRAP INSIDE ITS BOX");
    const [e] = texts(drawing);
    expect(e, "the box drew nothing").toBeDefined();
    expect(e!.wrapWidth).toBe(60);
    expect(e!.at).toEqual({ x: 10, y: 50 });
    expect(e!.hAlign).toBe("left");
    // ⚠⚠ TOP, not the current baseline: MTEXT cannot anchor a baseline, and a
    //    boxed text that went out as TEXT would lose the width the box set.
    expect(e!.vAlign).toBe("top");
    expect(e!.rotation).toBe(0);
    expect(e!.height).toBe(2.5);
  });

  it("⚠ the corners may be picked in any order", async () => {
    const { drawing, session } = harness();
    await drive(session, ["70,20", "10,50"], "NOTE");
    expect(texts(drawing)[0]!.at).toEqual({ x: 10, y: 50 });
    expect(texts(drawing)[0]!.wrapWidth).toBe(60);
  });

  it("⛔ a ZERO-WIDTH box is refused and re-asked, not clamped", async () => {
    const { drawing, session, log } = harness();
    await drive(session, ["10,50", "10,20", "40,20"], "NOTE");
    expect(log.some((l) => l.includes("needs a width"))).toBe(true);
    expect(texts(drawing)[0]!.wrapWidth).toBe(30);
  });

  it("⚠ `Height` sets the box's text height before the first corner", async () => {
    const { drawing, session } = harness();
    await drive(session, ["H", "5", "0,10", "40,0"], "NOTE");
    expect(texts(drawing)[0]!.height).toBe(5);
  });

  it("⚠ the current justification chooses the edge — centred means the box's middle", async () => {
    const { drawing, session } = harness();
    drawing.currentTextStyle = { ...drawing.currentTextStyle, hAlign: "center", vAlign: "bottom" };
    await drive(session, ["0,0", "40,10"], "NOTE");
    const [e] = texts(drawing);
    expect(e!.at).toEqual({ x: 20, y: 0 });
    expect(e!.hAlign).toBe("center");
    expect(e!.vAlign).toBe("bottom");
  });

  it("draws nothing when the editor is cancelled", async () => {
    const { drawing, session } = harness();
    await drive(session, ["0,0", "40,10"], null);
    expect(texts(drawing)).toHaveLength(0);
  });
});

describe("⛔ the box is dragged in the UCS's axes (fix/066-small-five)", () => {
  // ⚠⚠ It was dragged in the PLANE's axes: on a plan UCS turned 30°, the
  //    corners a drafter typed in the UCS spanned a box square to the world,
  //    so the width was the diagonal's world-X extent and the text ran along
  //    world East — as the conventional MTEXT does not. RECTANGLE, BOX and WEDGE were
  //    fixed for this in fix/066-extrude-tilted (`ucsRectangle`).
  const deg = (d: number) => (d * Math.PI) / 180;
  /** A UCS point read on the plane: turned 30° about the shared origin. */
  const onPlane = (x: number, y: number) => ({
    x: x * Math.cos(deg(30)) - y * Math.sin(deg(30)),
    y: x * Math.sin(deg(30)) + y * Math.cos(deg(30)),
  });

  it("⛔ on a UCS turned 30°, the width is along the UCS's X and the text reads along it", async () => {
    const { drawing, session } = harness();
    drawing.setUcs(rotatedAboutZ(WORLD_UCS, deg(30)));
    await drive(session, ["10,50", "70,20"], "NOTE");
    const [e] = texts(drawing);
    expect(e!.wrapWidth).toBeCloseTo(60, 9);
    expect(e!.rotation).toBeCloseTo(deg(30), 12);
    const want = onPlane(10, 50);
    expect(e!.at.x).toBeCloseTo(want.x, 9);
    expect(e!.at.y).toBeCloseTo(want.y, 9);
    expect(e!.vAlign).toBe("top");
  });

  it("⚠ the justification picks the UCS box's edge, not the plane box's", async () => {
    const { drawing, session } = harness();
    drawing.setUcs(rotatedAboutZ(WORLD_UCS, deg(30)));
    drawing.currentTextStyle = { ...drawing.currentTextStyle, hAlign: "right", vAlign: "bottom" };
    // ⚠ The anchor is the OPPOSITE corner from the first pick, so it is reached
    //   through the turn back onto the plane rather than sitting at the start.
    await drive(session, ["10,50", "70,20"], "NOTE");
    const [e] = texts(drawing);
    const want = onPlane(70, 20);
    expect(e!.at.x).toBeCloseTo(want.x, 9);
    expect(e!.at.y).toBeCloseTo(want.y, 9);
    expect(e!.wrapWidth).toBeCloseTo(60, 9);
  });

  it("⛔ a box with no width ALONG THE UCS's X is refused, though it has one on the plane", async () => {
    const { drawing, session, log } = harness();
    drawing.setUcs(rotatedAboutZ(WORLD_UCS, deg(30)));
    await drive(session, ["10,50", "10,20", "40,20"], "NOTE");
    expect(log.some((l) => l.includes("needs a width"))).toBe(true);
    expect(texts(drawing)[0]!.wrapWidth).toBeCloseTo(30, 9);
  });
});

describe("⛔ the SINGLE-LINE option", () => {
  it("⛔ `Single` switches this TEXT to a point, a height and a rotation — and sticks", async () => {
    const { drawing, session, log } = harness();
    await drive(session, ["Si", "5,5", "3", "0"], "ONE LINE");
    const [e] = texts(drawing);
    expect(e!.wrapWidth, "a single-line text has NO wrap width").toBeUndefined();
    expect(e!.at).toEqual({ x: 5, y: 5 });
    expect(e!.vAlign).toBe("baseline");
    expect(e!.height).toBe(3);
    expect(useSettingsStore.getState().drafting.textSingleLine, "the keyword is the bar's toggle").toBe(true);
    expect(log.some((l) => l.startsWith("Single-line text"))).toBe(true);
  });

  it("⛔ the bar's setting alone makes TEXT single-line, and `Box` switches back", async () => {
    useSettingsStore.getState().setDrafting({ textSingleLine: true });
    const { drawing, session } = harness();
    await drive(session, ["B", "0,20", "30,0"], "BOXED AGAIN");
    expect(texts(drawing)[0]!.wrapWidth).toBe(30);
    expect(useSettingsStore.getState().drafting.textSingleLine).toBe(false);
  });

  it("⚠ `S` alone is ambiguous with `Style` and is NOT taken as either", async () => {
    const { drawing, session } = harness();
    await drive(session, ["S", "0,20", "30,0"], "NOTE");
    expect(useSettingsStore.getState().drafting.textSingleLine).toBe(false);
    expect(texts(drawing)[0]!.wrapWidth).toBe(30);
  });
});

/**
 * ⛔⛔ The current B / I / U REACH the next text — they were stored and read by
 * nothing, which is the defect `currentStateHasConsumers.test.ts` names.
 */
describe("⛔ the CURRENT marks reach the text TEXT makes", () => {
  it("⛔ a current BOLD makes the next text bold", async () => {
    const { drawing, session } = harness();
    drawing.currentTextStyle = { ...drawing.currentTextStyle, bold: true };
    await drive(session, ["0,10", "30,0"], "NOTE");
    expect(texts(drawing)[0]!.runs).toEqual([{ from: 0, to: 4, bold: true }]);
  });

  it("⚠ current marks that are OFF write nothing — they never un-bold a bold style", async () => {
    const { drawing, session } = harness();
    await drive(session, ["0,10", "30,0"], "NOTE");
    expect(texts(drawing)[0]!.runs).toBeUndefined();
  });
});

// ─── the round trip ─────────────────────────────────────────────────────────

/** Every entity record's type in a DXF's ENTITIES section. */
function dxfEntityTypes(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex((l, i) => l.trim() === "ENTITIES" && lines[i - 1]?.trim() === "2");
  const out: string[] = [];
  for (let i = at + 1; i + 1 < lines.length; i += 2) {
    if (lines[i]!.trim() !== "0") continue;
    const type = lines[i + 1]!.trim();
    if (type === "ENDSEC") break;
    out.push(type);
  }
  return out;
}

/** Every TEXT (0x01) and MTEXT (0x2c) object in a DWG, by type. */
function dwgTextTypes(bytes: Uint8Array): string[] {
  const system = readDwgSystemHeader(bytes)!;
  const pages = readDwgPageMap(bytes, system.pageMapAddress)!;
  const sections = readDwgSectionMap(bytes, pages.find((p) => p.number === system.sectionMapId)!.address)!;
  const grab = (name: string) => assembleDwgSection(bytes, pages, sections.find((s) => s.name === name)!)!;
  const objects = grab("AcDb:AcDbObjects");
  const out: string[] = [];
  for (const row of readDwgObjectMap(grab("AcDb:Handles"))!) {
    const p = readDwgObjectPreamble(objects.subarray(row.offset, row.offset + 32), 0, true)!;
    if (p.type === 0x01) out.push("TEXT");
    if (p.type === 0x2c) out.push("MTEXT");
  }
  return out.sort();
}

describe("⛔⛔ DXF and DWG keep the RIGHT RECORD — MTEXT for a box, TEXT for a line", () => {
  /** One boxed text and one single-line text, both made by the command. */
  async function drawnBoth(): Promise<Drawing> {
    const { drawing, session } = harness();
    await drive(session, ["0,50", "40,30"], "A BOXED NOTE THAT WRAPS");
    await drive(session, ["Si", "0,0", "2.5", "0"], "ONE LINE");
    expect(texts(drawing), "the command made both").toHaveLength(2);
    return drawing;
  }

  it("⛔⛔ DXF R2000: the box is an MTEXT with its column, the line a TEXT — and both come home as they left", async () => {
    const d = await drawnBoth();
    const { text } = exportDxf(d, "R2000");
    expect(dxfEntityTypes(text).sort()).toEqual(["MTEXT", "TEXT"]);

    let n = 0;
    const back = importDxf(text, () => `r${n++}`).entities.filter((e): e is TextEntity => e.type === "text");
    const box = back.find((e) => e.content === "A BOXED NOTE THAT WRAPS")!;
    const line = back.find((e) => e.content === "ONE LINE")!;
    expect(box.wrapWidth, "the box's width is MTEXT's group 41").toBe(40);
    expect(box.vAlign).toBe("top");
    expect(box.at).toEqual({ x: 0, y: 50 });
    expect(line.wrapWidth).toBeUndefined();
    expect(line.vAlign).toBe("baseline");

    // ⚠ And a SECOND trip does not drift the record type — the re-import is a
    //   Draft drawing the writer must classify exactly as before.
    const again = new Drawing("d2", "D2");
    for (const e of back) again.add(e);
    expect(dxfEntityTypes(exportDxf(again, "R2000").text).sort()).toEqual(["MTEXT", "TEXT"]);
  });

  it("⛔⛔ DWG: the box is an MTEXT carrying its column, the line a TEXT", async () => {
    const d = await drawnBoth();
    const out = exportDwg(d, { now: new Date(Date.UTC(2026, 8, 29)) });
    expect(dwgTextTypes(out.bytes!)).toEqual(["MTEXT", "TEXT"]);
    expect(Object.fromEntries(out.approximated), "nothing about either text was approximated").toEqual({});

    let n = 0;
    const back = importDwg(out.bytes!, () => `g${n++}`)!.entities.filter((e): e is TextEntity => e.type === "text");
    const box = back.find((e) => e.content === "A BOXED NOTE THAT WRAPS")!;
    const line = back.find((e) => e.content === "ONE LINE")!;
    expect(box.wrapWidth).toBe(40);
    expect(box.vAlign).toBe("top");
    expect(line.wrapWidth).toBeUndefined();
    expect(line.vAlign).toBe("baseline");
  });
});
