#!/usr/bin/env python3
"""
An INDEPENDENT writer for TEXT STYLES and the texts that name them (0.6.7, the
read half of `textStyleImport.test.ts`).

Writes `fixtures/ezdxf-textstyles.dxf` and, beside it,
`fixtures/ezdxf-textstyles.json`: what ezdxf itself reads back -- every STYLE
record's font file, big font, TrueType family and its bold/italic bits, fixed
height, width factor, oblique angle and flags, each TEXT's, MTEXT's and
ATTDEF's style, and each DIMSTYLE's text style (DIMTXSTY).

Why ezdxf: the TrueType family is not group 3 (a FILE name) but the record's
`ACAD` xdata, and the flags are split across groups 70 and 71. A fixture
written by hand would carry the same reading as the code under test.

    python3 tools/ezdxfTextStyleFixture.py
    python3 tools/ezdxfTextStyleFixture.py --read FILE   # ezdxf's reading only
"""
import json
import os
import sys

import ezdxf

HERE = os.path.dirname(os.path.abspath(__file__))
DXF = os.path.join(HERE, "..", "fixtures", "ezdxf-textstyles.dxf")
JSON = os.path.join(HERE, "..", "fixtures", "ezdxf-textstyles.json")


def reading(path):
    doc = ezdxf.readfile(path)
    styles = []
    for s in doc.styles:
        d = s.dxf
        family, italic, bold = s.get_extended_font_data()
        styles.append({
            "name": d.name,
            "flags": d.flags,
            "font": d.font,
            "bigfont": d.get("bigfont", ""),
            "family": family,
            "bold": bold,
            "italic": italic,
            "height": d.get("height", 0),
            "width": d.get("width", 1),
            "oblique": d.get("oblique", 0),
            "generation": d.get("generation_flags", 0),
        })
    texts = []
    for layout in doc.blocks:  # model space and paper space are blocks too
        for e in layout:
            if e.dxftype() in ("TEXT", "MTEXT", "ATTDEF"):
                texts.append({"type": e.dxftype(), "style": e.dxf.style})
    dimstyles = {d.dxf.name: d.dxf.get("dimtxsty", "Standard") for d in doc.dimstyles}
    return {"ezdxf": ezdxf.__version__, "styles": styles, "texts": texts, "dimstyles": dimstyles}


if len(sys.argv) == 3 and sys.argv[1] == "--read":
    print(json.dumps(reading(sys.argv[2]), sort_keys=True, default=str))
    sys.exit(0)

doc = ezdxf.new("R2010")
msp = doc.modelspace()

# The file's own `Standard`, differing from Draft's, so that taking it is visible.
doc.styles.get("Standard").dxf.width = 0.9
# A TrueType family, bold and italic, at a fixed height.
heavy = doc.styles.add("Heavy Notes", font="arialbd.ttf")
heavy.set_extended_font_data("Arial", italic=True, bold=True)
heavy.dxf.height = 2.5
# A TrueType FILE with no family stated.
doc.styles.add("Plain TTF", font="times.ttf")
# Shape fonts: a sans, a serif, a monospace — every one a substitution.
condensed = doc.styles.add("Condensed", font="romans.shx")
condensed.dxf.width = 0.8
condensed.dxf.oblique = 15
doc.styles.add("Serif", font="romanc.shx")
doc.styles.add("Mono", font="monotxt.shx")
# The settings Draft cannot hold.
vertical = doc.styles.add("Vertical", font="romans.shx")
vertical.dxf.flags = 4
backwards = doc.styles.add("Mirrored", font="romans.shx")
backwards.dxf.generation_flags = 6
asian = doc.styles.add("Asian", font="txt.shx")
asian.dxf.bigfont = "bigfont.shx"

msp.add_text("HEAVY", dxfattribs={"style": "Heavy Notes", "height": 2.5})
msp.add_text("CONDENSED", dxfattribs={"style": "Condensed", "height": 1.5, "insert": (0, 5)})
msp.add_mtext("SERIF", dxfattribs={"style": "Serif", "char_height": 1.0, "insert": (0, 10)})
msp.add_text("NO STYLE", dxfattribs={"height": 1.0, "insert": (0, 15)})
block = doc.blocks.new("TAG")
block.add_attdef("NUMBER", (0, 0), dxfattribs={"style": "Mono", "height": 1.0})

dim = doc.dimstyles.new("Notes Dim")
dim.dxf.dimtxsty = "Condensed"

doc.saveas(DXF)
with open(JSON, "w") as f:
    json.dump(reading(DXF), f, indent=1, sort_keys=True, default=str)
print("wrote", DXF, JSON)
