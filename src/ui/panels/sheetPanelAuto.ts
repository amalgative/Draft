/**
 * The Sheet panel OPENS BY ITSELF on a sheet and HIDES in model space, and a
 * drafter who closes it is remembered (decided 2026-10-06, chosen from options).
 *
 * ⚠⚠ **What is remembered is APP-WIDE, not per drawing** — decided here, and
 * the reason is what a close MEANS. A drafter who closes the panel is saying
 * "I lay out sheets without it", which is a habit of the person rather than a
 * property of the file; per drawing, the panel would pop up again on every
 * drawing they opened and the close would have to be repeated forever. It is
 * stored as `drafting.sheetPanelAuto` beside the panel widths, which are the
 * same kind of fact.
 *
 * The rules, all of them here so they can be tested without a dock:
 *
 * | event | auto on | auto off |
 * |---|---|---|
 * | the active drawing moves to a SHEET | open it | nothing |
 * | the active drawing moves to MODEL space | hide it if open | hide it if open |
 * | the DRAFTER closes it (✕, the rail, `SHEETPANEL`) | turn auto OFF | — |
 * | the DRAFTER opens it (the rail, the Window menu, `SHEETPANEL`) | — | turn auto ON |
 *
 * ⚠⚠ **A hide is not a close.** The panel leaving because the drafter went to
 * model space must not count as them closing it, or the first trip to model
 * space would switch the feature off for good. dockview reports both removals
 * through the same `onDidRemovePanel`, so this controller marks its OWN opens
 * and hides while it performs them, and the shell asks it whether a removal was
 * its own. **A workspace rebuild is not a close either** — the shell passes
 * `rearranging` for that.
 *
 * ⚠ **Edge-triggered.** It acts when the space CHANGES, not on every
 * notification: a drafter who opens the panel by hand in model space (to read
 * what it says there) keeps it until they next change space, rather than having
 * it whisked away by the next keystroke's repaint.
 */
export interface SheetDock {
  /** Is the panel in the dock right now? */
  isOpen(): boolean;
  open(): void;
  /** Take it out of the dock. */
  close(): void;
}

export interface SheetPanelMemory {
  get(): boolean;
  set(auto: boolean): void;
}

export class SheetPanelAuto {
  /** The last space this saw — null until the first report, so the first report always acts. */
  private onSheet: boolean | null = null;
  /** True while THIS controller is adding or removing the panel. */
  private acting = false;

  constructor(
    private readonly dock: SheetDock,
    private readonly memory: SheetPanelMemory,
    /** Whether the build offers the panel at all (its stage) — a hidden panel never opens itself. */
    private readonly offered: () => boolean = () => true,
  ) {}

  /** The active drawing is (now) on a sheet, or in model space. */
  spaceIs(onSheet: boolean): void {
    if (this.onSheet === onSheet) return;
    this.onSheet = onSheet;
    if (onSheet) {
      if (this.memory.get() && this.offered() && !this.dock.isOpen()) this.act(() => this.dock.open());
    } else if (this.dock.isOpen()) {
      this.act(() => this.dock.close());
    }
  }

  /**
   * dockview removed the panel. Counts as the drafter's close only when this
   * controller was not the one hiding it and the shell is not rebuilding.
   */
  removed(rearranging: boolean): void {
    // ⚠ `acting` here is an EQUIVALENT MUTANT today, measured 2026-10-06: the
    // controller only ever hides on the way INTO model space, and `spaceIs` has
    // already recorded `onSheet = false` by then, so the guard below returns
    // first. It stays because the two guards answer different questions — "did
    // I do this?" and "was it on a sheet?" — and the day the controller closes
    // the panel for any other reason, only this one will be right. (`acting` in
    // `added` is NOT equivalent: its test fails without it.)
    if (this.acting || rearranging) return;
    // ⚠ Only a close made ON A SHEET switches the feature off. In model space
    // the panel is open because the drafter asked for it there; putting it
    // away again says nothing about whether they want it on a sheet.
    if (this.onSheet === false) return;
    this.memory.set(false);
  }

  /** dockview added the panel. A drafter's own open turns the feature back on. */
  added(rearranging: boolean): void {
    if (this.acting || rearranging) return;
    this.memory.set(true);
  }

  private act(f: () => void): void {
    this.acting = true;
    try {
      f();
    } finally {
      this.acting = false;
    }
  }
}
