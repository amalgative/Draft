#!/usr/bin/env python3
"""
An INDEPENDENT reading of a stretched, nested block reference (spec.md §7.4, §13.2).

Writes `fixtures/ezdxf-nonuniform-block.dxf` and, beside it, what `ezdxf` says
that file DRAWS: every leaf entity in world coordinates, and the layer and
colour each one resolves to.

⚠⚠ **Why ezdxf, and why a fixture rather than a gate step.** Draft's reader and
its block walk are the thing under test, so a round trip through them proves
only that Draft agrees with Draft. ezdxf is a separate implementation by other
people (`tools/dxfOracle.mjs` says the same), and it answers both halves of the
question with its own code: each entity's `transform()` places it under a
NON-UNIFORM scale — a CIRCLE or ARC that refuses becomes `Ellipse.from_arc`, a
bulged LWPOLYLINE becomes its LINEs and ARCs, a TEXT gets a width factor and an
oblique — and the drawing add-on's `RenderContext` resolves layer 0 and ByBlock
inside a reference the conventional way. The result is committed as JSON so
`npm test` reads it without Python, as the DWG `*-real.json` fixtures are;
rerun this script to re-take it.

⛔⛔ **The walk COMPOSES MATRICES and does not call `Insert.virtual_entities()`
on a nested reference — because ezdxf 1.4.4 gets that case wrong.** `OUTER` is
placed at {x:2, y:1} and holds `INNER` turned 30°: a SHEAR, which no INSERT can
hold. `virtual_entities()` re-expresses the nested INSERT as one anyway —
xscale 2, yscale 1, rotation 36.1° — and does not raise its own
`InsertTransformationError`, so a 10-unit line inside comes out 20.0 long where
the composed map `inner.matrix44() @ outer.matrix44()` gives 18.03. Measured
2026-09-23 with ezdxf's own matrices. Composing is what the reference
application's INSERT definition says; the per-entity `transform()` is still
ezdxf's, so the per-type maths stays independent of Draft's.

    python3 tools/ezdxfBlockOracle.py
"""
import json
import math
import os

import ezdxf
from ezdxf.addons.drawing.properties import RenderContext
from ezdxf.entities import Ellipse
from ezdxf.math.transformtools import NonUniformScalingError

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DXF = os.path.join(HERE, "..", "fixtures", "ezdxf-nonuniform-block.dxf")
OUT_JSON = os.path.join(HERE, "..", "fixtures", "ezdxf-nonuniform-block.json")


def build():
    doc = ezdxf.new("R2018")
    doc.layers.add("RED", color=1)
    doc.layers.add("OWN", color=5)
    msp = doc.modelspace()

    inner = doc.blocks.new("INNER", base_point=(0, 0))
    inner.add_line((0, 0), (10, 0), dxfattribs={"layer": "0"})
    inner.add_line((0, 2), (10, 2), dxfattribs={"layer": "OWN", "color": 0})  # ByBlock
    inner.add_line((0, 4), (10, 4), dxfattribs={"layer": "OWN"})
    inner.add_circle((2, 6), 1, dxfattribs={"layer": "OWN"})
    inner.add_arc((6, 6), 1.5, 20, 160, dxfattribs={"layer": "0"})
    inner.add_lwpolyline(
        [(0, 9, 0, 0, 0), (4, 9, 0, 0, 0.5), (8, 9, 0, 0, 0), (8, 11, 0, 0, 0)],
        format="xyseb",
        dxfattribs={"layer": "OWN"},
    )
    inner.add_text("ABCD", height=1, rotation=30, dxfattribs={"layer": "OWN", "insert": (1, 13)})

    outer = doc.blocks.new("OUTER", base_point=(0, 0))
    outer.add_blockref("INNER", (1, 1), dxfattribs={"rotation": 30, "color": 6, "layer": "0"})
    outer.add_circle((0, 0), 2, dxfattribs={"layer": "0"})

    outer2 = doc.blocks.new("OUTER2", base_point=(0, 0))
    outer2.add_blockref("INNER", (1, 1), dxfattribs={"color": 6, "layer": "0"})

    msp.add_blockref("OUTER", (3, -2), dxfattribs={"xscale": 2, "yscale": 1, "rotation": 20, "layer": "RED"})
    msp.add_blockref("OUTER2", (100, 0), dxfattribs={"xscale": 2, "yscale": 1, "layer": "RED"})
    return doc


def leaf(e):
    t = e.dxftype()
    d = {"type": t}
    if t == "LINE":
        d["a"] = list(e.dxf.start)[:2]
        d["b"] = list(e.dxf.end)[:2]
    elif t == "ELLIPSE":
        d["center"] = list(e.dxf.center)[:2]
        d["major"] = list(e.dxf.major_axis)[:2]
        d["ratio"] = e.dxf.ratio
        full = math.isclose((e.dxf.end_param - e.dxf.start_param) % math.tau, 0, abs_tol=1e-12)
        if not full:
            d["start"] = list(e.start_point)[:2]
            d["end"] = list(e.end_point)[:2]
    elif t == "TEXT":
        d["at"] = list(e.dxf.insert)[:2]
        d["height"] = e.dxf.height
        d["rotation"] = e.dxf.rotation
        d["width"] = e.dxf.width
        d["oblique"] = e.dxf.oblique
    else:
        raise TypeError(f"unhandled leaf {t}")
    return d


def placed(e, m):
    """ezdxf's own per-type transform, with its own non-uniform fallbacks (`explode.py`)."""
    copy = e.copy()
    try:
        copy.transform(m)
        yield copy
    except NonUniformScalingError:
        if e.dxftype() in ("ARC", "CIRCLE"):
            yield Ellipse.from_arc(e).transform(m)
        elif e.dxftype() == "LWPOLYLINE":
            for part in e.virtual_entities():
                yield from placed(part, m)
        else:
            raise


def walk(doc, ref, m_parent, ctx, out):
    m = ref.matrix44() if m_parent is None else ref.matrix44() @ m_parent
    ctx.push_state(ctx.resolve_all(ref))
    for e in doc.blocks[ref.dxf.name]:
        if e.dxftype() == "INSERT":
            walk(doc, e, m, ctx, out)
            continue
        p = ctx.resolve_all(e)
        for t in placed(e, m):
            d = leaf(t)
            d["resolvedLayer"] = p.layer
            d["resolvedColor"] = p.color[:7].lower()
            out.append(d)
    ctx.pop_state()


def main():
    doc = build()
    doc.saveas(OUT_DXF)
    ctx = RenderContext(doc)
    ctx.set_current_layout(doc.modelspace())
    result = {"ezdxf": ezdxf.__version__, "references": {}}
    for ref in doc.modelspace().query("INSERT"):
        out = []
        walk(doc, ref, None, ctx, out)
        result["references"][ref.dxf.name] = out
    with open(OUT_JSON, "w") as f:
        json.dump(result, f, indent=1)
        f.write("\n")
    print(f"wrote {OUT_DXF} and {OUT_JSON}")


if __name__ == "__main__":
    main()
