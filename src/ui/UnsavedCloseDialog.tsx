import { t, tPlural } from "../i18n/t";
import { useRef } from "react";
import { useModalFocus } from "./common/modalFocus";
import type { CloseChoice } from "../commands/file/closeDecision";

/**
 * *"Closing would lose work — Save, Don't Save, or Cancel?"*
 *
 * ⚠⚠ **Reported 2026-09-11: the window's ✕ was clicked five times for five red
 * lines and no way to act.** The refusal named `QUIT`, a command the drafter would
 * then have to go and type — *it should show a pop-up asking*. And the two close
 * paths disagreed: typing `CLOSE` ASKED while clicking the ✕ REFUSED, so **the
 * gesture a drafter actually uses was the one with no affordance.**
 *
 * ## ⛔⛔ THIS COMPONENT HAS NO LOGIC, ON PURPOSE
 *
 * There is no jsdom and no testing-library in this repo, so **nothing here can
 * be tested by any test in it** — which is exactly how the tab's ✕ came to
 * destroy a drawing silently in the first place. So every decision lives in
 * `performCloseChoice`, which is tested against injected dependencies: both
 * guards authorised, in order, before the close; a refused save keeping the
 * window; Cancel authorising nothing. This is three buttons and a sentence.
 *
 * ⚠ **No new CSS.** `.modal-backdrop`, `.modal`, `.modal-head`, `.modal-body`,
 * `.modal-foot`, `.spacer`, `.btn` and `.btn-primary` are all in the stylesheet
 * already, so there is no class here that nothing styles — the defect four of
 * the assistant panel's classes shipped with.
 *
 * ⚠⚠ Checked, and my first check was wrong: a `^\.btn-primary` grep found NOTHING
 * because the rule is `.btn.btn-primary` — a compound selector. **An anchored
 * pattern cannot see a class that is only ever styled in combination**, and the
 * stylesheet records `.btn-primary` genuinely having had no rule once, so the
 * false negative looked exactly like the real defect.
 */
export function UnsavedCloseDialog({
  names,
  notes = [],
  onChoose,
}: {
  /** The drawings that would be lost, already labelled. */
  readonly names: readonly string[];
  /**
   * Why any of them is unsaved when the drafter may not know — already
   * sentences (`unsavedBecause`). A drawing only OPENED, whose filleted solids
   * were rebuilt, otherwise asks to be saved with no reason given.
   */
  readonly notes?: readonly string[];
  readonly onChoose: (choice: CloseChoice) => void;
}) {
  // ⚠ A modal for the keyboard too: focus in on open, Tab kept inside, focus back on close (`ui/common/modalFocus.ts`).
  const frameRef = useRef<HTMLDivElement | null>(null);
  useModalFocus(frameRef);
  return (
    /*
     * ⚠ A backdrop click is CANCEL, never discard. The backdrop is the easiest
     * thing in the dialog to hit by accident, so the one gesture that loses work
     * must not be reachable that way — `NewFileDialog` makes the same call.
     */
    <div className="modal-backdrop" onClick={() => onChoose("cancel")}>
      <div
        ref={frameRef}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={t("close.dialog.title")}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          // ⚠ Escape is cancel, and stops here: an open dialog is the nearest
          // thing listening, and letting it through would cancel a command too.
          if (e.key !== "Escape") return;
          e.stopPropagation();
          onChoose("cancel");
        }}
      >
        <header className="modal-head">
          <strong>{t("close.dialog.title")}</strong>
        </header>
        <div className="modal-body">
          {/*
            ⚠ The drawings are NAMED, not counted. `updates.md` §5 already ruled
            on this exact shape for the update restart — *"you have unsaved
            changes" over six open tabs is a warning a drafter cannot act on* —
            and a gesture that would take all six is the same question.
          */}
          <p>{tPlural("close.dialog.body", names.length, { names: names.join(", ") })}</p>
          {notes.map((note) => (
            <p key={note}>{note}</p>
          ))}
        </div>
        <footer className="modal-foot">
          <span className="spacer" />
          <button className="btn" onClick={() => onChoose("cancel")}>
            {t("close.dialog.cancel")}
          </button>
          {/*
            ⚠⚠ **Not `btn-primary`, and not focused.** This is the only button
            here that destroys work, so it must not be what Enter does — the same
            call `QUIT` makes by defaulting its prompt to `No`: *"a default that
            quit would make the safest key the destructive one."*
          */}
          <button className="btn" onClick={() => onChoose("discard")}>
            {t("close.dialog.discard")}
          </button>
          <button className="btn btn-primary" autoFocus onClick={() => onChoose("save")}>
            {t("close.dialog.save")}
          </button>
        </footer>
      </div>
    </div>
  );
}
