import { useEffect, useReducer, useRef, useState } from "react";
import { t } from "../../i18n/t";
import { useLanguage } from "../../i18n/useLanguage";
import { PanelMenu, usePanelMenu } from "./panelMenu";
import { panelLevelItems } from "./panelLevelMenu";
import { Select } from "../common/Select";
import { ASSISTANT_PROVIDERS, providerById, type ProviderId } from "../../assistant/providers";
import { getChosenProvider, onChosenProviderChange, setChosenProvider } from "../../assistant/providerChoice";
import { onKeysChanged } from "../../assistant/keyStore";
import { detectLocalRunner, type LocalDetection } from "../../assistant/localRunner";
import { assistantReport, statusMessage } from "../../commands/settings/assistantCommand";
import {
  ACCEPT_KEYWORD,
  REJECT_KEYWORD,
  answerAccept,
  isAwaitingAccept,
} from "../../assistant/proposalSession";
import { askTheAssistant } from "../../commands/askTheAssistant";
import { ASK_PREFIX } from "../../commands/askPrefix";
import {
  askThread,
  onAskThreadChange,
  setAskDraft,
  takeAskFocus,
} from "../../assistant/askThread";
import type { AssistantStatus } from "../../assistant/panelState";
import type { CommandSession } from "../../commands/session";

/**
 * The Assistant panel (`plan.md` 7.3, spec.md §11.4).
 *
 * ⚠⚠ **THE MECHANISM ALREADY SHIPS AND THIS IS NOT IT.** `ASSISTANT`/`AI` asks a
 * model, `proposal.ts` decides what may run, and `proposalSession.ts` runs it
 * with its undo step held and puts the drawing back on a reject. **A drafter can
 * do all of that from the command line today.** This panel adds the one thing
 * the command line cannot: **seeing whether the assistant can help you BEFORE
 * asking it to.**
 *
 * ⚠ §11.4's rule is that nothing a panel does is reachable only by clicking, and
 * this satisfies it the way that matters: **the Ask field runs the same command
 * with the same question, exactly as typing would** — and since 2026-10-31
 * typing it is literally the same function: a command-line line starting with a
 * backtick and this field both call `askTheAssistant`. It is a KEYBOARD, not a
 * second driver — so there is no second refusal path, and no second place that
 * decides what a proposal may contain. **There is deliberately no Ask BUTTON
 * either**: a field committed with Enter is the typing it stands in for, and a
 * button would be the first thing here reachable only by clicking.
 *
 * ⚠⚠ **KEEP AND DISCARD ARE BUTTONS, AND THEY ARE THE SAME KEYBOARD.** This
 * panel shipped without them on the argument that *"a panel making rejection one
 * click makes `assistant.refuse.notRestored` cheaper to reach"*. **It was ruled the
 * other way on 2026-09-07** — and the hazard being guarded against was never the
 * button, it was a SECOND RESOLVE PATH. There is none here: the buttons submit
 * `ACCEPT_KEYWORD`/`REJECT_KEYWORD` into the prompt `startProposal` is already
 * parked on, so `run.ran.reject()` still runs and `notRestored` still fires if
 * the drawing does not come back. **`submitText` echoes the answer as `"input"`,
 * so a click and a typed `Yes` leave the SAME transcript.**
 *
 * ⚠⚠ **They exist only while that prompt is pending, which is `acceptAsk`'s own
 * reasoning arriving through the mouse.** It refuses to register its def because
 * *"a drafter could type it out of nowhere and accept a proposal that was never
 * made"*; **an always-live button is that same door**, submitting `Yes` into
 * whatever question happened to be up — a point prompt mid-LINE takes it as
 * text. `isAwaitingAccept` is the gate and lives beside the id it matches.
 */
/**
 * ⚠ `promptSeq` is a COUNTER and it is why this component re-renders at all.
 * `pendingPrompt` is read off the session rather than held in state — a copy
 * would be one prompt behind — and nothing about a React tree notices a
 * getter changing. **App bumps this on every `onPromptChange`**, including when
 * the prompt TEXT is unchanged, which is the case a text comparison misses:
 * two proposals in a row ask the same question.
 */
export function AssistantPanel({
  session,
  promptSeq,
}: {
  session: CommandSession;
  promptSeq: number;
}) {
  /** ⚠ dockview mounts this outside App's tree, so it needs its own subscription. */
  useLanguage();
  // ⚠ Named in a void expression so its purpose survives: it exists to CAUSE the
  // render in which `session.pendingPrompt` is re-read, and a prop that is never
  // mentioned in a body reads as dead to the next person to open this file.
  void promptSeq;
  const menu = usePanelMenu();
  const [statuses, setStatuses] = useState<AssistantStatus[] | null>(null);
  const [chosen, setChosen] = useState<ProviderId>(() => getChosenProvider());
  const [, threadChanged] = useReducer((n: number) => n + 1, 0);
  useEffect(() => onAskThreadChange(threadChanged), []);
  useEffect(() => onChosenProviderChange(() => setChosen(getChosenProvider())), []);
  const drawing = session.currentDrawing();
  const [, drawingChanged] = useReducer((n: number) => n + 1, 0);
  useEffect(() => drawing.subscribe(drawingChanged), [drawing]);
  const [keyVersion, bumpKeys] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    onKeysChanged(() => bumpKeys());
    return () => onKeysChanged(null);
  }, []);
  const thread = askThread(drawing);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const consented = drawing.aiCloudConsent;

  useEffect(() => {
    let live = true;
    const drawingId = drawing.id;
    void (async () => {
      const local: LocalDetection = await detectLocalRunner((url, init) =>
        fetch(url, init) as unknown as Promise<{ ok: boolean; json(): Promise<unknown> }>,
      );
      const rows = await Promise.all(
        ASSISTANT_PROVIDERS.map((p) =>
          assistantReport(p.id, drawingId, async () => local, consented),
        ),
      );
      if (live) setStatuses(rows);
    })();
    return () => {
      live = false;
    };
  }, [session, drawing.id, consented, chosen, keyVersion]);

  /**
   * Ask, by TYPING — the panel is another keyboard, not another driver.
   *
   * ⚠ `askTheAssistant`, which is what a backtick line at the command line
   * calls. The question reaches the command's own `getString`, so the
   * refusals, the note and the accept prompt are the ones a typed `AI` produces.
   */
  const ask = (): void => {
    const asked = thread.draft.trim();
    if (!asked) return;
    setAskDraft(drawing, "");
    /**
     * ⛔ **This was `session.run` and then `submitText` on a `setTimeout(…, 0)`**,
     * and the timer lost the race whenever a model was up: `ASSISTANT` probes
     * the local runner over the network before it asks, so the text arrived
     * with no prompt to answer and was dropped. `askTheAssistant` gives the
     * command its question up front; see `withQuestion` there.
     *
     * ⚠ Recorded on the command line as the backtick line it is equivalent to,
     * so a question asked here and one typed there leave the same transcript.
     */
    askTheAssistant(session, asked, `${ASK_PREFIX}${asked}`, false).catch(() => {
      // ⚠ `session.run` reports its own outcome to the command line; a rejection
      // here would be a bug rather than a refusal, and swallowing it silently is
      // what the floating-promise ceiling exists to prevent.
    });
  };

  const chosenDef = providerById(chosen);
  const ready = statuses?.some((s) => s.kind === "ready" && s.provider === chosen) ?? false;

  /**
   * A bare backtick at the command line asked for the caret here.
   *
   * ⚠ Served only once the probe has answered (`statuses !== null`): before
   * that the field is disabled whatever the answer will be, and a disabled
   * field cannot take focus. `takeAskFocus` consumes the request either way —
   * see there for why a request must not outlive this render.
   */
  useEffect(() => {
    if (statuses === null) return;
    if (takeAskFocus(drawing) && ready && !isAwaitingAccept(session.pendingPrompt)) {
      inputRef.current?.focus();
    }
  });

  /**
   * ⚠⚠ **Read on every render, never captured.** `promptSeq` above is what makes
   * a render happen; holding this in state would show the drafter the previous
   * proposal's question beside the current proposal's buttons.
   */
  const pending = session.pendingPrompt;
  const awaitingAccept = isAwaitingAccept(pending);

  /**
   * ⚠⚠ **The panel holds no decision here at all** — `answerAccept` re-checks
   * the gate and submits, and it lives in `proposalSession.ts` because this
   * app's suite has no DOM: a guard inside a component could only ever be
   * asserted about by reading its source. **`awaitingAccept` above decides
   * whether to DRAW the buttons; `answerAccept` decides whether a click may do
   * anything**, and the second is the one that matters because a render and a
   * click are separated by however long the drafter takes.
   */
  const answer = (keyword: string): void => {
    answerAccept(session, keyword);
  };

  /**
   * ⚠⚠ **`palette`, `palette-row` AND `btn` ARE BORROWED FROM THE TOOL PALETTE
   * (spec.md §11.8).** They are not this panel's, and a restyle there lands here
   * with nothing to say so.
   *
   * ⛔ The four that ARE this panel's — `field`, `is-muted`, `palette-foot`,
   * `palette-list` — **matched no rule at all until 2026-09-10**, and every one
   * of those absences was visible to a drafter: a question box at the bare
   * `<input>` intrinsic width, and a ready provider drawn exactly like one Draft
   * cannot use. See the Assistant panel block in `tokens.css`.
   */
  return (
    <div className="palette" onContextMenu={menu.open}>
      <PanelMenu
        anchor={menu.anchor}
        onClose={menu.close}
        items={panelLevelItems(session, "assistant")}
      />
      <div className="palette-foot">
        <label className="palette-row">
          <span>{t("assistant.label.provider")}</span>
          <Select<ProviderId>
            value={chosen}
            ariaLabel={t("assistant.label.provider")}
            options={ASSISTANT_PROVIDERS.map((p) => ({ value: p.id, label: p.id }))}
            onChange={(next) => setChosenProvider(next)}
          />
        </label>
        {chosenDef?.leavesTheMachine && (
          <label className="palette-row" title={t("assistant.hint.cloudConsent")}>
            <input
              type="checkbox"
              checked={consented}
              onChange={(e) => drawing.setAiCloudConsent(e.target.checked)}
            />
            <span>{t("assistant.label.cloudConsent")}</span>
          </label>
        )}
      </div>
      <ul className="palette-list">
        {(statuses ?? []).map((s, i) => (
          /**
           * ⛔⛔ **MUTED MEANS "NOTHING YOU CAN DO", NOT "NOT WORKING RIGHT NOW".**
           * This read `kind === "ready"`, so every row that was not ready was
           * dimmed — and since nothing is ready on a machine with no local
           * model, **that dimmed all four rows including the instruction**, and
           * drew a distinction that did not exist while de-emphasising the only
           * line a drafter can act on. Measured 2026-09-10: the guidance
           * sentence fell from luminance 224.9 to 157.4 for no gain.
           *
           * ⚠ `no-local-runner`, `local-empty`, `needs-key` and `needs-consent`
           * are all ACTIONABLE and stay at full weight. Only `not-built` — Draft
           * cannot use that provider at all — is something the drafter can do
           * nothing about. ⚠ A `ready` row and a `needs-key` row therefore look
           * alike; that is correct. If works-now versus needs-a-step is ever
           * wanted, it is a SECOND distinction and needs a second class —
           * overloading one is how `is-muted` came to mean nothing.
           */
          <li key={i} className={s.kind === "not-built" ? "palette-row is-muted" : "palette-row"}>
            {statusMessage(s)}
          </li>
        ))}
      </ul>
      {thread.lines.length > 0 && (
        /**
         * ⚠ The conversation: what was asked about this drawing, and what could
         * not be sent. **A not-sent row is NOT muted** — muted means "nothing
         * you can do" (see the status list above), and the drafter can send it
         * as soon as the line above it says the assistant is ready.
         */
        <ul className="palette-list">
          {thread.lines.map((l, i) => (
            <li key={i} className="palette-row">
              {l.sent
                ? t("assistant.thread.asked", { question: l.question })
                : t("assistant.thread.notSent", { question: l.question })}
            </li>
          ))}
        </ul>
      )}
      {awaitingAccept && (
        /**
         * ⚠ The prompt's OWN sentence, not a second wording of it — it already
         * carries the step count, and `assistant.prompt.accept` is the string
         * the command line is showing at this moment. Two sentences for one
         * question is how a panel and a command line come to disagree about
         * what a drafter is being asked.
         */
        <div className="palette-foot">
          <div className="palette-row">{pending?.prompt}</div>
          <button className="btn btn-primary" onClick={() => answer(ACCEPT_KEYWORD)}>
            {t("assistant.button.keep")}
          </button>
          {/*
           * ⚠ Plain `btn`, NOT `btn-danger`. Discard is the SAFE half — it puts
           * the drawing back — and colouring it as destructive would tell a
           * drafter the opposite of what it does. The dangerous button here, if
           * either is, is the one that keeps an edit they have not read.
           */}
          <button className="btn" onClick={() => answer(REJECT_KEYWORD)}>
            {t("assistant.button.discard")}
          </button>
        </div>
      )}
      <div className="palette-foot">
        <input
          ref={inputRef}
          className="field"
          value={thread.draft}
          placeholder={t("assistant.prompt.question")}
          /**
           * ⚠ Also disabled while a proposal is being resolved: asking a second
           * question would run `settings.assistant` against a session that is
           * parked on the accept prompt, and `submitText` would answer THAT
           * question with the drafter's new sentence.
           */
          disabled={!ready || awaitingAccept}
          onChange={(e) => setAskDraft(drawing, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") ask();
          }}
        />
      </div>
    </div>
  );
}
