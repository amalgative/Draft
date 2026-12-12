import { t, tPlural } from "../i18n/t";
import { useRef } from "react";
import { useModalFocus } from "./common/modalFocus";
import type { RecoveryFacts } from "../recovery/restore";

/**
 * *"Draft did not close properly — restore your unsaved work?"* (spec.md §13.3)
 *
 * ## ⛔⛔ THIS COMPONENT HAS NO LOGIC, ON PURPOSE
 *
 * `UnsavedCloseDialog`'s rule and its reason: there is no DOM in this suite, so
 * nothing here can be tested — every decision lives in `recovery/restore.ts`
 * (`performRecoveryChoice`, `recoveryFacts`, `pathVerdict`), which is. This is
 * a list of drawings, each named the way its tab was, and three answers.
 *
 * ⚠⚠ **THE ONE DIALOG, for both builds.** W2 built `RecoveryOfferDialog` for
 * the browser — one copy per dialog, asked in turn — and it was folded into this
 * on 2026-09-23. This is the base because a crash with six tabs open is six
 * copies, and `updates.md` §5's rule for exactly that shape is to NAME them all
 * at once rather than ask six times; and because only this one has room for the
 * desktop's *"the file is newer than this copy"* warning. What W2's carried is
 * kept: the retired slot's own wording (`facts.note`), Later on the backdrop and
 * Escape, Discard never primary, Restore focused.
 *
 * ⚠ **No new CSS** — `.modal*`, `.frow`, `.btn-row`, `.hint` and the section
 * rule are all in `tokens.css` already.
 */
export function RecoveryDialog({
  rows,
  busy,
  onChoose,
  onLater,
}: {
  readonly rows: readonly { readonly id: string; readonly facts: RecoveryFacts }[];
  /** A restore or discard is in flight — the buttons wait for it. */
  readonly busy: boolean;
  readonly onChoose: (id: string, choice: "restore" | "discard") => void;
  /** Keep every copy still listed, to be offered at the next start. */
  readonly onLater: () => void;
}) {
  // ⚠ A modal for the keyboard too: focus in on open, Tab kept inside, focus back on close (`ui/common/modalFocus.ts`).
  const frameRef = useRef<HTMLDivElement | null>(null);
  useModalFocus(frameRef);
  return (
    /*
     * ⚠ A backdrop click is LATER, never discard — the easiest thing in the
     * dialog to hit by accident must be the one that loses nothing.
     */
    <div className="modal-backdrop" onClick={onLater}>
      <div
        ref={frameRef}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={t("recovery.dialog.title")}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.stopPropagation();
          onLater();
        }}
      >
        <header className="modal-head">
          <strong>{t("recovery.dialog.title")}</strong>
        </header>
        <div className="modal-body">
          <p>{tPlural("recovery.dialog.intro", rows.length)}</p>
          {rows.map(({ id, facts }, i) => (
            <section key={id}>
              <div className="frow">
                <strong>{facts.name}</strong>
                <span className="btn-row">
                  {/*
                    ⚠ Discard is not primary and not focused: it is the one
                    answer that loses work, so it must not be what Enter does.
                  */}
                  <button className="btn" disabled={busy} onClick={() => onChoose(id, "discard")}>
                    {t("recovery.dialog.discard")}
                  </button>
                  <button
                    className="btn btn-primary"
                    disabled={busy}
                    autoFocus={i === 0}
                    onClick={() => onChoose(id, "restore")}
                  >
                    {t("recovery.dialog.restore")}
                  </button>
                </span>
              </div>
              {facts.note && <p>{facts.note}</p>}
              {facts.where && <p className="hint">{facts.where}</p>}
              {facts.autosaved && <p className="hint">{facts.autosaved}</p>}
              {facts.saved && <p className="hint">{facts.saved}</p>}
              {facts.warning && <p className="hint">{facts.warning}</p>}
            </section>
          ))}
        </div>
        <footer className="modal-foot">
          <span className="spacer" />
          <button className="btn" disabled={busy} onClick={onLater}>
            {t("recovery.dialog.later")}
          </button>
        </footer>
      </div>
    </div>
  );
}
