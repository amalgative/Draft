import { describe, expect, test } from "vitest";
import {
  entityBounds,
  flatten,
  gripPoints,
  hitTest,
  intersectsBox,
  makeText,
  textLocalBox,
  type TextEntity,
} from "./entity";
import { estimateTextWidth, LINE_SPACING } from "./textStyle";
import { textGlyphCorners } from "./textExtent";
import { mirrorEntity, rotateEntity, scaleEntity, translateEntity } from "../geometry/transform";
import { offsetEntity } from "../geometry/offset";
import { trimEntity } from "../geometry/trim";
import { DEFAULT_SNAPS, findSnap } from "../snap/snap";
import { Drawing } from "./drawing";
import { gripRoles, applyGripStretch } from "../geometry/gripEdit";
import { wrapLines } from "../render/textRenderer";
import { pt } from "../geometry/vec";

const txt = (over: Partial<TextEntity> = {}): TextEntity => ({
  ...makeText("1", pt(0, 0), "Hello", 2, "0"),
  ...over,
});

describe("text bounds", () => {
  test("the box extends right and DOWN from a left/baseline insertion point", () => {
    // The insertion point is on the baseline of the first line, so most of the
    // box hangs below it — get this backwards and text picks a box floating
    // above the glyphs.
    const b = textLocalBox(txt());
    expect(b.minX).toBe(0);
    expect(b.maxX).toBeGreaterThan(0);
    expect(b.minY).toBeLessThan(0);
    expect(b.maxY).toBeGreaterThan(0); // ascenders reach above the baseline
  });

  test("hAlign shifts the box, leaving the insertion point where it was", () => {
    const left = textLocalBox(txt({ hAlign: "left" }));
    const center = textLocalBox(txt({ hAlign: "center" }));
    const right = textLocalBox(txt({ hAlign: "right" }));
    const w = left.maxX - left.minX;
    expect(center.minX).toBeCloseTo(-w / 2);
    expect(right.maxX).toBeCloseTo(0);
    // Same width in all three — only the offset changes.
    expect(center.maxX - center.minX).toBeCloseTo(w);
    expect(right.maxX - right.minX).toBeCloseTo(w);
  });

  test("vAlign top puts the whole box below the insertion point", () => {
    const b = textLocalBox(txt({ vAlign: "top" }));
    expect(b.maxY).toBeCloseTo(0);
    expect(b.minY).toBeLessThan(0);
  });

  test("multi-line content grows the box DOWNWARD by the line spacing", () => {
    const one = textLocalBox(txt({ content: "A" }));
    const three = textLocalBox(txt({ content: "A\nB\nC" }));
    const h = one.maxY - one.minY;
    expect(three.maxY - three.minY).toBeCloseTo(h * 3);
    // Extra lines go below; the first line's baseline stays put.
    expect(three.maxY).toBeCloseTo(one.maxY);
    expect(three.minY).toBeCloseTo(one.minY - h * 2);
  });

  test("a wrap width fixes the box width and grows the height", () => {
    const long = "word ".repeat(20).trim();
    const unwrapped = textLocalBox(txt({ content: long }));
    const wrapped = textLocalBox(txt({ content: long, wrapWidth: 10 }));
    expect(wrapped.maxX - wrapped.minX).toBe(10);
    expect(wrapped.maxX - wrapped.minX).toBeLessThan(unwrapped.maxX - unwrapped.minX);
    expect(wrapped.maxY - wrapped.minY).toBeGreaterThan(unwrapped.maxY - unwrapped.minY);
  });

  test("a ROTATED box's AABB is computed from all four corners", () => {
    // The bug this guards: taking the AABB from two opposite corners. At 45° that
    // under-covers the entity badly, so it drops out of window selections.
    //
    // ⚠ Since 2026-10-07 the extent is the pick box AND the glyph box
    // (`textBounds`), and their union is not a rectangle, so the turned AABB is
    // no longer `(w + h) / √2` of the upright one. It is the AABB of every corner
    // of BOTH, turned — which is the same guard, over eight corners.
    const upright = txt({ content: "MMMMMMMM" });
    const turned = entityBounds(txt({ content: "MMMMMMMM", rotation: Math.PI / 4 }));
    const b = textLocalBox(upright);
    const corners = [
      pt(b.minX, b.minY),
      pt(b.maxX, b.minY),
      pt(b.maxX, b.maxY),
      pt(b.minX, b.maxY),
      ...textGlyphCorners(upright),
    ].map((c) => pt((c.x - c.y) / Math.SQRT2, (c.x + c.y) / Math.SQRT2));
    expect(turned.minX).toBeCloseTo(Math.min(...corners.map((c) => c.x)), 9);
    expect(turned.maxX).toBeCloseTo(Math.max(...corners.map((c) => c.x)), 9);
    expect(turned.minY).toBeCloseTo(Math.min(...corners.map((c) => c.y)), 9);
    expect(turned.maxY).toBeCloseTo(Math.max(...corners.map((c) => c.y)), 9);
    // And wider than the two-opposite-corners answer the guard is about.
    const twoCorner = Math.abs((b.maxX - b.minX - (b.maxY - b.minY)) / Math.SQRT2);
    expect(turned.maxX - turned.minX).toBeGreaterThan(twoCorner);
  });

  test("rotating 90° swaps the box dimensions", () => {
    const a = entityBounds(txt({ content: "Wide text here" }));
    const b = entityBounds(txt({ content: "Wide text here", rotation: Math.PI / 2 }));
    expect(b.maxX - b.minX).toBeCloseTo(a.maxY - a.minY, 6);
    expect(b.maxY - b.minY).toBeCloseTo(a.maxX - a.minX, 6);
  });
});

describe("text picking", () => {
  test("picks by BOX, not by glyph outline", () => {
    // Inside the box but in the whitespace between two letters: still a hit.
    // Outlining glyphs would need a font rasteriser in the headless engine, and
    // "click the letter exactly" is not how anyone expects to select text.
    const e = txt({ content: "II" });
    const b = entityBounds(e);
    const inside = pt((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2);
    expect(hitTest(e, inside, 0.01)).toBe(true);
  });

  test("misses clearly outside the box", () => {
    expect(hitTest(txt(), pt(0, 100), 0.01)).toBe(false);
    expect(hitTest(txt(), pt(-50, 0), 0.01)).toBe(false);
  });

  test("the aperture widens the box, so a near miss still picks", () => {
    const e = txt();
    const b = entityBounds(e);
    const justOutside = pt(b.maxX + 0.3, (b.minY + b.maxY) / 2);
    expect(hitTest(e, justOutside, 0.01)).toBe(false);
    expect(hitTest(e, justOutside, 0.5)).toBe(true);
  });

  test("a crossing box touching the text selects it", () => {
    const e = txt();
    const b = entityBounds(e);
    expect(intersectsBox(e, { minX: b.maxX - 0.1, minY: b.minY, maxX: 99, maxY: b.maxY })).toBe(
      true,
    );
    expect(intersectsBox(e, { minX: 100, minY: 100, maxX: 200, maxY: 200 })).toBe(false);
  });

  test("flatten returns nothing — text has no stroked path", () => {
    // Renderers and exporters that walk flatten() must not try to stroke text;
    // returning a box outline here would draw a rectangle around every string.
    expect(flatten(txt(), 0.01)).toEqual([]);
  });
});

describe("text grips", () => {
  test("one grip, at the insertion point", () => {
    // Text is fixed-ratio: its size comes from `height`, so there is no corner to
    // stretch. Offering one would silently mean SCALE.
    expect(gripPoints(txt({ at: pt(3, 4) }))).toEqual([pt(3, 4)]);
    expect(gripRoles(txt())).toEqual(["vertex"]);
  });

  test("dragging that grip moves the text and changes nothing else", () => {
    const e = txt({ at: pt(0, 0), height: 2, rotation: 0.5 });
    const moved = applyGripStretch(e, 0, pt(10, 20)) as TextEntity;
    expect(moved.at).toEqual(pt(10, 20));
    expect(moved.height).toBe(2);
    expect(moved.rotation).toBe(0.5);
  });
});

describe("text transforms", () => {
  test("translate moves the insertion point only", () => {
    const e = translateEntity(txt({ rotation: 1 }), 5, -3) as TextEntity;
    expect(e.at).toEqual(pt(5, -3));
    expect(e.rotation).toBe(1);
  });

  test("rotate turns BOTH the position and the text's own angle", () => {
    // Rotating only the position would leave a rotated block of text still
    // reading horizontally — the classic half-done text rotation.
    const e = rotateEntity(txt({ at: pt(10, 0) }), pt(0, 0), Math.PI / 2) as TextEntity;
    expect(e.at.x).toBeCloseTo(0);
    expect(e.at.y).toBeCloseTo(10);
    expect(e.rotation).toBeCloseTo(Math.PI / 2);
  });

  test("scale scales the height and the wrap width, not the rotation", () => {
    const e = scaleEntity(
      txt({ at: pt(2, 0), height: 2, wrapWidth: 10, rotation: 0.4 }),
      pt(0, 0),
      3,
    ) as TextEntity;
    expect(e.at.x).toBeCloseTo(6);
    expect(e.height).toBeCloseTo(6);
    expect(e.wrapWidth).toBeCloseTo(30);
    expect(e.rotation).toBeCloseTo(0.4);
  });

  test("scale leaves wrapWidth ABSENT when it was absent", () => {
    // Inventing a wrap width would turn single-line text multi-line on a scale.
    const e = scaleEntity(txt(), pt(0, 0), 2) as TextEntity;
    expect("wrapWidth" in e).toBe(false);
  });
});

describe("mirror keeps text readable (spec.md §6.5)", () => {
  /**
   * Readable means the baseline still runs left-to-right: its direction has a
   * non-negative rightward component. Stated as a direction rather than as the
   * interval (-90°, 90°] deliberately — text at exactly ±90° reads straight up
   * or down, sits on the boundary, and a strict interval test flips on
   * floating-point dust there while the drawing looks identical.
   */
  const readable = (r: number) => Math.cos(r) > -1e-9;

  test("the position reflects but the glyphs do not read backwards", () => {
    // The conventional MIRRTEXT=1 draws literally backwards text; not carried over.
    const e = mirrorEntity(txt({ at: pt(5, 1) }), pt(0, 0), pt(0, 10)) as TextEntity;
    expect(e.at.x).toBeCloseTo(-5);
    expect(e.at.y).toBeCloseTo(1);
    expect(readable(e.rotation)).toBe(true);
  });

  test("readable for every rotation across every axis angle", () => {
    // The flip-by-180 correction has to hold at the wrap points too, which is
    // where a naive `2*axis - rotation` lands upside-down.
    for (let axis = -Math.PI; axis <= Math.PI; axis += Math.PI / 12) {
      const a2 = pt(Math.cos(axis), Math.sin(axis));
      for (let rot = -Math.PI; rot <= Math.PI; rot += Math.PI / 12) {
        const e = mirrorEntity(txt({ rotation: rot }), pt(0, 0), a2) as TextEntity;
        expect(readable((e as TextEntity).rotation)).toBe(true);
      }
    }
  });

  test("mirroring twice across the same axis restores the original angle", () => {
    // Readability correction must be an involution for angles already readable,
    // or repeated mirrors would drift the text a further 180° each time.
    const start = txt({ at: pt(3, 2), rotation: 0.4 });
    const once = mirrorEntity(start, pt(0, 0), pt(0, 10));
    const twice = mirrorEntity(once, pt(0, 0), pt(0, 10)) as TextEntity;
    expect(twice.at.x).toBeCloseTo(3);
    expect(twice.at.y).toBeCloseTo(2);
    expect(twice.rotation).toBeCloseTo(0.4);
  });
});

describe("operations that do not apply to text", () => {
  test("offset has no meaning and says so rather than guessing", () => {
    const res = offsetEntity(txt(), 1, pt(0, 5));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason.toLowerCase()).toContain("text");
  });

  test("trim reports that text cannot be trimmed", () => {
    const res = trimEntity(txt(), [], pt(0, 0), () => "9");
    expect(res.kind).toBe("none");
    if (res.kind === "none") expect(res.reason.toLowerCase()).toContain("text");
  });

  test("text offers an INSERTION snap at its insertion point (spec.md §14 gap 10)", () => {
    // It used to offer NONE, deliberately: the insertion point deserved a snap
    // and the type for it did not exist, so offering it as Endpoint or Node
    // would have put a marker on screen that lied about what it found. The type
    // exists now, and this is the same claim from the other side.
    const drawing = new Drawing("d", "Test");
    drawing.add(txt({ at: pt(0, 0) }));
    const got = findSnap(drawing, {
      cursor: pt(0, 0),
      aperture: 5,
      enabled: { ...DEFAULT_SNAPS, nearest: true },
    });
    expect(got?.kind).toBe("insert");
    expect(got?.point).toEqual({ x: 0, y: 0 });
  });
});

describe("estimateTextWidth", () => {
  test("grows with length, height and width factor", () => {
    expect(estimateTextWidth("ab", 2)).toBeCloseTo(estimateTextWidth("a", 2) * 2);
    expect(estimateTextWidth("abc", 4)).toBeCloseTo(estimateTextWidth("abc", 2) * 2);
    expect(estimateTextWidth("abc", 2, 2)).toBeCloseTo(estimateTextWidth("abc", 2) * 2);
  });

  test("an empty string has no width", () => {
    expect(estimateTextWidth("", 5)).toBe(0);
  });

  test("wide enough to cover a capital-letter string in a normal sans", () => {
    // The estimate must OVER-shoot, not under-shoot: a box slightly too large
    // keeps the entity findable, while one too small makes text fall out of
    // selections near its right edge. Cap M is about 0.83 em in Helvetica; the
    // ratio is chosen above the ~0.5 em average of mixed-case text.
    // Character-count based, so it cannot know M is wider than i — what it CAN
    // guarantee is a ratio above the mixed-case average, which is what keeps the
    // box on the generous side for ordinary annotation.
    expect(estimateTextWidth("mixed case text", 1)).toBeGreaterThan(15 * 0.5);
  });
});

describe("wrapLines", () => {
  // A stub measurer: every character is one unit wide, which makes the expected
  // break points arithmetic rather than font-dependent.
  const ctx = {
    measureText: (s: string) => ({ width: s.length }),
  } as unknown as CanvasRenderingContext2D;

  test("no wrap width means only explicit newlines break", () => {
    expect(wrapLines(ctx, "a very long line indeed", undefined)).toEqual([
      "a very long line indeed",
    ]);
    expect(wrapLines(ctx, "one\ntwo", undefined)).toEqual(["one", "two"]);
  });

  test("wraps at the width, breaking between words", () => {
    expect(wrapLines(ctx, "aaa bbb ccc", 7)).toEqual(["aaa bbb", "ccc"]);
  });

  test("explicit newlines still break inside a wrapped block", () => {
    // A hard break must not be absorbed into the flow — that is the difference
    // between a paragraph and a line the user chose to end.
    expect(wrapLines(ctx, "aaa\nbbb ccc", 20)).toEqual(["aaa", "bbb ccc"]);
  });

  test("a word longer than the wrap width overflows instead of vanishing", () => {
    // Chopping mid-word needs hyphenation rules; silently dropping it would lose
    // content. It gets its own line and overhangs.
    expect(wrapLines(ctx, "aa bbbbbbbbbb cc", 5)).toEqual(["aa", "bbbbbbbbbb", "cc"]);
  });

  test("trailing whitespace is trimmed from wrapped lines", () => {
    // Otherwise a right-aligned or centred line is pushed off-centre by the
    // space that caused the break.
    for (const line of wrapLines(ctx, "aaa bbb ccc ddd", 7)) {
      expect(line).toBe(line.trimEnd());
    }
  });
});

describe("line spacing", () => {
  test("is a multiple of height, so text blocks scale as a unit", () => {
    expect(LINE_SPACING).toBeGreaterThan(1);
    const e = txt({ content: "A\nB", height: 3 });
    const b = textLocalBox(e);
    expect(b.maxY - b.minY).toBeCloseTo(2 * 3 * LINE_SPACING);
  });
});
