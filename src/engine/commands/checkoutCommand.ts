import type { Command } from "./history";
import type { Drawing } from "../scene/drawing";
import type { Entity } from "../scene/entity";
import type { TableRecord } from "../version/versionLog";
import type { VersionLog } from "../version/versionLog";
import { RestoreCommand } from "./restoreCommand";

/**
 * Switching branch — the LOG's head and the DRAWING moved together (§18.2).
 *
 * ⚠⚠ **Both, or neither, and that is the entire reason this class exists.** A
 * checkout that moved only the head left the drafter looking at the union of every
 * branch they had ever visited: work from `wip` still on screen while the log
 * recorded onto `main`, and every merge a no-op against a drawing that already held
 * everything. A checkout that moved only the drawing would put a branch's geometry
 * under another branch's history. Two commands could always be half-done by one
 * Ctrl+Z; one cannot.
 *
 * ⚠⚠ **It declares NO `versionDelta`, and that is deliberate rather than an
 * oversight.** The step this applies is navigation, not work — nobody drew it. If it
 * were recorded, the branch being switched TO would gain a step undoing the other
 * branch's edits, so its history would describe work its drafter never did and the
 * next merge would replay that fiction onto the trunk. The undo stack is where a
 * checkout belongs; the version log is where WORK belongs, and §18.1's rule that
 * restoring appends is about the second of those.
 *
 * ⚠ **Undo puts the head back too.** Without that, a drafter who pressed Ctrl+Z after
 * a checkout would have the old branch's geometry on screen and the new branch's name
 * in the log — the exact half-state the previous paragraph exists to prevent, arrived
 * at from the other side.
 */
export class CheckoutCommand implements Command {
  readonly label: string;
  private readonly inner: RestoreCommand;
  private readonly from: string;

  constructor(
    drawing: Drawing,
    private readonly versions: VersionLog,
    private readonly to: string,
    entities: { before: readonly Entity[]; after: readonly Entity[] },
    tables: { before: readonly TableRecord[]; after: readonly TableRecord[] },
    /**
     * Which SPACE each id belongs in (§9) — `switchDelta` computes it from BOTH
     * divergent chains.
     *
     * ⚠⚠ **Without it a checkout wrote a branch's SHEET geometry into the model.**
     * A checkout brings the drawing with it, so this is every sheet on every branch
     * a drafter ever visits, not an edge case. `RestoreCommand` grew this parameter
     * for the identical failure on the restore path and this caller was one of three
     * never given it — found by sweeping the callers rather than by any test.
     */
    spaces?: ReadonlyMap<string, string>,
  ) {
    this.from = versions.branch();
    this.label = `Switch to "${to}"`;
    // ⚠ The geometry half is `RestoreCommand`, not a reimplementation of it. It
    // already writes entities and four kinds of name table as one step, in the order
    // that never leaves geometry naming a layer nothing defines — and a second copy
    // of that would drift the moment either learned about a fifth kind.
    this.inner = new RestoreCommand(drawing, entities, tables, this.label, spaces);
  }

  do(): void {
    this.inner.do();
    this.versions.checkout(this.to);
  }

  undo(): void {
    this.versions.checkout(this.from);
    this.inner.undo();
  }
}
