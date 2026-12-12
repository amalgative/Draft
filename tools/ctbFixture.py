"""Build a .ctb with ezdxf (the oracle), written with the reference application's
60-byte header.

ezdxf's own `save` packs the header with native "LLL" (8 bytes each on LP64),
which its own reader cannot open; this writes the content ezdxf generates
under the header the reference application uses.
"""
import json, struct, sys, zlib
from io import StringIO
import ezdxf.addons.acadctb as m

out_dir = sys.argv[1]
t = m.new_ctb()
t.description = "Office pens"
s = t[1]; s.color = (0, 0, 0); s.set_lineweight(0.5)          # red -> black 0.50
s = t[2]; s.screen = 40                                        # yellow screened 40%
s = t[3]; s.color = (12, 34, 56); s.set_lineweight(0.35)       # green -> navy 0.35
s = t[5]; s.set_lineweight(0.77)                               # custom weight appended
s = t[7]; s.set_lineweight(0.18)                               # foreground 0.18
s = t[8]; s.linetype = 2                                       # ISO linetype index: a loss
s = t[9]; s.grayscale = True                                   # per-pen grey: a loss

buf = StringIO(); t.write_content(buf); buf.write(chr(0))
body = buf.getvalue().encode()
comp = zlib.compress(body)
with open(f"{out_dir}/ezdxf-office.ctb", "wb") as f:
    f.write(b"PIAFILEVERSION_2.0,CTBVER1,compress\r\npmzlibcodec")
    f.write(struct.pack("<III", zlib.adler32(comp), len(body), len(comp)))
    f.write(comp)

# what ezdxf itself says the pens are, for the test to compare against
expect = {}
for aci in range(1, 256):
    st = t[aci]
    e = {}
    if st.color is not None: e["color"] = "#%02x%02x%02x" % st.color
    if st.screen != 100: e["screening"] = st.screen
    lw = t.get_lineweight(aci)
    if lw: e["lineweight"] = round(lw, 4)
    if e: expect[aci] = e
json.dump(expect, open(f"{out_dir}/ezdxf-office.expected.json", "w"), indent=1, sort_keys=True)
print("ok", len(expect))
