#!/usr/bin/env python3
"""The plot raster's load-bearing assumption, checked in the engine that SHIPS.

    python3 tools/webkitProbe.py          # exit 0 fine, 1 broken, 2 cannot run

⚠⚠ **WHY THIS EXISTS AT ALL: THE PLOT PRE-PASS IS THE HALF `vitest` CANNOT
WATCH.** Rasterising a page needs a canvas and a PDF reader, so it lives in
`io/` and the headless suite cannot reach it. **This entity has twice come close
to shipping invisible, and both times the unwatched half was the one that
renders** -- `entityRenderer.ts` carried two prose warnings and shipped SOLID
invisible for two months and REGION invisible with 7,130 tests green.

⚠⚠ **AND THE PREVIEW PANE IS THE WRONG INSTRUMENT FOR THIS QUESTION.** It is
Electron/Chromium; Draft ships on WebKitGTK. Measured 2026-09-06 on one 69.7 Mpx
canvas: **PNG encoding took 843 ms in Chromium and 2547 ms in WebKitGTK**, a 4.3x
difference that would have turned into the advice "PNG is free, use it for
sharpness". A correct property of the wrong runtime.

What it checks, against `PLOT_RASTER_PIXELS` read out of the source rather than
copied here (a second copy is a second thing to rot):

1. A canvas at the cap ALLOCATES, and reads back what was drawn -- an over-limit
   canvas can allocate and return blank, so a readback is the only honest test.
2. `toBlob` produces real JPEG and PNG bytes, checked by MAGIC NUMBER. This is
   the capability `plotPdf` depends on: pdf-lib embeds encoded bytes only, with
   no raw-RGBA path.
3. The ceiling is comfortably above the cap, so the failure mode of a too-large
   sheet stays a REPORTED CLAMP and never an allocation error.

⚠ **What it does NOT cover**, stated here rather than left to look finished:
nothing about pdf.js, nothing about whether a rendered page is CORRECT, no
placement, no colour, and no PDF is produced or read. It answers "can this engine
hold and encode a page at the size the design assumes", which is the assumption
that was living in a report rather than in the tree.

⛔⛔ **AND A SECOND CHECK, SINCE 2026-10-20: THE DESKTOP IMPORT OF A DXF.**
`fixtures/ezdxf-dimstyles.dxf` imported in every vitest run and FAILED in the
AppImage -- *"Could not read ...: Type error"*. vitest had read the file as
text; the app reads BYTES and decodes them in `mergeDxfBytes`, which decoded
an R2000 cp1252 file as strict UTF-8 and threw at its one `±`. So the probe
bundles `tools/webkitImport.entry.ts` with esbuild and runs the app's own
`mergeDxfBytes` on the file's own bytes in this engine, requiring it to land,
say nothing in red, keep the file's dimension styles and decode the `±`.
"""
import json
import os
import re
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCE = os.path.join(ROOT, "src", "engine", "export", "plotGeometry.ts")


def cap_from_source():
    """⚠ Read the constant, never restate it. A copy here would agree with the
    code exactly until somebody changed one of them, which is the whole failure
    class this repo keeps finding in prose."""
    text = open(SOURCE, encoding="utf-8").read()
    m = re.search(r"export const PLOT_RASTER_PIXELS\s*=\s*([0-9_]+)", text)
    if not m:
        print("PLOT_RASTER_PIXELS not found in plotGeometry.ts -- has it moved?")
        sys.exit(1)
    return int(m.group(1).replace("_", ""))


PAGE = """<!doctype html><meta charset="utf-8"><title>probe</title><body><script>
window.__RESULT__ = null;
const CAP = __CAP__;
function real(w, h) {
  try {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d'); if (!x) return null;
    x.fillStyle = '#123456'; x.fillRect(w - 2, h - 2, 2, 2);
    const d = x.getImageData(w - 2, h - 2, 1, 1).data;
    return (d[0] === 0x12 && d[1] === 0x34 && d[2] === 0x56) ? c : null;
  } catch (e) { return null; }
}
async function magic(c, type) {
  const t0 = performance.now();
  const b = await new Promise(r => c.toBlob(r, type, 0.8));
  const ms = Math.round(performance.now() - t0);
  if (!b) return { ok: false, ms };
  const head = new Uint8Array(await b.slice(0, 8).arrayBuffer());
  return { ok: true, ms, bytes: b.size, head: Array.from(head) };
}
(async () => {
  const out = { cap: CAP, ua: navigator.userAgent };
  const side = Math.round(Math.sqrt(CAP));
  const c = real(side, side);
  out.allocatedAtCap = !!c;
  if (c) {
    const x = c.getContext('2d');
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, c.width, c.height);
    x.strokeStyle = '#222'; x.lineWidth = 3;
    for (let i = 0; i < 200; i++) {
      x.beginPath(); x.moveTo((i * 97) % c.width, (i * 181) % c.height);
      x.lineTo((i * 263) % c.width, (i * 331) % c.height); x.stroke();
    }
    out.jpeg = await magic(c, 'image/jpeg');
    out.png = await magic(c, 'image/png');
    c.width = c.height = 1;
  }
  let lo = 1, hi = 600;
  while (hi - lo > 4) {
    const mid = (lo + hi) / 2, s = Math.round(Math.sqrt(mid * 1e6));
    if (real(s, s)) lo = mid; else hi = mid;
  }
  out.ceilingMpx = Math.round(lo);
  window.__RESULT__ = out;
})();
</script>"""


IMPORT_FIXTURE = os.path.join(ROOT, "fixtures", "ezdxf-dimstyles.dxf")
IMPORT_ENTRY = os.path.join(ROOT, "tools", "webkitImport.entry.ts")
IMPORT_PAGE = """<!doctype html><meta charset="utf-8"><title>import</title><body>
<script>window.__RESULT__ = null;
window.onerror = (m, s, l, c, e) => { window.__RESULT__ = { ok: false, threw: String(m), stack: e && e.stack }; };</script>
<script src="fixture.js"></script>
<script type="module">
import "./bundle.js";
try { window.__RESULT__ = window.__IMPORT__(window.__BYTES__, "ezdxf-dimstyles.dxf"); }
catch (e) { window.__RESULT__ = { ok: false, threw: String(e), stack: e && e.stack }; }
</script>"""


def esbuild():
    """`node_modules/.bin/esbuild`, found the way node finds a package: up from ROOT."""
    d = ROOT
    while True:
        p = os.path.join(d, "node_modules", ".bin", "esbuild")
        if os.path.exists(p):
            return p
        up = os.path.dirname(d)
        if up == d:
            return None
        d = up


def import_check():
    """The desktop IMPORT of the dimension-style fixture, in this engine. Returns
    (failures, cannot_run_reason)."""
    tool = esbuild()
    if not tool:
        return [], "no esbuild under node_modules"
    work = tempfile.mkdtemp(prefix="webkit-import-")
    try:
        b = subprocess.run(
            [tool, IMPORT_ENTRY, "--bundle", "--format=esm", "--target=es2022", "--external:node:*",
             "--loader:.wasm=empty", "--define:import.meta.env={}", "--outfile=" + os.path.join(work, "bundle.js")],
            capture_output=True, text=True,
        )
        if b.returncode != 0:
            return [f"the import probe did not bundle: {b.stderr.strip()[-400:]}"], None
        with open(IMPORT_FIXTURE, "rb") as f:
            latin1 = f.read().decode("latin-1")
        with open(os.path.join(work, "fixture.js"), "w", encoding="utf-8") as f:
            f.write("window.__BYTES__ = " + json.dumps(latin1) + ";\n")
        page = os.path.join(work, "page.html")
        with open(page, "w", encoding="utf-8") as f:
            f.write(IMPORT_PAGE)
        raw = run_page(page, files=True)
    finally:
        subprocess.call(["rm", "-rf", work])
    if not raw:
        return [], "WebKitGTK produced no import result before the timeout"
    r = json.loads(raw)
    bad = []
    if not r.get("ok"):
        bad.append(f"IMPORT of {os.path.basename(IMPORT_FIXTURE)} did not land: {r}")
    red = [x["text"] for x in r.get("said", []) if x.get("severity") == "error"]
    if red:
        bad.append(f"IMPORT said something in red: {red}")
    if r.get("ok") and sorted(r.get("dimStyles", [])) != ["Lossy", "Open", "Standard", "Ticks"]:
        bad.append(f"IMPORT landed without the file's dimension styles: {r.get('dimStyles')}")
    # The '\u00b1' is only in a *D dimension picture, which IMPORT no longer keeps
    # (fix/087), so the decode is checked directly, in this engine.
    if r.get("ok") and not r.get("decodedPlusMinus"):
        bad.append("IMPORT landed, but the cp1252 '\u00b1' did not decode as itself in this engine")
    print(f"import : {'OK' if not bad else 'FAIL'} ({os.path.basename(IMPORT_FIXTURE)}, through mergeDxfBytes)")
    return bad, None


def run_page(path, files=False):
    import warnings

    # ⚠ `run_javascript` is deprecated in newer WebKitGTK and its replacement is
    # not in 4.1. The warning is API churn, not a defect here, and a probe whose
    # output is mostly noise is one nobody reads.
    warnings.filterwarnings("ignore", category=DeprecationWarning)
    import gi

    gi.require_version("WebKit2", "4.1")
    gi.require_version("Gtk", "3.0")
    from gi.repository import WebKit2, Gtk, GLib

    win = Gtk.OffscreenWindow()
    view = WebKit2.WebView()
    if files:
        # ⚠ A module page loading a sibling script from file:// needs this.
        settings = view.get_settings()
        settings.set_allow_file_access_from_file_urls(True)
        settings.set_allow_universal_access_from_file_urls(True)
    win.add(view)
    win.show_all()
    view.load_uri("file://" + path)
    box = {"value": None, "tries": 0}

    def poll():
        # ⚠ Stop once answered. A poll left running into the NEXT page's main
        # loop finds its own answer still there and quits that loop at once --
        # which is how the second check first read as "no result".
        if box["value"] is not None:
            return False
        box["tries"] += 1
        if box["tries"] > 180:
            Gtk.main_quit()
            return False

        def done(_v, res, _d=None):
            try:
                js = view.run_javascript_finish(res)
                raw = js.get_js_value().to_string()
            except Exception:
                return
            if raw and raw not in ("null", "undefined"):
                box["value"] = raw
                Gtk.main_quit()

        view.run_javascript(
            "window.__RESULT__ ? JSON.stringify(window.__RESULT__) : null", None, done, None
        )
        return True

    GLib.timeout_add(1000, poll)
    Gtk.main()
    return box["value"]


def main():
    # ⚠ Re-exec under Xvfb rather than asking the caller to remember. WebKitGTK
    # needs a display, and DMABUF must be off here -- see the NVIDIA note in the
    # build docs; without it the view never paints and every check reads as a
    # failure of the code rather than of the harness.
    #
    # ⚠⚠ ALWAYS under its own Xvfb, whatever DISPLAY the caller has. It used to
    # re-exec only when DISPLAY was unset, so a shell that had inherited the
    # desktop's DISPLAY (2026-10-31) ran WebKitGTK on the real screen with DMABUF
    # ON: "Failed to create GBM buffer", no import result, and the gate failed
    # twice on a commit that had passed an hour earlier. The marker stops the
    # re-exec from recursing; DMABUF is forced off on both sides of it.
    os.environ["WEBKIT_DISABLE_DMABUF_RENDERER"] = "1"
    if os.environ.get("AMDR_WEBKIT_PROBE_XVFB") != "1":
        if not shutil_which("xvfb-run"):
            print("CANNOT RUN: no xvfb-run")
            return 2
        env = dict(os.environ, WEBKIT_DISABLE_DMABUF_RENDERER="1", AMDR_WEBKIT_PROBE_XVFB="1")
        env.pop("DISPLAY", None)
        env.pop("WAYLAND_DISPLAY", None)
        return subprocess.call(
            ["xvfb-run", "-a", "-s", "-screen 0 1280x800x24", sys.executable, __file__],
            env=env,
        )
    try:
        import gi  # noqa: F401
    except Exception as e:
        print(f"CANNOT RUN: python-gi unavailable ({e})")
        return 2

    cap = cap_from_source()
    with tempfile.NamedTemporaryFile("w", suffix=".html", delete=False) as f:
        f.write(PAGE.replace("__CAP__", str(cap)))
        path = f.name
    try:
        raw = run_page(path)
    finally:
        os.unlink(path)

    if not raw:
        print("CANNOT RUN: WebKitGTK produced no result before the timeout")
        return 2

    r = json.loads(raw)
    print(f"engine : {r['ua']}")
    print(f"cap    : {cap / 1e6:.0f} Mpx (read from plotGeometry.ts)")
    print(f"ceiling: {r['ceilingMpx']} Mpx")
    bad = []
    if not r.get("allocatedAtCap"):
        bad.append(f"a canvas at the cap ({cap / 1e6:.0f} Mpx) DID NOT allocate in this engine")
    jpeg, png = r.get("jpeg") or {}, r.get("png") or {}
    if jpeg.get("head", [])[:3] != [0xFF, 0xD8, 0xFF]:
        bad.append(f"toBlob('image/jpeg') did not return JPEG bytes: {jpeg}")
    if png.get("head", [])[:4] != [0x89, 0x50, 0x4E, 0x47]:
        bad.append(f"toBlob('image/png') did not return PNG bytes: {png}")
    if r["ceilingMpx"] * 1e6 < cap * 1.2:
        bad.append(
            f"the ceiling ({r['ceilingMpx']} Mpx) leaves no room over the cap "
            f"({cap / 1e6:.0f} Mpx) -- the failure mode stops being a clamp"
        )
    if jpeg.get("ok"):
        print(f"jpeg   : {jpeg['ms']} ms, {jpeg['bytes'] / 1e6:.1f} MB")
    if png.get("ok"):
        print(f"png    : {png['ms']} ms, {png['bytes'] / 1e6:.1f} MB")
    imported, cannot = import_check()
    bad.extend(imported)
    for b in bad:
        print(f"FAIL: {b}")
    if cannot and not bad:
        print(f"CANNOT RUN the import check: {cannot}")
        return 2
    print("webkit probe: " + ("FAIL" if bad else "OK"))
    return 1 if bad else 0


def shutil_which(name):
    from shutil import which

    return which(name)


if __name__ == "__main__":
    sys.exit(main())
