#!/usr/bin/env python3
"""
Inject a key into a display by RAW KEYCODE, bypassing xdotool's keysym lookup.

⚠⚠ **Why this exists: `xdotool key F3` does NOT send F3 on `:98`. It sends
Alt+F3.** Two sessions read the resulting "nothing happened" as a defect in the
application — see `tools/instruments.md`. The app was correct both times: it
received `alt+f3`, which matches no binding, and did nothing.

Proven with an X key-probe window on the same display: `xdotool key F7` put
`Alt_L (keycode 64)` on the wire immediately before `F7 (keycode 73)`, while
`xdotool key Escape` and `xdotool type "a"` sent no modifier at all. So it is
specific to the function keys, which is exactly the set the status-bar toggles
use — and exactly the set nothing else in the harness exercises.

⚠ The likely reason, stated as a guess because it was not proven: `:98`'s keymap
gives each function key SEVEN keysyms —

    keycode  69 = F3 F3 F3 F3 F3 F3 XF86Switch_VT_3

— and the last one conventionally needs Ctrl+Alt. The observation is solid; the
mechanism is not, so do not repeat it as fact.

⚠ `xdotool key --clearmodifiers` does NOT help. It clears modifiers that are
already held; here xdotool is *adding* one on purpose as part of producing the
keysym. And this xdotool build has no `--keycode` option, which is why this
script exists rather than a flag.

## Use

    python3 tools/sendkey.py :98 69        # F3  -> Object Snap
    python3 tools/sendkey.py :98 73        # F7  -> Grid Display
    python3 tools/sendkey.py :98 69 73     # several, in order

Focus the target window first (`xdotool windowfocus --sync <win>`); XTEST
delivers to whatever holds the input focus.

⚠ Keycodes are per-display. Read them off the live server rather than trusting
this list — `xmodmap -pke | grep -E '= F[0-9]'`. On `:98` on 2026-08-20:

    F3 = 69   F5 = 71   F7 = 73   F8 = 74   F9 = 75   F10 = 76

which is Draft's whole F-key row (`DEFAULT_KEYBINDINGS` in
`src/commands/keybindings.ts`).

## ⚠ Prove it moved, and against a control

A chip that does not change looks identical to a key that never arrived. Measure
the PIXEL, and measure a chip you did NOT touch in the same capture:

    magick shot.png -crop 60x14+1288+1045 +repage -format "%[pixel:p{30,7}]" info:

`srgb(0,162,255)` is `--accent`, i.e. ON. `srgb(22,24,29)` is the bar behind a
transparent chip, i.e. OFF.
"""

import sys
import time

from Xlib import X, display
from Xlib.ext import xtest


def main(argv: list[str]) -> int:
    if len(argv) < 3:
        print(__doc__)
        return 2

    dpy_name = argv[1]
    keycodes = [int(a) for a in argv[2:]]

    # ⚠ Never :0 — a person works there. The check is here rather than in the caller
    # because a shell loop is exactly where the display gets left off by mistake.
    if dpy_name in (":0", ":0.0"):
        print("refusing to drive :0 — that is the working desktop", file=sys.stderr)
        return 1

    d = display.Display(dpy_name)
    for kc in keycodes:
        xtest.fake_input(d, X.KeyPress, kc)
        d.sync()
        time.sleep(0.05)
        xtest.fake_input(d, X.KeyRelease, kc)
        d.sync()
        time.sleep(0.15)
    print(f"sent keycodes {keycodes} to {dpy_name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
