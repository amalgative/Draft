#!/usr/bin/env python3
"""
An INDEPENDENT writer for long and multi-line DXF text (0.6.7, the read half
of `mtextLongText.test.ts`).

Writes `fixtures/ezdxf-longtext.dxf` and, beside it,
`fixtures/ezdxf-longtext.json`: what ezdxf itself reads back -- each MTEXT's
text (`.text`, chunks assembled), its plain words (`plain_text()`) and its
caret-decoded text (`caret_decode`), each TEXT's the same, and each multi-line ATTDEF's and ATTRIB's embedded MTEXT the same way.

Why ezdxf: a string longer than 250 characters is split into group-3 chunks
followed by group 1 (`split_mtext_string`), and a multi-line attribute carries
its text in an embedded MTEXT after `101 Embedded Object`. A fixture written
by hand would carry the same reading as the code under test.

    python3 tools/ezdxfLongTextFixture.py
    python3 tools/ezdxfLongTextFixture.py --read FILE   # ezdxf's reading only
"""
import json
import os
import sys

import ezdxf
from ezdxf.entities import MText
from ezdxf.tools.text import caret_decode
from ezdxf.math import Vec2
from ezdxf.render import mleader

HERE = os.path.dirname(os.path.abspath(__file__))
DXF = os.path.join(HERE, "..", "fixtures", "ezdxf-longtext.dxf")
JSON = os.path.join(HERE, "..", "fixtures", "ezdxf-longtext.json")


def reading(path):
    doc = ezdxf.readfile(path)
    mtexts = [{"text": e.text, "plain": e.plain_text(), "decoded": caret_decode(e.text)} for e in doc.modelspace().query("MTEXT")]
    attributes = []
    for layout in doc.blocks:  # model space is a block too
        for e in layout:
            if e.dxftype() == "INSERT":
                for a in e.attribs:
                    attributes.append(_attribute(a))
            elif e.dxftype() == "ATTDEF":
                attributes.append(_attribute(e))
    texts = [{"text": e.dxf.text, "decoded": caret_decode(e.dxf.text)} for e in doc.modelspace().query("TEXT")]
    notes = [caret_decode(e.context.mtext.default_content) for e in doc.modelspace().query("MULTILEADER")]
    return {"ezdxf": ezdxf.__version__, "mtexts": mtexts, "attributes": attributes, "texts": texts, "notes": notes}


def _attribute(a):
    out = {"type": a.dxftype(), "tag": a.dxf.tag, "text": a.dxf.text, "multiline": a.has_embedded_mtext_entity}
    if a.has_embedded_mtext_entity:
        m = a.virtual_mtext_entity()
        out["mtext"] = m.text
        out["plain"] = m.plain_text()
    return out


if len(sys.argv) == 3 and sys.argv[1] == "--read":
    print(json.dumps(reading(sys.argv[2]), sort_keys=True))
    sys.exit(0)

doc = ezdxf.new("R2018")
msp = doc.modelspace()
# 120 numbered words, 960 characters: four chunks, so any reordering or loss shows.
long = "".join(f"WORD{i:03d} " for i in range(120)).strip()
msp.add_mtext(long, dxfattribs={"insert": (0, 0)})
# Exactly one chunk and an empty remainder is not written; 251 is one chunk and one character.
msp.add_mtext("A" * 250 + "Z", dxfattribs={"insert": (0, -10)})
msp.add_mtext("SHORT NOTE", dxfattribs={"insert": (0, -20)})
# Caret notation (0.6.7, `dxfCaretDecode`): a tab, a line feed, a literal caret, ASCII 30,
# written as the format stores them; ezdxf's `caret_decode` is the reading.
CARETS = "1.^IALL STEEL^JSECOND caret^ sign ctrl^^ end"
msp.add_mtext(CARETS, dxfattribs={"insert": (0, -30)})
# A long one full of pairs: ezdxf's split never parts a pair, so decoding the joined string is safe.
msp.add_mtext(("TAB^I" * 60).strip(), dxfattribs={"insert": (0, -50)})

block = doc.blocks.new("TAG")
single = block.add_attdef("ROOM", (0, 0), "101")
multi = block.add_attdef("NOTE", (0, -2), "FIRST")
mt = MText.new()
mt.text = "FIRST LINE\\P" + long
multi.set_mtext(mt)

ref = msp.add_blockref("TAG", (50, 0))
ref.add_attrib("ROOM", "102", (50, 0))
value = ref.add_attrib("NOTE", "ONE", (50, -2))
mv = MText.new()
mv.text = "ONE\\PTWO " + long
value.set_mtext(mv)

# A MULTILEADER's note is caret-encoded too (its 304).
note = msp.add_multileader_mtext("Standard")
note.set_content("NOTE^IONE caret^ X")
note.add_leader_line(mleader.ConnectionSide.left, [Vec2(80, 0)])
note.build(insert=Vec2(84, 3))

# Last, so the MTEXTs above are the model space's first texts in order.
msp.add_text("A^IB caret^ C", dxfattribs={"insert": (0, -40)})

doc.saveas(DXF)
with open(JSON, "w") as f:
    json.dump(reading(DXF), f, indent=1, sort_keys=True)
print("wrote", DXF, JSON)
