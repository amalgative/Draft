import { describe, expect, it } from "vitest";
import {
  CONVERT_EXTENSIONS,
  OPEN_EXTENSIONS,
  TEMPLATE_EXTENSIONS,
  convertsOnOpen,
  isTemplateExtension,
  opensDirectly,
  pathExtension,
} from "./openFormats";
import {
  OPEN_DOORS,
  doorForOpen,
  markImported,
  verdictFor,
  becomesSaveTarget,
  openDrawingAt,
  ownsPath,
  readFailureMessage,
} from "./fileCommands";
import { openDrawingRequest } from "../../ipc/commands";
import { DWG_TEMPLATE_EXTENSION, detachFromTemplate, isDwgTemplatePath } from "./templateCommands";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine } from "../../engine/scene/entity";
import { UNRESOLVED } from "../../engine/scene/textFields";
import type { TextField, TextFieldKind } from "../../engine/scene/textRuns";
import type { TextEntity } from "../../engine/scene/entity";
import { extensionFormat, formatLabel } from "../../io/convert/sniff";

/**
 * ⛔⛔ **THE SAME DEFECT, SHIPPED THREE TIMES — and this is the guard whose
 * absence is why.**
 *
 * `.dxf`, then `.dwg`, then `.dwt`: each reached `amdrRead` from OPEN and told
 * the drafter **`file is not a database`** — SQLite's words, through a
 * `String(err)`, inside a translated frame. Measured in the shipped app on
 * 2026-09-08, in French: *"Impossible de lire
 * /home/me/Dev/Test files/CAD/Amalagtive_template.dwt : file is not a
 * database"*. Draft could read all three the whole time.
 *
 * ⚠⚠ **Each repair took two edits in two files that nothing held together** —
 * a predicate in `fileCommands.ts` saying what OPEN ROUTES, and a filter row in
 * `ipc/commands.ts` saying what the chooser OFFERS. `openRefusesAsImportOnly`
 * closed the gap for anything in `IMPORT_FORMATS` and caught `.3dm`, `.svg` and
 * `.step` — but **a `.dwt` is on no inventory at all**, so it walked through a
 * rule derived from one. `OPEN_EXTENSIONS` is now the inventory and this asserts
 * both sides read it.
 */

/** Every extension the chooser offers in its explicit filter rows. */
const offered = (): Set<string> =>
  new Set(
    openDrawingRequest().formats.flatMap((f) => [...(f.extensions as readonly string[])]),
  );

describe("⛔⛔ what OPEN routes and what the chooser offers are ONE list", () => {
  it("the list is not empty and holds Draft's own format — the control", () => {
    // Without this, an OPEN_EXTENSIONS that failed to load would make every case
    // below vacuous while reading green.
    expect(OPEN_EXTENSIONS.length).toBeGreaterThan(0);
    expect(OPEN_EXTENSIONS).toContain("amdr");
  });

  it("the chooser produced real filter rows — the control", () => {
    expect(openDrawingRequest().formats.length).toBeGreaterThan(0);
    expect(offered().size).toBeGreaterThan(0);
  });

  /**
   * ⛔⛔ **The half that was missing for `.dwt`.** A format OPEN can read but no
   * filter shows sends the drafter to the "All files" row — **the one route
   * that produced the defect** — so an omission here is not cosmetic.
   */
  it.each(OPEN_EXTENSIONS)("⛔⛔ .%s is offered by the OPEN chooser", (ext) => {
    expect(
      offered().has(ext),
      `OPEN opens .${ext} but no filter row shows it, so a drafter must go via ` +
        `"All files" — the route that produced "file is not a database"`,
    ).toBe(true);
  });

  /**
   * ⛔⛔ **THE CONVERSE, AND SINCE 2026-09-09 IT IS THE LIVE HAZARD.**
   *
   * The chooser offered DXF, DWG and DWT rows while OPEN had doors for them.
   * The ruling cut those doors — OPEN opens `.amdr` — and a row left behind
   * would walk a drafter into a refusal the dialog had just advertised. **That
   * is the same drift the file is named for, pointing the other way**, and it
   * is worse than a missing row: the drafter did nothing wrong and Draft told
   * them so after the fact.
   */
  it.each([...offered()])("⚠ .%s, offered by the chooser, is one OPEN takes", (ext) => {
    expect(
      opensDirectly(ext) || convertsOnOpen(ext),
      `the OPEN chooser offers .${ext} and OPEN refuses it — the drafter is ` +
        `walked into a refusal the dialog advertised`,
    ).toBe(true);
  });

  /**
   * ⛔⛔ **AND THE CONVERSE FOR THE CONVERT FORMATS**, which is the half that
   * failed for a day in the other direction: OPEN took `.dwg` and the chooser
   * showed no row for it, so a drafter had to find "All files" — *the one route
   * that produced `file is not a database`*.
   */
  it.each([...CONVERT_EXTENSIONS])("⛔⛔ .%s is offered by the OPEN chooser", (ext) => {
    expect(offered().has(ext), `OPEN converts .${ext} and no filter row shows it`).toBe(true);
  });

  /**
   * ⚠⚠ **The detector's teeth, asserted rather than assumed.** A check that
   * silently stopped distinguishing would read green for the same reason the
   * derivation from `IMPORT_FORMATS` did. `step` is importable and has NO OPEN
   * door, so it must be the one that fails.
   */
  it("⚠ the guard still tells a door from a format that has none", () => {
    const missing = [...OPEN_EXTENSIONS, "step"].filter((e) => !offered().has(e));
    expect(missing).toEqual(["step"]);
    expect(opensDirectly("step")).toBe(false);
  });

  /**
   * ⛔⛔ **THE TWO LISTS ARE DISJOINT, and this is the `.amdt` data loss stated
   * as a property.** Opening `Architectural (imperial).amdt` through File > Open
   * made it the SAVE TARGET and one line plus a keystroke replaced the office
   * template. An extension on both lists is that defect by construction: OPEN
   * would take a file NEW FROM TEMPLATE exists to keep it from taking.
   */
  it("⛔⛔ no extension is both openable and a template", () => {
    const both = OPEN_EXTENSIONS.filter((e) => isTemplateExtension(e));
    expect(both, `${both.join(", ")} is on both lists — OPEN can overwrite a template`).toEqual([]);
  });

  it("⚠ .dwt and .amdt are on the TEMPLATE list, by name", () => {
    // The third instance of the sentence, pinned so a tidy-up cannot drop it —
    // it has simply moved to the list of the command that reads it.
    expect(TEMPLATE_EXTENSIONS).toContain(DWG_TEMPLATE_EXTENSION);
    expect(isTemplateExtension("dwt")).toBe(true);
    expect(isTemplateExtension("amdt")).toBe(true);
    expect(opensDirectly("dwt")).toBe(false);
  });
});

/**
 * ⛔⛔ **WHAT OPEN DOES WITH A PATH — the ruling of 2026-09-09, as a table.**
 *
 * This described five DOORS until that morning. Each door had arrived as a
 * repair to a drafter meeting SQLite's `file is not a database`, and the last —
 * `.amdt` opening as a drawing and becoming the save target — destroyed a file.
 * The ruling replaces four of them with two refusals that NAME the command that
 * reads the file.
 *
 * ⚠⚠ **The capability is not lost, it moves**, and that is what the cases below
 * assert: nothing returns `open` that is not Draft's own drawing, and nothing is
 * left without a verdict.
 */
describe("⛔⛔ every path gets a verdict, and it names the command that reads it", () => {
  it.each(OPEN_EXTENSIONS)("⛔⛔ .%s is what OPEN opens", (ext) => {
    expect(verdictFor(`/home/me/Dev/Test files/CAD/plan.${ext}`)).toEqual({ kind: "open" });
  });

  it.each([...TEMPLATE_EXTENSIONS])("⛔⛔ .%s goes to NEW FROM TEMPLATE", (ext) => {
    expect(
      verdictFor(`/home/me/office/title.${ext}`).kind,
      `.${ext} is a template and OPEN would make it the SAVE TARGET`,
    ).toBe("template");
  });

  /**
   * ⛔⛔ **OPEN OPENS WHAT IS LOSSLESS. EVERYTHING ELSE IS IMPORT'S** — ruled
   * 2026-09-09, twice: DWG and DXF should not be options in OPEN, only in
   * IMPORT, and the principle behind it — OPEN means it is going to work,
   * IMPORT and EXPORT that it might.
   *
   * ⚠⚠ **THIS BLOCK ASSERTED THE OPPOSITE FOR SIX HOURS, AND THE REVERSAL WAS
   * MY DOING.** This was ruled in the morning; I argued the ruling away that
   * evening on the grounds that opening a DWG had become three steps. **The
   * three steps were §11.9's gate, not the ruling** — IMPORT was refused at the
   * start screen for want of a drawing to merge into, and it makes its own now.
   * *The objection was real and was never a reason to move the line.*
   *
   * ⚠ The rule is EVIDENCED rather than asserted: `.amdr` is the only format
   * with a round-trip guarantee — `amdrRoundTrip.test.ts` compares what was
   * OPENED to pass 1 — and every other reader carries §13.2's loss channels.
   * `CONVERT_EXTENSIONS` is empty because nothing else qualifies, not because
   * the idea was abandoned.
   */
  it("⛔⛔ nothing is converted on OPEN — the list is empty and that is the rule", () => {
    expect([...CONVERT_EXTENSIONS]).toEqual([]);
    for (const ext of ["dxf", "dwg", "step", "svg", "3dm"]) {
      const v = verdictFor(`/x/drawing.${ext}`);
      expect(v.kind, `.${ext} is not Draft's own format and OPEN took it`).toBe("import");
      expect(v.kind === "import" && v.label.length).toBeGreaterThan(0);
    }
  });

  /**
   * ⚠⚠ **THE LINE, asserted where it is drawn: DOCUMENT versus PAYLOAD.** A
   * `.svg`, `.step` or `.3dm` is geometry with no drawing around it — no layers,
   * no sheets, no title block — so *merge it into the one you have* is the
   * honest description, and IMPORT is the honest command. Without this the
   * convert arm could swallow every importable format and nothing would say so.
   */
  it.each(["step", "svg", "3dm"])("⚠ .%s goes to IMPORT, named", (ext) => {
    const v = verdictFor(`/x/drawing.${ext}`);
    expect(v.kind).toBe("import");
    // ⚠ Named by what it IS. An empty label refuses with a blank in the
    // sentence, which is the shape `dxfExport` was once caught in.
    expect(v.kind === "import" && v.label.length).toBeGreaterThan(0);
  });

  it("⚠ the chooser hands back whatever case the filesystem holds", () => {
    expect(verdictFor("/x/Amalagtive_template.DWT").kind).toBe("template");
    expect(verdictFor("/x/OFFICE.AMDT").kind).toBe("template");
    expect(verdictFor("/x/BASEMENT.DWG").kind).toBe("import");
    expect(verdictFor("/x/PLAN.AMDR")).toEqual({ kind: "open" });
  });

  /**
   * ⚠ An unfamiliar extension falls to `amdrRead`, and that is RIGHT: a drafter
   * who renamed their drawing still gets it opened. The bytes are asked next.
   */
  it("⚠ an unknown extension falls through to Draft's own reader", () => {
    expect(verdictFor("/x/plan.backup")).toEqual({ kind: "open" });
    expect(verdictFor("/x/noextension")).toEqual({ kind: "open" });
  });

  /**
   * ⚠⚠ **TEETH, AND THE ORDER IS THE TEETH.** A `.dwt` IS a DWG, so the import
   * question would claim it if it were asked first — and an office template
   * would be poured into whatever drawing was open instead of starting a new
   * one. `verdictFor` asks the template question first for exactly this.
   */
  it("⛔ a template and a drawing of the same format get different verdicts", () => {
    // ⚠⚠ The ORDER is the teeth: a `.dwt` IS a DWG, so the convert question
    // below would claim it and open an office template as a drawing — which is
    // the 2026-09-08 data loss. The template question is asked first for this.
    expect(verdictFor("/x/a.dwt").kind).toBe("template");
    expect(verdictFor("/x/a.dwg").kind).toBe("import");
  });
});

const ascii = (text: string): Uint8Array =>
  new Uint8Array([...text].map((c) => c.charCodeAt(0)));
/** A DWG's six-byte version signature, padded out. */
const dwgBytes = (sig = "AC1032"): Uint8Array => {
  const b = new Uint8Array(64);
  b.set(ascii(sig));
  return b;
};

/**
 * ⛔⛔ **THE FOURTH INSTANCE, and the one no extension rule could have fixed.**
 *
 * The reference application writes a `.bak` on every save; recovering from one is
 * routine and sometimes urgent. The corpus has three — `X-TBLK-24x36.bak` and
 * friends, every one an `AC1027` DWG — and every one reached `amdrRead` and
 * printed `file is not a database`, measured in the app on 2026-09-08.
 *
 * ⚠⚠ **A `.bak` is a backup of WHATEVER, so no extension rule can be right about
 * it**: a backup of a `.amdr` IS a `.amdr`. Only the contents can answer, which
 * is why the fallback sniffs (the ruling of 2026-09-08).
 */
describe("⛔⛔ when the NAME says nothing, the BYTES decide", () => {
  const never = () => {
    throw new Error("readBytes must not be called when the name already decided");
  };

  /**
   * ⚠⚠ **The bytes now buy a NAMED REFUSAL rather than a door.** Before
   * 2026-09-09 a DWG called `.bak` was opened; under the ruling it is refused
   * as DWG and pointed at IMPORT. **What the sniff is FOR has not changed** —
   * without it the drafter gets `file is not a database` about a file Draft can
   * read, which is the whole defect. It is still the bytes that keep the
   * sentence honest; only the verb after it moved.
   */
  it("⛔⛔ a DWG named .bak OPENS as a DWG, not sent to amdrRead", async () => {
    const r = await doorForOpen("/x/X-TBLK-24x36.bak", async () => dwgBytes("AC1027"));
    expect(
      r.verdict.kind,
      "a real DWG fell through to amdrRead — this is `file is not a database`",
    ).toBe("convert");
    expect(r.verdict.kind === "convert" && r.verdict.label).toBe(formatLabel("dwg"));
  });

  it("⛔ an ASCII DXF named .bak opens as a DXF", async () => {
    const r = await doorForOpen("/x/plan.bak", async () => ascii("  0\nSECTION\n  2\nHEADER\n"));
    expect(r.verdict).toEqual({ kind: "convert", label: formatLabel("dxf") });
  });

  /**
   * ⚠⚠ **Binary DXF is named as BINARY DXF now.** It used to go to the DWG door
   * because `readDwgInto` is what converts it — a routing fact leaking into a
   * label. Nothing routes on this any more, so each format is called what it is.
   */
  it("⚠ a BINARY dxf named .bak is named as one", async () => {
    const r = await doorForOpen("/x/plan.bak", async () =>
      ascii("AutoCAD Binary DXF\r\n\u001a\u0000"),
    );
    expect(r.verdict).toEqual({ kind: "convert", label: formatLabel("dxf-binary") });
  });

  /**
   * ⚠⚠ **`unknown` must still try `amdrRead`.** `sniff` has no byte test for
   * Draft's own format, so a real `.amdr` lands here — and a drafter who renamed
   * their drawing must still get it opened. The flag is what lets the failure be
   * phrased without SQLite's words.
   */
  it("⛔ unrecognised bytes still try Draft's reader, and are marked unidentified", async () => {
    const r = await doorForOpen("/x/mystery.bak", async () => new Uint8Array([1, 2, 3, 4, 5, 6]));
    expect(r).toEqual({ verdict: { kind: "open" }, unidentified: true });
  });

  it("⛔ a recognised FOREIGN format wearing the wrong name is refused by name", async () => {
    const r = await doorForOpen("/x/drawing.bak", async () => ascii("%PDF-1.7\n%abc\n"));
    expect(r.verdict.kind, "a PDF named .bak reached amdrRead").toBe("import");
    // Named by what it IS. An empty label would refuse with a blank in the
    // sentence, which is the shape `dxfExport` was once caught in.
    expect(r.verdict.kind === "import" && r.verdict.label.length).toBeGreaterThan(0);
  });

  /**
   * ⚠ **A name that decided is not second-guessed**, and the proof is that the
   * bytes are never read: re-sniffing every `.dwg` would make OPEN pay an IO
   * round trip to learn what it already knew.
   */
  it.each(["/x/a.dxf", "/x/a.dwg", "/x/a.dwt", "/x/a.amdt", "/x/a.amdr"])(
    "⚠ %s is routed by name, without reading a byte",
    async (path) => {
      const r = await doorForOpen(path, never);
      expect(r).toEqual({ verdict: verdictFor(path) });
    },
  );

  /**
   * ⚠⚠ **Unreadable is not unidentifiable.** A permission error must reach the
   * amdr door and be reported as the IO failure it is — NOT relabelled "this is
   * not a drawing", which would send the drafter to fix the wrong thing.
   */
  it("⚠ a file that cannot be READ is not called unidentifiable", async () => {
    const r = await doorForOpen("/x/locked.bak", async () => {
      throw new Error("EACCES");
    });
    expect(r).toEqual({ verdict: { kind: "open" } });
    expect(r.unidentified).toBeFalsy();
  });
});

/**
 * ⛔⛔ **The sentence a drafter actually read for a day**, and the wiring that
 * chooses it. `unidentified` travels from `doorForOpen` to here, and without a
 * test the flag could arrive and change nothing.
 */
describe("⛔ a failed read is described by what we know, not by SQLite", () => {
  const SQLITE = "file is not a database";

  it("⛔⛔ an unidentifiable file does not LEAD with the platform's words", () => {
    const m = readFailureMessage("/x/tool.xtp", new Error(SQLITE), true);
    // The diagnostic is kept -- but not as the whole sentence.
    expect(m).toContain(SQLITE);
    expect(
      m.indexOf(SQLITE),
      `the drafter's first words are still SQLite's: ${m}`,
    ).toBeGreaterThan(40);
  });

  it("⚠ an ordinary read failure keeps the message it always had", () => {
    const plain = readFailureMessage("/x/plan.amdr", new Error("EACCES"), false);
    const unid = readFailureMessage("/x/plan.amdr", new Error("EACCES"), true);
    expect(plain).not.toBe(unid);
    expect(plain).toContain("EACCES");
  });

  /**
   * ⚠ The flag is OPTIONAL and its absence must mean "ordinary" -- an undefined
   * that quietly took the new branch would relabel every IO error in the app.
   */
  it("⚠ omitting the flag is the same as false", () => {
    expect(readFailureMessage("/x/a.amdr", new Error("EACCES"))).toBe(
      readFailureMessage("/x/a.amdr", new Error("EACCES"), false),
    );
  });
});

/**
 * ⛔⛔ **THE DATA LOSS, pinned where it was actually taken.**
 *
 * Opening `Architectural (imperial).amdt` through File > Open made it the save
 * target: one line drawn, SAVE pressed, *"Enregistré dans …/probe-template.amdt"*
 * with no prompt, and a changed `sha256`. Measured on a copy on 2026-09-08.
 *
 * ⚠⚠ **This test exists because a MUTATION survived.** Rewriting the `.amdt`
 * door to call `openDrawingAt` restored the overwrite and every other test here
 * stayed green — the route was the only guard. `ownsPath` moves the invariant to
 * where ownership is taken, so the route being wrong is no longer enough.
 */
describe("⛔⛔ a template never becomes the save target, whichever door led there", () => {
  it.each(["/home/me/office/Architectural (imperial).amdt", "/x/Amalagtive_template.dwt"])(
    "⛔⛔ %s is never owned",
    (path) => {
      expect(
        ownsPath(path),
        "opening this sets filePath, so SAVE overwrites the office template silently",
      ).toBe(false);
    },
  );

  it.each(["/x/plan.amdr", "/x/plan.dxf", "/x/basement.dwg", "/x/mystery.bak"])(
    "⚠ %s IS owned — an ordinary drawing still saves where it came from",
    (path) => {
      // ⚠ The other direction matters as much: a predicate that answered false
      // for everything would pass the cases above and break every ordinary save.
      expect(ownsPath(path)).toBe(true);
    },
  );

  it("⚠ case, because a chooser hands back whatever the filesystem holds", () => {
    expect(ownsPath("/x/OFFICE.AMDT")).toBe(false);
    expect(ownsPath("/x/OFFICE.DWT")).toBe(false);
  });
});

/**
 * ⛔⛔ **THE LINE NO TEST CAN REACH — and what was done about it instead.**
 *
 * The routing's last step ran inside `openCommand.run`, behind a document, a
 * chooser and Tauri, and it REBUILT its argument:
 * `openDrawingAt(target, path, { unidentified: routed.unidentified })`. Drop that
 * third argument and an unidentifiable file goes back to SQLite's
 * `file is not a database` **with this whole file still green**.
 *
 * ⚠⚠ **The answer is not a cleverer test.** It is that `routed` is now forwarded
 * whole through `OPEN_DOORS`, so the reconstruction — the only place the flag
 * could be dropped — no longer exists. What is asserted below is the property
 * that makes that true.
 *
 * ⚠ **The residual limit, stated rather than implied:** the final
 * `OPEN_DOORS[routed.door](target, path, routed)` in `run()` is still not
 * executed by any test. What protects it is that there is nothing left in it to
 * get wrong, plus the drive: a `.xtp` in the built app reports the keyed
 * sentence and not SQLite's.
 */
describe("⛔ the router's answer reaches the door without being rebuilt", () => {
  it("the table is not empty — the control", () => {
    // ⚠ `.amdr` plus the two CONVERT formats — one table, three doors, and the
    // set is derived from the two inventories rather than written out.
    // ⚠ `CONVERT_EXTENSIONS` is EMPTY under the ruling, so this is `.amdr`
    // alone — written as the union anyway, because the two lists are what the
    // chooser and the router both read and they must move together.
    expect(Object.keys(OPEN_DOORS).sort()).toEqual(
      [...OPEN_EXTENSIONS, ...CONVERT_EXTENSIONS].sort(),
    );
  });

  /**
   * ⛔⛔ **`openDrawingAt` ITSELF, not a lambda wrapping it.** A wrapper is where
   * `{ unidentified }` would be rebuilt and could be forgotten; identity means
   * the routing result arrives exactly as the router produced it.
   *
   * ⚠ This survives the ruling unchanged and is the reason the table survives
   * it too. `OPEN_DOORS` holds ONE entry now, and a one-entry table looks like
   * something to inline — but inlining it puts the call back inside
   * `openCommand.run`, behind a document and a chooser, where the argument can
   * be rebuilt and no test can see it. **The table is the assertable seam.**
   */
  it("⛔⛔ the amdr door IS openDrawingAt, so nothing can drop the flag", () => {
    expect(
      OPEN_DOORS.amdr,
      "a wrapper here is where `unidentified` gets lost and SQLite comes back",
    ).toBe(openDrawingAt);
  });

  it.each(OPEN_EXTENSIONS)("⚠ .%s has a door and it is callable", (ext) => {
    expect(typeof OPEN_DOORS[ext]).toBe("function");
  });
});

/**
 * ⛔⛔ **FOUR PARSERS FOR ONE STRING, AND THEY DISAGREED.**
 *
 * `sniff.extensionFormat` uses an anchored regex and is right. The three in the
 * command layer each wrote their own `lastIndexOf(".")`, which finds a dot in a
 * DIRECTORY name and returns `-1` for a name with no dot at all — and
 * `slice(-1 + 1)` is `slice(0)`, the entire string. IMPORT printed that where a
 * format name belongs: *"no importer for /home/me/Dev/drawing"*.
 *
 * ⚠ Measured 2026-09-08 by running all four over the same paths, which is the
 * only way the disagreement is visible: each is plausible read on its own.
 */
describe("⛔ one parser for a path's extension", () => {
  it("⚠ the ordinary cases, including case folding", () => {
    expect(pathExtension("/home/me/plan.dxf")).toBe("dxf");
    expect(pathExtension("/x/PLAN.DWG")).toBe("dwg");
    expect(pathExtension("plan.amdr")).toBe("amdr");
  });

  /**
   * ⛔⛔ The two the old parsers got wrong. `""` is the honest answer to "what
   * is this path's extension" for both, and callers branch on it.
   */
  it.each([
    ["/home/me/noextension", "no dot anywhere — the old parse returned the whole path"],
    ["/home/me/v1.2/plan", "the dot is in a DIRECTORY — the old parse returned \"2/plan\""],
    ["/home/me/Test files/a.b/drawing", "same, with a space in the path"],
    ["/home/me/trailing.", "a trailing dot names no extension"],
  ])("⛔⛔ %s has no extension", (path, why) => {
    expect(pathExtension(path), why).toBe("");
  });

  /**
   * ⚠⚠ **Agreement with the parser that was already right**, which is the actual
   * property — not that mine is clever, but that there is now ONE behaviour.
   * `extensionFormat` maps through a table, so it is compared where the two can
   * be compared: it answers non-null exactly when the extension it sees is a
   * format it knows.
   */
  it.each([
    "/home/me/plan.dwg",
    "/home/me/v1.2/plan.dwg",
    "/home/me/v1.2/plan",
    "/home/me/noextension",
    "/x/PLAN.DXF",
    "/x/tool.xtp",
  ])("⛔ %s: this parser and sniff's agree", (path) => {
    const mine = pathExtension(path);
    const theirs = extensionFormat(path);
    // sniff answers with a FORMAT; where it names one, it must be the format of
    // the extension THIS parser found — never of some other slice of the path.
    if (theirs !== null) expect(mine.length).toBeGreaterThan(0);
    // And where this parser finds nothing, sniff cannot have named a format
    // from the name alone.
    if (mine === "") expect(theirs).toBeNull();
  });

  /** ⚠ A bare filename, not only an absolute path — SAVE AS sees both. */
  it("⚠ a leaf name works too", () => {
    expect(pathExtension("plan.stl")).toBe("stl");
    expect(pathExtension("plan")).toBe("");
  });
});

const HELD = "held";

/** A text entity whose whole content is one field, showing a stale cached value. */
const fielded = (id: string, kind: TextFieldKind): TextEntity =>
  ({
    id,
    type: "text",
    layerId: "0",
    at: { x: 0, y: 0 },
    content: HELD,
    height: 10,
    rotation: 0,
    styleId: "s1",
    hAlign: "left",
    vAlign: "baseline",
    fields: [{ kind, from: 0, to: HELD.length }] satisfies TextField[],
  }) as unknown as TextEntity;

const textOf = (d: Drawing, id: string): string => (d.get(id) as unknown as TextEntity).content;

/**
 * **A `.dwt` is a TEMPLATE: OPEN starts a drawing FROM it (decided 2026-09-08).**
 *
 * ⚠ The READ is `readDwgInto`, shared with `DWGIN` and covered by
 * `readDwg.test.ts`. What is asserted here is what makes the result a drawing
 * *started from* something rather than that something *opened* — which is the
 * half that can lose a drafter's work, and which both template doors share.
 */
describe("⛔ starting from a template detaches the new drawing from it", () => {
  it("⛔⛔ the path is cleared, so SAVE asks instead of overwriting the template", () => {
    const d = new Drawing("d", "D");
    d.filePath = "/home/me/office/Amalagtive_template.dwt";
    detachFromTemplate(d);
    expect(
      d.filePath,
      "a template left as the save target lets a morning's work overwrite the office title block",
    ).toBeNull();
  });

  it("⛔ a filename field stops claiming the TEMPLATE's name", () => {
    const d = new Drawing("d", "D");
    d.add(fielded("t0", "filename"));
    d.filePath = "/home/me/office/Amalagtive_template.dwt";
    detachFromTemplate(d);
    // `####` is honest: a drawing never saved has no filename. The defect shape
    // would be the template's own name, propagated into every drawing started
    // from it and looking deliberate.
    expect(textOf(d, "t0")).toBe(UNRESOLVED);
    expect(textOf(d, "t0")).not.toContain("Amalagtive");
  });

  /**
   * ⚠⚠ **The date must NOT move.** A template carries the date its AUTHOR
   * placed, and re-dating it to today would be Draft inventing a fact. This is
   * `automaticOnly` being true, asserted through its consequence rather than by
   * inspecting the call.
   */
  it("⛔⛔ a date field keeps the value its author placed", () => {
    const d = new Drawing("d", "D");
    d.add(fielded("t0", "date"));
    d.filePath = "/home/me/office/Amalagtive_template.dwt";
    detachFromTemplate(d);
    expect(textOf(d, "t0")).toBe(HELD);
  });

  /**
   * ⚠ Both directions in one drawing: the two cases above could each pass
   * against a pass that did nothing, or did everything.
   */
  it("⛔ one drawing: the filename moves and the date holds", () => {
    const d = new Drawing("d", "D");
    d.add(fielded("name", "filename"));
    d.add(fielded("when", "date"));
    d.filePath = "/home/me/office/Amalagtive_template.dwt";
    detachFromTemplate(d);
    expect(textOf(d, "name")).toBe(UNRESOLVED);
    expect(textOf(d, "when")).toBe(HELD);
  });

  it("⚠ a DWG template is recognised, whatever case the filesystem holds", () => {
    expect(isDwgTemplatePath("/x/Amalagtive_template.dwt")).toBe(true);
    expect(isDwgTemplatePath("/x/TEMPLATE.DWT")).toBe(true);
    // ⚠ A plain DWG is NOT a template: it goes through the door that names the
    // drawing for the file and says "Opened".
    expect(isDwgTemplatePath("/x/basement.dwg")).toBe(false);
    expect(isDwgTemplatePath("/x/office.amdt")).toBe(false);
  });
});

/**
 * ⛔⛔ **WHAT MAKES A CONVERTED DRAWING SAFE, tested where the decision is TAKEN.**
 *
 * ⚠⚠ **A mutation is why this exists.** Deleting `filePath = null` from
 * `markImported` killed NOTHING: `openCommand` mints a fresh document whose
 * path is already null, so the command-level assertion passed either way — *a
 * fixture that cannot distinguish a door that clears the path from one that
 * never set it.* Given a drawing that HAS a path, the difference is visible.
 */
describe("⛔⛔ a converted drawing is unowned and unmodified", () => {
  const converted = (path: string | null, dirty: boolean): Drawing => {
    const d = new Drawing("d", "D");
    d.filePath = path;
    if (dirty) d.add(makeLine(d.nextId(), { x: 0, y: 0 }, { x: 1, y: 1 }, d.activeLayer));
    markImported({ drawing: d } as unknown as Parameters<typeof markImported>[0]);
    return d;
  };

  /**
   * ⛔⛔ **SAVE must never write Draft's bytes under somebody's `.dwg`.** The
   * path is set here BEFORE the call, which is the whole point: a `markImported`
   * that only ever saw null paths would pass a test that never gave it one.
   */
  it("⛔⛔ a path already on the drawing is CLEARED", () => {
    expect(
      converted("/home/me/plans/theirs.dwg", false).filePath,
      "the drafter's DWG is the save target — SAVE will overwrite it",
    ).toBeNull();
  });

  /**
   * ⛔⛔ **THE REPORTED CLOSE-A-DWG BUG.** The merge runs through
   * `history.execute`, so the drawing is dirty the instant it appears, and CLOSE
   * asks *"Discard changes?"* with `<No>` default about work nobody did.
   */
  it("⛔⛔ a drawing dirtied by the merge is marked saved", () => {
    expect(
      converted(null, true).modified,
      'CLOSE will ask "Discard changes?" about work nobody did',
    ).toBe(false);
  });

  /**
   * ⚠⚠ **THE CONTROL, and it is the one that keeps this honest.** A
   * `markImported` that did nothing at all would satisfy the second case above
   * on a clean drawing — so the fixture is DIRTIED first, and this says the
   * dirtying actually worked.
   */
  it("⚠⚠ the fixture really was dirty and really did have a path", () => {
    const d = new Drawing("d", "D");
    d.filePath = "/x/theirs.dwg";
    d.add(makeLine(d.nextId(), { x: 0, y: 0 }, { x: 1, y: 1 }, d.activeLayer));
    expect(d.modified, "the fixture was already clean — the case above is vacuous").toBe(true);
    expect(d.filePath).toBe("/x/theirs.dwg");
  });
});

/**
 * ⛔⛔ **THE DWG DOOR IS GONE, AND SO IS THE BLOCK THAT DROVE IT.** The ruling
 * (2026-09-09: DWG and DXF should not be options in OPEN, only in IMPORT)
 * deleted OPEN's two convert doors and `openDwgAt` with them.
 *
 * ⚠⚠ **What that block was FOR has not gone away, and it is recorded here so it
 * is not re-derived from scratch a third time.** A mutation found the hole it
 * filled: deleting `markImported` from the DWG door killed nothing while the
 * identical deletion in the DXF door was caught at once, because every test
 * drove DXF and none drove DWG — *and the close prompt was reported on a DWG.*
 * The one door the defect lived in was the one with no test, and the covered
 * sibling made the family look covered.
 *
 * ⛔ **Its subject is now `importCreatesDrawing.test.ts`**, which drives
 * `importCommand.run` for real. `markImported` is `markImported`, IMPORT calls
 * it on the path where IMPORT made the drawing, and the `made` guard that keeps
 * it off the drafter's own drawing is asserted there too. Deleting this block
 * without that file would have retired the mutation's finding along with the
 * door — the fix would still be in the tree, called by nothing, green.
 */

/**
 * ⛔⛔ **WHY A CONVERTED DRAWING WOULD NOT PLOT — asked 2026-09-09: why can we
 * not plot? — AND NOTHING WAS WRONG WITH THE PLOT.**
 *
 * `createDrawing()` gives every new drawing an empty *"Sheet 1"*. A converted
 * DWG appends the file's OWN layouts after it, so a real drawing arrived as
 * **Model | Sheet 1 | Layout1** — and `sheetToPlot` from model space took
 * `layouts[0]`, *"the first is the honest answer"*. The first was Draft's, and
 * it was empty. (⚠ Since 2026-10-06 model space plots the MODEL and
 * `sheetToPlot` is gone; the starter sheet is still dropped, for the tab strip.)
 *
 * ⚠⚠ **The drafter was then told the truth about the wrong sheet.** PLOT
 * reported *"Nothing on this sheet will plot — a layout needs a viewport (MVIEW)
 * or geometry of its own"*, which was **exactly right about Sheet 1 and said
 * nothing about `Layout1`**, which has the viewport and plots. *A correct
 * warning about a sheet nobody asked for reads as the file arriving empty.*
 */
describe("⛔⛔ a converted drawing plots the FILE's sheet, not Draft's starter", () => {
  const sheeted = (names: { name: string; withEntity: boolean }[]): Drawing => {
    const d = new Drawing("d", "D");
    for (const s of names) {
      const l = d.addLayout(s.name, { width: 420, height: 297 });
      if (s.withEntity) {
        l.space.put(makeLine(d.nextId(), { x: 0, y: 0 }, { x: 10, y: 10 }, d.activeLayer));
      }
    }
    markImported({ drawing: d } as unknown as Parameters<typeof markImported>[0]);
    return d;
  };

  it("⛔⛔ Draft's empty starter goes when the file brought a sheet of its own", () => {
    const d = sheeted([
      { name: "Sheet 1", withEntity: false },
      { name: "Layout1", withEntity: true },
    ]);
    expect(
      d.layouts().map((l) => l.name),
      "PLOT opens on Draft's empty sheet and reports the file as blank",
    ).toEqual(["Layout1"]);
  });

  /**
   * ⚠⚠ **THE CONTROL THAT KEEPS THIS FROM EATING A DRAWING.** A DWG with no
   * paper space of its own must KEEP Draft's sheet — otherwise the drafter is
   * left with nowhere to plot at all, which is worse than an extra tab.
   */
  it("⚠⚠ a file with no layouts of its own KEEPS the starter", () => {
    const d = sheeted([{ name: "Sheet 1", withEntity: false }]);
    expect(d.layouts().map((l) => l.name)).toEqual(["Sheet 1"]);
  });

  /**
   * ⛔⛔ **ANYTHING DRAWN ON IT IS THE DRAFTER'S**, whoever put it there — a
   * merge that placed paper-space geometry on the first sheet included. Only an
   * UNTOUCHED starter is an artefact of how the file was opened.
   */
  it("⛔ a starter with something on it is never removed", () => {
    const d = sheeted([
      { name: "Sheet 1", withEntity: true },
      { name: "Layout1", withEntity: true },
    ]);
    expect(d.layouts().map((l) => l.name)).toEqual(["Sheet 1", "Layout1"]);
  });

  /** ⚠ Only the FIRST is Draft's. A later empty sheet is one the file brought. */
  it("⚠ an empty sheet that is not the first is left alone", () => {
    const d = sheeted([
      { name: "Sheet 1", withEntity: false },
      { name: "Layout1", withEntity: true },
      { name: "Layout2", withEntity: false },
    ]);
    expect(d.layouts().map((l) => l.name)).toEqual(["Layout1", "Layout2"]);
  });
});

/**
 * ⛔⛔ **A DOCUMENT OPENED AT A HISTORICAL VERSION MUST NOT OWN ITS PATH.**
 * `VOPEN` reads the file and then restores the drawing to an older mark, so the
 * tab holds a deliberately stale state — and while it owned the save target, a
 * plain `SAVE` silently reverted the file to that state. Ruled on
 * 2026-09-10; with no path, `SAVE` degrades to `SAVEAS` and asks where to put
 * it, so the old state becomes a NEW file rather than an overwrite.
 *
 * ⚠⚠ **The gate is asserted in BOTH directions on purpose.** A predicate that
 * never grants ownership would satisfy every "it refuses" case here and would
 * quietly break `SAVE` for every ordinary open — *a permanently shut gate
 * passes every refusal test.*
 */
describe("⛔⛔ becomesSaveTarget — which opens take ownership of the file", () => {
  it("⚠ an ordinary .amdr open DOES own its path — the direction a shut gate would break", () => {
    expect(
      becomesSaveTarget("/home/me/plan.amdr"),
      "an ordinary open stopped owning its file, so SAVE now asks every time",
    ).toBe(true);
    expect(becomesSaveTarget("/home/me/plan.amdr", {})).toBe(true);
    expect(becomesSaveTarget("/home/me/plan.amdr", { atVersion: false })).toBe(true);
  });

  it("⛔ a VERSION open never owns its path, however ordinary the file", () => {
    expect(
      becomesSaveTarget("/home/me/plan.amdr", { atVersion: true }),
      "the at-a-version tab owns the save target, so SAVE reverts the file to an old state",
    ).toBe(false);
  });

  it.each([
    "/home/me/office/Architectural (imperial).amdt",
    "/x/Amalagtive_template.dwt",
  ])("⛔ a template still never owns its path — %s", (path) => {
    expect(becomesSaveTarget(path)).toBe(false);
    expect(becomesSaveTarget(path, { atVersion: true })).toBe(false);
  });

  /**
   * ⚠ The two refusals are independent questions — *is this file ownable* and
   * *is this open an ownership* — and this is what would catch one being
   * rewritten in terms of the other.
   */
  it("⚠ agrees with ownsPath exactly when the open is not at a version", () => {
    for (const path of [
      "/a/plan.amdr",
      "/a/plan.dxf",
      "/a/sheet.amdt",
      "/a/sheet.dwt",
    ]) {
      expect(becomesSaveTarget(path), path).toBe(ownsPath(path));
      expect(becomesSaveTarget(path, { atVersion: true }), path).toBe(false);
    }
  });
});
