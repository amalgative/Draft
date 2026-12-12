import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PropertiesBar, barMode, heightOptions, markIsOn, withMark } from "./PropertiesBar";
import { Drawing } from "../engine/scene/drawing";
import { DEFAULT_APPEARANCE, makeLine, makeText, type Entity } from "../engine/scene/entity";
import { makeDimensionFields } from "../engine/scene/dimension";
import { segmentsIn } from "../engine/scene/textRuns";
import { registry } from "../commands/registry";

/**
 * §11.6a's text block on the properties bar — requested 2026-09-11: *also
 * show the current text with options: height, style, justification, B, I, U, top,
 * middle, bottom, etc., and the same for dim style.*
 *
 * ⚠⚠ **These test the NARROWING, not that a component rendered.** The bar's
 * other controls map over the whole selection, which is right for them —
 * `EntityBase` carries `layerId` and `color`, so every selected entity has one.
 * `height` and `hAlign` are fields only text has, and an unnarrowed `apply`
 * would write them onto a line through the spread. **The assertions below fail
 * if `texts`/`dims` are replaced by `selected`**, which is the mistake this
 * file exists to catch.
 *
 * ⚠ `renderToStaticMarkup` is the instrument `snapDiagramAria.test.tsx`
 * established and `hatchSwatch.test.tsx` reuses. Its limit is real and stated
 * there: no cascade, and **no interaction** — this repo has no testing-library,
 * so nothing here clicks anything. What a click does is verified by driving.
 */
/**
 * ⚠⚠ **`running` since §11.6c's quick bar (2026-10-07).** Row 2 shows only what
 * the running command and the selection ask for, so a test of the text block
 * with NOTHING selected has to say what is running — TEXT, here — or the block
 * is (correctly) not on the bar at all. A REAL registered command, so its
 * category is what the product reads; `propBarContext.test.ts` covers the
 * mapping itself, and `quickBar.test.tsx` the pinned "Show all" this static
 * harness cannot set (zustand serves its initial state under SSR).
 */
const bar = (build: (d: Drawing) => void, running?: string): string => {
  const d = new Drawing("d", "Test");
  build(d);
  const def = running === undefined ? null : registry.get(running);
  if (running !== undefined) expect(def, `${running} is not registered`).toBeDefined();
  return renderToStaticMarkup(<PropertiesBar drawing={d} session={def ? { activeCommand: def } : null} />);
};
const TEXT = "draw.text";
const DIM = "annotate.dimlinear";

/** The trigger text of the control with this aria-label. */
const shows = (markup: string, aria: string): string => {
  const at = markup.indexOf(`aria-label="${aria}"`);
  expect(at, `no control is labelled ${aria}`).toBeGreaterThan(-1);
  // Back up to the opening tag, then take the element's own text.
  const open = markup.lastIndexOf("<button", at);
  const close = markup.indexOf("</button>", at);
  return markup.slice(open, close).replace(/<[^>]*>/g, "");
};

/**
 * ⚠ The WHOLE opening tag. React emits `disabled=""` after `title`, which is
 * after `aria-label` — a first cut of this helper read only `<button` up to the
 * label and reported every control as enabled. **Three tests failed and the
 * product was right**, which is the useful way round.
 */
const disabled = (markup: string, aria: string): boolean => {
  const at = markup.indexOf(`aria-label="${aria}"`);
  expect(at, `no control is labelled ${aria}`).toBeGreaterThan(-1);
  const open = markup.lastIndexOf("<button", at);
  return markup.slice(open, markup.indexOf(">", at)).includes("disabled");
};

const text = (d: Drawing, id: string, opts: Parameters<typeof makeText>[5] = {}) => {
  const e = makeText(id, { x: 0, y: 0 }, "LABEL", 2.5, d.activeLayer, opts);
  d.add(e);
  return e;
};

describe("⛔ the text block acts on the TEXT in the selection", () => {
  it("shows a lone text's justification and vertical alignment", () => {
    const m = bar((d) => {
      text(d, "t1", { hAlign: "right", vAlign: "top" });
      d.setSelection(["t1"]);
    });
    expect(shows(m, "Text justification")).toContain("Right");
    expect(shows(m, "Vertical alignment")).toContain("Top");
  });

  /**
   * ⚠ `Varies` since 2026-09-29 — decided: *with several texts selected and
   * different fonts, show varies*. It was `—`, and the rule it enforces has not
   * moved: a mixed selection shows that it is mixed, never the first value.
   */
  it("⛔ shows `Varies` when two texts DISAGREE, rather than the first one's value", () => {
    const m = bar((d) => {
      text(d, "t1", { hAlign: "left" });
      text(d, "t2", { hAlign: "right" });
      d.setSelection(["t1", "t2"]);
    });
    expect(
      shows(m, "Text justification"),
      "a mixed selection that showed `Left` would be asserting something false about t2",
    ).toContain("Varies");
  });

  /**
   * ⛔⛔ **THE NARROWING, both directions.** A line has no justification, so the
   * control must be dead when only a line is selected — and must come alive for
   * the text in a MIXED selection, which is the case an unnarrowed `apply`
   * gets wrong by writing `hAlign` onto the line.
   */
  // ⚠ TEXT running over a selected line: the block is ON the bar (the command
  //   asks for it) and dead (nothing it could act on). Without a command it is
  //   not on the bar at all — `quickBar.test.tsx`.
  it("⛔ is DISABLED when the selection holds no text", () => {
    const m = bar((d) => {
      d.add(makeLine("l1", { x: 0, y: 0 }, { x: 1, y: 1 }, d.activeLayer));
      d.setSelection(["l1"]);
    }, TEXT);
    expect(disabled(m, "Text justification")).toBe(true);
    expect(disabled(m, "Text height")).toBe(true);
    expect(disabled(m, "Text style")).toBe(true);
  });

  it("⛔ is LIVE for the text in a mixed selection of a line and a label", () => {
    const m = bar((d) => {
      d.add(makeLine("l1", { x: 0, y: 0 }, { x: 1, y: 1 }, d.activeLayer));
      text(d, "t1", { hAlign: "center" });
      d.setSelection(["l1", "t1"]);
    });
    expect(disabled(m, "Text justification")).toBe(false);
    expect(
      shows(m, "Text justification"),
      "the line must not count as a disagreeing value — it has no justification to disagree with",
    ).toContain("Center");
  });

  it("⛔ the dimension control is disabled by a text selection, and vice versa", () => {
    const m = bar((d) => {
      text(d, "t1");
      d.setSelection(["t1"]);
    }, DIM);
    expect(disabled(m, "Dimension style")).toBe(true);
    expect(disabled(m, "Text style")).toBe(false);
  });

  /**
   * ⛔⛔ **This test asserted the OPPOSITE until 2026-09-11, and it was right
   * then.** With no consumer for `currentTextStyle`, a live control would have
   * stored a value no command read. `textCommands.ts:94` and `dimCommands.ts:99`
   * now read them, so the controls set what the NEXT text is made with — and
   * the old assertion would have pinned the inertness in place.
   */
  it("⛔ nothing selected makes the block LIVE on the current values", () => {
    const m = bar((d) => {
      d.currentTextStyle = { ...d.currentTextStyle, hAlign: "right", vAlign: "top" };
    }, TEXT);
    for (const a of ["Text style", "Text height", "Text justification", "Vertical alignment"])
      expect(disabled(m, a), `${a} must set the current value, not sit dead`).toBe(false);
    expect(disabled(bar(() => {}, DIM), "Dimension style"), "the current dimension style").toBe(false);
    expect(shows(m, "Text justification")).toContain("Right");
    expect(shows(m, "Vertical alignment")).toContain("Top");
  });

  /**
   * ⛔ `0` means "take the style's height" and must NOT render as `—`. The bar
   * already spends `—` on *a mixed selection whose values disagree*; height 0
   * is a definite choice. **Identical rendering, two different facts.**
   */
  it("⛔ a current height of 0 reads as `By style`, never as `—`", () => {
    const m = bar((d) => {
      d.currentTextStyle = { ...d.currentTextStyle, height: 0 };
    }, TEXT);
    expect(shows(m, "Text height")).toContain("By style");
    expect(shows(m, "Text height")).not.toContain("—");
  });

  /**
   * ⚠ Scoped to the HEIGHT control since 2026-09-29: the font control beside it
   * now reads "By style (Helvetica Neue)" for an inherited font, which is right
   * there and is a different fact — so a whole-markup grep stopped meaning this.
   */
  it("⚠ and `By style` is NOT the height for text that exists — it would render nothing", () => {
    const m = bar((d) => {
      d.add(makeText("t1", { x: 0, y: 0 }, "NOTE", 2.5, d.activeLayer));
      d.setSelection(["t1"]);
    });
    expect(shows(m, "Text height")).not.toContain("By style");
    expect(shows(m, "Text height")).toContain("2.5");
  });
});

describe("the offered heights", () => {
  it("⛔ FOLDS IN a height that is not on the list, rather than showing the nearest", () => {
    expect(heightOptions(3.7)).toContain(3.7);
    expect(heightOptions(3.7)).toEqual([...heightOptions(3.7)].sort((a, b) => a - b));
  });

  it("does not duplicate a height that IS on the list", () => {
    expect(heightOptions(2.5).filter((n) => n === 2.5)).toHaveLength(1);
  });

  it("⚠ 0 means `no shared height`, and adds nothing", () => {
    expect(heightOptions(0)).not.toContain(0);
  });
});

/**
 * §11.6b's B / I / U. ⛔ **The mark is a RUN spanning the whole entity** — the
 * spec rules out an entity-level `bold` because it would be a second
 * representation of one fact, with a precedence question runs already answer.
 */
describe("⛔ B / I / U apply a whole-entity run", () => {
  const t1 = (content: string, runs?: { from: number; to: number; [k: string]: unknown }[]) => {
    const e = makeText("t1", { x: 0, y: 0 }, content, 2.5, "0");
    return { ...e, ...(runs ? { runs } : {}) } as ReturnType<typeof makeText>;
  };

  it("marks the whole string, from nothing", () => {
    const e = withMark(t1("NOTE"), "bold", true);
    expect(markIsOn(e, "bold")).toBe(true);
    expect(e.runs).toEqual([{ from: 0, to: 4, bold: true }]);
  });

  it("⛔ turns OFF as well as on — `bold: false` is a defined value", () => {
    const on = withMark(t1("NOTE"), "bold", true);
    expect(markIsOn(withMark(on, "bold", false), "bold")).toBe(false);
  });

  /**
   * ⛔⛔ **THE PROPERTY THE WHOLE DESIGN RESTS ON.** §11.6b calls this out as the
   * mechanism that makes a whole-entity run safe: `normaliseRuns` merges per
   * KEY, so bold applied over an imported italic keeps the italic. If it merged
   * per RUN, pressing B would silently strip every other mark the DWG importer
   * read out of the MTEXT codes.
   */
  it("⛔ bold over an IMPORTED italic keeps the italic", () => {
    const imported = t1("NOTE", [{ from: 0, to: 4, italic: true }]);
    const bolded = withMark(imported, "bold", true);
    expect(markIsOn(bolded, "italic"), "pressing B destroyed the imported italic").toBe(true);
    expect(markIsOn(bolded, "bold")).toBe(true);
  });

  it("⛔ bold over a PARTIAL italic keeps that partial italic partial", () => {
    const imported = t1("NOTE HERE", [{ from: 0, to: 4, italic: true }]);
    const bolded = withMark(imported, "bold", true);
    expect(markIsOn(bolded, "bold")).toBe(true);
    expect(markIsOn(bolded, "italic"), "the italic must not have SPREAD to the whole string").toBe(
      false,
    );
    expect(segmentsIn(bolded.content, bolded.runs)[0]?.format.italic).toBe(true);
  });

  /**
   * ⛔ Partly-marked reads as OFF, so the first press marks all of it. A button
   * that lit for a half-bold label would turn the rest bold while claiming to
   * turn it off.
   */
  it("⛔ a HALF-bold label reads as not bold", () => {
    expect(markIsOn(t1("NOTE HERE", [{ from: 0, to: 4, bold: true }]), "bold")).toBe(false);
  });

  it("⚠ empty content is not marked — [].every() would say it is all three", () => {
    for (const k of ["bold", "italic", "underline"] as const)
      expect(markIsOn(t1(""), k), `an empty string reported ${k}`).toBe(false);
  });

  it("underline is a mark like the others", () => {
    expect(markIsOn(withMark(t1("NOTE"), "underline", true), "underline")).toBe(true);
  });
});

describe("the mark buttons on the bar", () => {
  const pressed = (markup: string, aria: string): string => {
    const at = markup.indexOf(`aria-label="${aria}"`);
    expect(at, `no control is labelled ${aria}`).toBeGreaterThan(-1);
    const open = markup.lastIndexOf("<button", at);
    return markup.slice(open, markup.indexOf(">", at));
  };

  it("⛔ light up for a bold label, and stay dark for a plain one", () => {
    const bold = bar((d) => {
      const e = makeText("t1", { x: 0, y: 0 }, "NOTE", 2.5, d.activeLayer);
      d.add({ ...e, runs: [{ from: 0, to: 4, bold: true }] });
      d.setSelection(["t1"]);
    });
    expect(pressed(bold, "Bold")).toContain('aria-pressed="true"');
    expect(pressed(bold, "Italic")).toContain('aria-pressed="false"');
  });

  it("⛔ show the CURRENT marks with nothing selected, and are live", () => {
    const m = bar((d) => {
      d.currentTextStyle = { ...d.currentTextStyle, bold: true, underline: true };
    }, TEXT);
    expect(pressed(m, "Bold")).toContain('aria-pressed="true"');
    expect(pressed(m, "Underline")).toContain('aria-pressed="true"');
    expect(pressed(m, "Italic")).toContain('aria-pressed="false"');
    for (const a of ["Bold", "Italic", "Underline"])
      expect(pressed(m, a), `${a} must not be disabled`).not.toContain("disabled");
  });

  it("⛔ are disabled and unpressed when a NON-text selection exists", () => {
    const m = bar((d) => {
      d.currentTextStyle = { ...d.currentTextStyle, bold: true };
      d.add(makeLine("l1", { x: 0, y: 0 }, { x: 1, y: 1 }, d.activeLayer));
      d.setSelection(["l1"]);
    }, TEXT);
    for (const a of ["Bold", "Italic", "Underline"]) {
      expect(pressed(m, a), `${a} must be disabled`).toContain("disabled");
      expect(
        pressed(m, a),
        `${a} must not show the CURRENT mark while a wall is selected — it would ` +
          "be describing something the drafter is not acting on",
      ).toContain('aria-pressed="false"');
    }
  });

  /** ⚠ The glyph is translated — a hardcoded "B" is prose wearing one letter. */
  it("⚠ carries a GLYPH, and it comes from the catalogue", () => {
    const m = bar((d) => {
      d.add(makeText("t1", { x: 0, y: 0 }, "NOTE", 2.5, d.activeLayer));
      d.setSelection(["t1"]);
    });
    const at = m.indexOf('aria-label="Bold"');
    // ⚠ The slice STOPS at `</button>`, so the glyph is the last character
    //   rather than a `>B<` sandwich — the first cut of this asserted the
    //   sandwich and failed against correct markup.
    expect(m.slice(at, m.indexOf("</button>", at))).toMatch(/>B$/);
  });
});

/**
 * ⛔⛔ **The three-state routing, exhaustively.** `renderToStaticMarkup` cannot
 * click, this repo has no jsdom, and the licence gate stands between the suite
 * and a driven window — so *which of three things a change DOES* is reachable
 * only as a pure function. This is that function.
 */
describe("⛔ barMode routes a change to one of three places", () => {
  it("nothing selected → the CURRENT value, whatever is applicable", () => {
    expect(barMode(false, 0)).toBe("current");
    expect(barMode(false, 3)).toBe("current");
  });

  it("a selection holding applicable entities → the SELECTION", () => {
    expect(barMode(true, 1)).toBe("selection");
    expect(barMode(true, 9)).toBe("selection");
  });

  /**
   * ⛔ The case that makes this worth extracting. A drafter who selected a wall
   * and reached for the height control is acting on the wall; falling back to
   * the current style would answer a question they did not ask, and it would
   * look identical to the nothing-selected case from outside.
   */
  it("⛔ a selection with NO applicable entity is OFF, not `current`", () => {
    expect(
      barMode(true, 0),
      "falling back to the current value here silently edits the drawing's " +
        "defaults while the drafter is looking at a selected wall",
    ).toBe("off");
  });
});

/**
 * §11.6c — requested 2026-09-11: *a label next to the current layer, text and
 * hatch in the bar so everyone knows what they are looking at, and the hatch and
 * text locations swapped*, then *the groups made collapsible*
 */
describe("⛔ the bar's groups are labelled, ordered and collapsible", () => {
  /**
   * ⛔⛔ **A NO-OP THAT KEPT ITS NAME, and the name was the problem.** This used
   * to call `setDrafting({ collapsedPropBar: [] })` between cases, which reads
   * as the file controlling the setting. **It never did.** zustand v5 serves
   * `getInitialState()` under `renderToStaticMarkup`, so everything in this file
   * renders at the SHIPPED DEFAULTS no matter what the store holds — writing the
   * default back changed nothing and implied control that does not exist here.
   *
   * ⚠ The collapse assertions live in `propertiesBarCollapse.test.tsx`, which
   * declares the jsdom environment on its first line and can actually click.
   *
   * ⛔⛔ **That sentence used to spell the pragma out, and VITEST READ IT.** The
   * runner scans the whole file for the directive, so a docblock MENTIONING it
   * silently put this node test into a DOM environment — and on a checkout
   * without `jsdom` installed the file could not start at all. **Proven: two
   * identical files, one with the pragma only in a comment — `document` is
   * `undefined` in the plain one and an object in the other.**
   */
  const reset = () => {};

  /**
   * ⚠⚠ **Rewritten for fix/109 (2026-10-31).** The group names are ONE set of
   * toggles — Layer, Text, Dimension, Hatch — each beside the current
   * value it governs; plot style keeps a plain label. Row 2 names no group: the
   * owner read the first row's labels over the second's as a duplicate that did
   * not expand, and the bar is ONE row now.
   */
  it("names the groups on their toggles, in bar order", () => {
    reset();
    const m = bar(() => {});
    const at = (s: string) => m.indexOf(`>${s}</button>`);
    for (const label of ["Layer", "Text", "Dimension", "Hatch"])
      expect(at(label), `the ${label} toggle is missing`).toBeGreaterThan(-1);
    expect(at("Layer")).toBeLessThan(at("Text"));
    expect(at("Text")).toBeLessThan(at("Dimension"));
    expect(at("Dimension")).toBeLessThan(at("Hatch"));
  });

  it("⛔⛔ no group is named twice — only its toggle names it", () => {
    reset();
    const m = bar((d) => {
      d.add(makeLine("l1", { x: 0, y: 0 }, { x: 1, y: 1 }, d.activeLayer));
      text(d, "t1");
      d.setSelection(["l1", "t1"]);
    }, DIM);
    const row2 = m.replace(/<button[^>]*class="propbar-gtoggle"[^>]*>[^<]*<\/button>/g, "");
    for (const name of ["Layer", "Object", "Text", "Dimension", "Hatch"])
      expect(row2, `the bar names ${name} again`).not.toMatch(new RegExp(`>${name}:?<`));
    expect(m.match(/class="propbar-group"/g) ?? [], "the old collapse labels are gone").toHaveLength(0);
  });

  /**
   * ⛔⛔ **THE COLLAPSE ITSELF CANNOT BE TESTED HERE, AND THAT IS A PROPERTY OF
   * THE HARNESS RATHER THAN OF THE FEATURE.** zustand v5 serves
   * `getInitialState()` as the server snapshot, so under `renderToStaticMarkup`
   * every component reading settings through the hook renders with the SHIPPED
   * DEFAULTS, whatever the store holds. `propertiesBarCollapse.test.tsx` and
   * `quickBar.test.tsx` run in jsdom and can.
   */
  it("⛔ the four leads are present with nothing running or selected", () => {
    reset();
    const m = bar(() => {});
    for (const a of ["Layer", "Text style", "Dimension style", "Hatch pattern"])
      expect(m, `${a} is missing from the bar`).toContain(`aria-label="${a}"`);
  });

  /** ⚠ fix/109: plot style is the Layer group's, beside colour, linetype and lineweight. */
  it("⚠ plot style opens with the Layer group, after lineweight", () => {
    reset();
    const m = bar((d) => {
      d.add(makeLine("l1", { x: 0, y: 0 }, { x: 1, y: 1 }, d.activeLayer));
      d.setSelection(["l1"]);
    });
    expect(m.indexOf('aria-label="Plot style"')).toBeGreaterThan(m.indexOf('aria-label="Lineweight"'));
    expect(bar(() => {}), "closed with its group").not.toContain('aria-label="Plot style"');
  });

  it("⚠ each group toggle is a press-button that reports its state to a screen reader", () => {
    reset();
    const m = bar((d) => {
      d.add(makeLine("l1", { x: 0, y: 0 }, { x: 1, y: 1 }, d.activeLayer));
      text(d, "t1");
      d.setSelection(["l1", "t1"]);
    }, DIM);
    const toggles = [...m.matchAll(/<button[^>]*class="propbar-gtoggle"[^>]*>/g)].map((x) => x[0]);
    expect(toggles, "four groups, four toggles, whatever is raised").toHaveLength(4);
    const pressed = (g: string) => toggles.find((x) => x.includes(`data-group="${g}"`))?.match(/aria-pressed="(true|false)"/)?.[1];
    // A line and a text selected, a dimension command running: object, text and dim are up.
    expect(["object", "text", "dim", "hatch"].map(pressed)).toEqual(["true", "true", "true", "false"]);
  });
});

/** ⚠ Tripwire: this file must NOT be given a DOM. See the note on `reset`. */
it("⚠ runs in the node environment, not jsdom", () => {
  expect(typeof document, "a docblock mentioning the directive puts this file in jsdom").toBe(
    "undefined",
  );
});

/**
 * 2026-09-29 — reported: *Draft offered no way to change the font (it belongs
 * on the selection bar)*, and requested: *a click on text should bring up all
 * text properties on the properties bar … the same for dimensions with text.*
 */
describe("⛔ font and the rest of a text's properties on the bar", () => {
  const overridden = (markup: string, aria: string): boolean => {
    const at = markup.indexOf(`aria-label="${aria}"`);
    expect(at, `no control is labelled ${aria}`).toBeGreaterThan(-1);
    const open = markup.lastIndexOf("<button", at);
    return markup.slice(open, markup.indexOf(">", at)).includes("propbar-override");
  };

  it("⛔ an inherited font reads `By style (<family>)` and is NOT marked overridden", () => {
    const m = bar((d) => {
      text(d, "t1");
      d.setSelection(["t1"]);
    });
    expect(shows(m, "Font")).toContain("By style (Helvetica Neue)");
    expect(overridden(m, "Font")).toBe(false);
    expect(disabled(m, "Font")).toBe(false);
  });

  it("⛔ an overridden font reads its family and IS marked", () => {
    const m = bar((d) => {
      const e = makeText("t1", { x: 0, y: 0 }, "NOTE", 2.5, d.activeLayer);
      d.add({ ...e, runs: [{ from: 0, to: 4, font: "Century Gothic" }] });
      d.setSelection(["t1"]);
    });
    expect(shows(m, "Font")).toContain("Century Gothic");
    expect(overridden(m, "Font")).toBe(true);
  });

  it("⛔ two texts in DIFFERENT fonts read `Varies`", () => {
    const m = bar((d) => {
      const a = makeText("t1", { x: 0, y: 0 }, "NOTE", 2.5, d.activeLayer);
      const b = makeText("t2", { x: 0, y: 9 }, "NOTE", 2.5, d.activeLayer);
      d.add({ ...a, runs: [{ from: 0, to: 4, font: "Arial" }] });
      d.add({ ...b, runs: [{ from: 0, to: 4, font: "Verdana" }] });
      d.setSelection(["t1", "t2"]);
    });
    expect(shows(m, "Font")).toContain("Varies");
  });

  it("⛔ width factor, oblique and rotation show what the text DRAWS with", () => {
    const m = bar((d) => {
      text(d, "t1", { rotation: Math.PI / 2 });
      d.setSelection(["t1"]);
    });
    expect(shows(m, "Width factor")).toContain("1");
    expect(shows(m, "Oblique angle")).toContain("0°");
    expect(shows(m, "Text rotation")).toContain("90°");
  });

  /**
   * ⛔⛔ fix/109 (2026-10-31): the owner could change the text settings on the
   * bar only with a text selected. Font, width and oblique now set the NEXT
   * text; ROTATION stays disabled — TEXT asks for it as it places a line, and a
   * box reads along the UCS, so a "current rotation" would be read by nothing.
   */
  it("⛔ with nothing selected, font / width / oblique are LIVE on the next text; rotation is TEXT's to ask", () => {
    const m = bar(() => {}, TEXT);
    for (const a of ["Font", "Width factor", "Oblique angle"])
      expect(disabled(m, a), `${a} must be live in current mode`).toBe(false);
    expect(disabled(m, "Text rotation"), "rotation is asked by TEXT").toBe(true);
    expect(shows(m, "Font")).toContain("By style (Helvetica Neue)");
  });

  it("⛔ the Single-line switch is live with nothing selected and disabled over a selection", () => {
    const sw = (markup: string) => {
      const at = markup.indexOf('aria-label="Single-line text"');
      expect(at).toBeGreaterThan(-1);
      return markup.slice(markup.lastIndexOf("<button", at), markup.indexOf(">", at));
    };
    expect(sw(bar(() => {}, TEXT))).not.toContain("disabled");
    expect(
      sw(
        bar((d) => {
          text(d, "t1");
          d.setSelection(["t1"]);
        }),
      ),
    ).toContain("disabled");
  });
});

describe("⛔ a DIMENSION's text properties on the bar", () => {
  const dimIn = (d: Drawing, overrides?: Record<string, unknown>, textOverride?: string) => {
    d.add({
      id: "dm1",
      layerId: d.activeLayer,
      ...DEFAULT_APPEARANCE,
      ...makeDimensionFields("aligned", { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 3 }, {
        measurement: 10,
        ...(overrides ? { overrides } : {}),
        ...(textOverride !== undefined ? { textOverride } : {}),
      }),
    } as Entity);
    d.setSelection(["dm1"]);
  };
  const inputOf = (markup: string) => {
    const at = markup.indexOf('aria-label="Dimension text"');
    expect(at).toBeGreaterThan(-1);
    return markup.slice(markup.lastIndexOf("<input", at), markup.indexOf(">", at));
  };

  it("⛔ shows the dimension's text style, font, height and placements", () => {
    const m = bar((d) => dimIn(d));
    expect(shows(m, "Dimension text style")).toContain("Standard");
    expect(shows(m, "Dimension font")).toContain("Helvetica Neue");
    expect(shows(m, "Dimension text height")).toContain("2.5");
    expect(shows(m, "Dimension text vertical placement")).toContain("Above");
    expect(shows(m, "Dimension text horizontal placement")).toContain("Centered");
    expect(disabled(m, "Dimension text height")).toBe(false);
    expect(disabled(m, "Dimension font"), "a dimension's font is its text style's").toBe(true);
  });

  it("⛔ an OVERRIDDEN height reads the override and is marked; the style's is not", () => {
    const m = bar((d) => dimIn(d, { textHeight: 5 }));
    expect(shows(m, "Dimension text height")).toContain("5");
    const at = m.indexOf('aria-label="Dimension text height"');
    expect(m.slice(m.lastIndexOf("<button", at), m.indexOf(">", at))).toContain("propbar-override");
    const plain = bar((d) => dimIn(d));
    const at2 = plain.indexOf('aria-label="Dimension text height"');
    expect(plain.slice(plain.lastIndexOf("<button", at2), plain.indexOf(">", at2))).not.toContain("propbar-override");
  });

  it("⛔ the override text is in its box", () => {
    expect(inputOf(bar((d) => dimIn(d, undefined, "<> TYP")))).toContain('value="&lt;&gt; TYP"');
  });

  it("⚠ the dimension text controls are disabled when a TEXT is selected", () => {
    const m = bar((d) => {
      text(d, "t1");
      d.setSelection(["t1"]);
    }, DIM);
    expect(disabled(m, "Dimension text height")).toBe(true);
    expect(inputOf(m)).toContain("disabled");
  });

  /**
   * ⛔⛔ fix/109 (2026-10-31): the owner could not change the dimension settings
   * on the bar without a drawn object selected. With nothing selected they set
   * the NEXT dimension now. The font stays read-only (a dimension draws in its
   * text style's), and the override text is one dimension's content, not a
   * setting for the next.
   */
  it("⛔ with nothing selected the dimension settings are LIVE; the font and the override text are not", () => {
    const m = bar(() => {}, DIM);
    for (const a of [
      "Dimension style",
      "Dimension text style",
      "Dimension text height",
      "Dimension text vertical placement",
      "Dimension text horizontal placement",
    ])
      expect(disabled(m, a), `${a} must be live with nothing selected`).toBe(false);
    expect(disabled(m, "Dimension font")).toBe(true);
    expect(inputOf(m)).toContain("disabled");
  });
});

describe("⛔ found on screen, 2026-09-29", () => {
  it("⛔ the font control carries its wider class", () => {
    const m = bar(() => {}, TEXT);
    const at = m.indexOf('aria-label="Font"');
    expect(m.slice(m.lastIndexOf("<button", at), m.indexOf(">", at))).toContain("propbar-font");
  });

  it("⛔ with NOTHING selected the override box does not claim `Varies`", () => {
    const m = bar(() => {}, DIM);
    const at = m.indexOf('aria-label="Dimension text"');
    const tag = m.slice(m.lastIndexOf("<input", at), m.indexOf(">", at));
    expect(tag).not.toContain("Varies");
    expect(tag).toContain('placeholder="&lt;&gt;"');
  });
});
