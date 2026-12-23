import { useEffect, useMemo, useRef, useState } from "react";
import { ContextMenu } from "./common/ContextMenu";
import { appendLog, restoredInputs } from "../state/commandLog";
import type { CommandSession } from "../commands/session";
import { spaceCommits } from "./spaceCommits";
import { registry } from "../commands/registry";
import { canonicalAlias, shorthandAlias } from "../commands/aliases";
import { useSettingsStore } from "../state/settingsStore";
import { tokenize, TOKEN_VAR } from "./commandTokens";
import { clampLines, growsUp, shownCommandLines } from "./commandLineSize";
import { isImeComposing } from "./ime";

/**
 * The command line's own type scale (spec.md §10.5).
 *
 * ⚠ **These were CONSTANTS and are settings now**, which is what the note here
 * predicted: "§10.5 also makes font size configurable, which is not built — when
 * it is, these become the defaults it overrides and every height below follows."
 * They do. The size and the ratio are read from the store, and every height in
 * this file is derived from them, because §10.5 stores the log's height in LINES
 * and the only way to turn lines into pixels is the line height.
 *
 * The DEFAULTS live in the store beside the fields; nothing here hardcodes 12
 * any more.
 */
/** Row padding in the suggestion list, top and bottom (see its style below). */
const ROW_PAD_PX = 3;

/**
 * ⚠ **Re-exported, DECLARED in `commandLineSize.ts`.** They lived here and were
 * imported by `settings/commandLineCommands.ts`, which the registry pulls in —
 * and this file imports the registry. That cycle survived cold loads and broke
 * every HMR update with a TDZ error, silently leaving the page on a stale copy
 * of this component. The names stay importable from here for callers that
 * already expect them; the values are somewhere with no cycle to join.
 */
export {
  MIN_COMMAND_LINES,
  MAX_COMMAND_LINES,
  MIN_SUGGESTION_ROWS,
  MAX_SUGGESTION_ROWS,
  growsUp,
  clampLines,
  clampRows,
} from "./commandLineSize";

/**
 * ⚠ Re-exported rather than DECLARED here. It was declared in both this file and
 * `state/commandLog.ts` for one commit — two definitions of one shape, which is
 * the trap this session has spent its length on. The STORE owns the log, so the
 * store owns its type; this keeps the name importable from where callers already
 * expect it.
 */
export type { LogLine } from "../state/commandLog";
import type { LogLine } from "../state/commandLog";
import { commandTitle } from "../commands/commandTitle";
import { t } from "../i18n/t";

/**
 * The command line (spec.md §10) — the primary interface, not an accessory.
 *
 * Keystrokes on the canvas are routed here by App, so the user never clicks into
 * it. While a command is running its prompt is shown and alias lookup is
 * suspended; input goes to the command as a value, coordinate or keyword.
 */
const KIND_COLOR: Record<LogLine["kind"], string> = {
  prompt: "var(--text-dim)",
  input: "var(--text)",
  error: "var(--danger)",
  info: "var(--text-dim)",
};

/**
 * The transcript as SHOWN while a question is open: without the echo of that
 * question, which the live prompt line below is already asking.
 *
 * ⚠⚠ **Every prompt was on screen TWICE** (found driving ZOOM's real-time mode,
 * 2026-10-19). The session echoes a prompt into the log the moment it is ASKED
 * (`session.ts`, one `onEcho(askedLine(req), "prompt")` per request kind), and
 * this component draws the same prompt again as the live line — so the last line
 * of the transcript and the line under it said the same sentence. A keyword prompt
 * hid it a little (the live line adds `[All/Center/…]`); real-time's long
 * instruction, which has no keywords and stays up while the drafter drags, did
 * not hide it at all.
 *
 * ⚠ **Display only, and only while it is the LAST line.** The log itself keeps
 * the echo — Copy all, the saved history, a bridge's run record and a macro cut
 * from the log read it unchanged — and once the question is answered the echo
 * is no longer last, so it shows in the history as it always did. A question
 * asked again after a refusal is not hidden: the refusal sits between them.
 *
 * `asked` is null when no question is open; `live` is the line drawn below, and
 * the echo IS that line less its trailing space (`askedLine` in `session.ts`,
 * DRIVE 10-19), a point filter's prompt included.
 */
function withoutLiveEcho(
  log: readonly LogLine[],
  asked: string | null,
  live: string,
): readonly LogLine[] {
  const last = log[log.length - 1];
  if (!last || last.kind !== "prompt" || asked === null) return log;
  return last.text === live.trimEnd() ? log.slice(0, -1) : log;
}

/**
 * Put text on the clipboard, and SAY SO when that fails.
 *
 * ⚠⚠ **Not a voided promise.** `writeText` rejects on a denied permission or an
 * absent clipboard, and a swallowed rejection means the drafter clicks Copy,
 * nothing happens, and nothing explains it — which is the shape of the very
 * complaint this menu exists to answer. The failure goes into the transcript,
 * where they are already looking.
 */
function copyOut(text: string): void {
  if (!text) return;
  navigator.clipboard.writeText(text).catch(() => {
    appendLog({ kind: "error", text: t("commandLine.menu.copyFailed") });
  });
}

export function CommandLine({
  session,
  log,
  prompt,
  busy,
  onSubmit,
  onCancel,
  inputRef,
}: {
  session: CommandSession;
  log: readonly LogLine[];
  prompt: string;
  busy: boolean;
  onSubmit: (text: string) => void;
  onCancel: () => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
}) {
  const [text, setText] = useState("");
  const [historyIdx, setHistoryIdx] = useState<number | null>(null);
  /** Preserved while arrowing through history (spec.md §10.4). */
  const draftRef = useRef("");
  /**
   * The row the drafter has ARROWED to, and the text it was chosen against.
   * Null, or chosen against other text, means the first row (see `suggestions`).
   */
  const [arrowed, setArrowed] = useState<{ query: string; index: number } | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);
  /** Where the transcript's right-click menu is open, in client pixels. */
  const [logMenu, setLogMenu] = useState<{ x: number; y: number } | null>(null);
  const commandLines = useSettingsStore((st) => st.drafting.commandLines);
  const suggestionRows = useSettingsStore((st) => st.drafting.suggestionRows);
  const dock = useSettingsStore((st) => st.drafting.commandLineDock);
  const fadeTo = useSettingsStore((st) => st.drafting.commandLineOpacity);
  const fontFamily = useSettingsStore((st) => st.drafting.commandLineFont);
  const fontPx = useSettingsStore((st) => st.drafting.commandLineFontSize);
  const lineRatio = useSettingsStore((st) => st.drafting.commandLineLineHeight);
  const logLinePx = fontPx * lineRatio;
  const suggestionRowPx = logLinePx + ROW_PAD_PX * 2;
  const floating = dock === "floating";
  /**
   * Which way the command line grows, and therefore which edge the resize strip
   * belongs on. Docked at the top it hangs DOWN from a fixed top edge; anywhere
   * else it grows UP from a fixed bottom edge.
   */
  const growUp = growsUp(dock);

  /**
   * §10.5's "state-driven opacity — high while focused, low while the user is
   * drafting on the canvas, restored on hover".
   *
   * Three states and two pieces of local state, because "high while focused" and
   * "restored on hover" are the same answer reached two ways. FOCUS is tracked
   * on the input rather than read from `document.activeElement`, so it re-renders
   * when it changes; hover is the wrapper's, so the whole thing lights up rather
   * than only the row the cursor is over.
   *
   * DOCKED, none of it applies — §10.5 puts opacity under Floating, and a docked
   * command line sits on the panel background with nothing behind it to see.
   */
  const [focused, setFocused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const composingRef = useRef(false);
  const opacity = !floating || focused || hovered ? 1 : fadeTo;

  /**
   * A line, coloured by token class (§10.5). One call per line rather than one
   * per render of the whole log: the tokenizer is pure, so this is cheap, and
   * the alternative — caching by text — would go stale on an alias override.
   */
  const paint = (l: { text: string; kind: LogLine["kind"] }) =>
    tokenize(l, (w) => registry.resolve(w) !== undefined).map((tok, i) => (
      <span key={i} style={{ color: TOKEN_VAR[tok.cls] }}>
        {tok.text}
      </span>
    ));
  /**
   * The height being dragged, in lines — null when no drag is in progress.
   *
   * Local rather than written straight to settings on every pointer move: the
   * store persists, and a drag would otherwise write a hundred times on the way
   * to one answer. It commits on release.
   */
  const [dragLines, setDragLines] = useState<number | null>(null);
  const dragFrom = useRef<{ y: number; lines: number } | null>(null);
  /**
   * The window's height, which caps how much of it the log may take
   * (`shownCommandLines`, fix/066-small-five): sixteen stored lines left the
   * Properties stack ~90 px of content on a 771 px window.
   */
  const [windowPx, setWindowPx] = useState(() => window.innerHeight);
  useEffect(() => {
    const onResize = () => setWindowPx(window.innerHeight);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const lines = shownCommandLines(dragLines ?? commandLines, windowPx, logLinePx);

  const inputHistory = useMemo(() => {
    const raw = [...restoredInputs(), ...log.filter((l) => l.kind === "input").map((l) => l.text)];
    const out: string[] = [];
    for (const entry of raw) {
      if (!entry.trim()) continue;
      if (out[out.length - 1] === entry) continue;
      out.push(entry);
    }
    return out;
  }, [log]);

  /**
   * The transcript as drawn. ⛔ The scroll below follows THIS, not `log` (DRIVE
   * 10-19): Escape at LINE's fourth question echoes nothing, so `log` did not
   * change, while the question it answered stopped being hidden — one line more,
   * drawn below the fold, and the history read as if it was never asked.
   */
  const shown = withoutLiveEcho(log, session.pendingPrompt?.prompt ?? null, prompt);
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [log, shown.length]);

  /**
   * Autocomplete only makes sense when idle — mid-command, text is a value or
   * keyword for the running command, not a new command (spec.md §10.1).
   *
   * ⛔⛔ **DERIVED from `text` in the render, and it was STATE written by an
   * effect** (DRIVE nd1: typing `UNDO` and pressing Return ran UNDERLAY, two
   * tries in ten). A state update made inside a passive effect is not a discrete
   * update; it rendered on a later scheduler task, so a Return that arrived
   * between the last letter and that render read the list computed for `UND`,
   * where UNDERLAY ranks first. Derived, the list on screen can never belong to
   * other text than the input's — and Enter does not read it anyway: see
   * `enterChoice`, which works from the text being submitted.
   */
  const suggestions = useMemo(
    () => (busy || historyIdx !== null || !text.trim() ? [] : registry.search(text)),
    [text, busy, historyIdx],
  );
  const highlight = arrowed && arrowed.query === text ? arrowed.index : 0;

  const submit = (value: string) => {
    onSubmit(value);
    setText("");
    setHistoryIdx(null);
    setArrowed(null);
  };

  /**
   * What Enter submits for `typed`, the input's LIVE value.
   *
   * ⛔ **Never a list computed for other text.** `typed` is read from the input
   * element at the keystroke, not from state, so a Return that beats a render
   * still answers for every letter that was typed; the suggestions are searched
   * here for that same text.
   *
   * ⚠⚠ **Text that exactly names a command or alias runs THAT** — through
   * `registry.resolve`, the same lookup `submitLine` makes, so the line runs
   * what the drafter typed even if the ranking ever stopped putting it first.
   * The one exception is a row the drafter ARROWED to for this exact text: that
   * is a choice, and a list whose arrow keys could not choose would be a list
   * for show.
   */
  const enterChoice = (typed: string): string => {
    if (busy || historyIdx !== null || !typed.trim()) return typed;
    const found = registry.search(typed);
    const overrides = registry.aliasOverrides();
    if (arrowed && arrowed.query === typed && arrowed.index > 0 && arrowed.index < found.length) {
      return canonicalAlias(found[arrowed.index], overrides);
    }
    if (registry.resolve(typed)) return typed;
    // The EFFECTIVE canonical name, not the built-in one: a drafter who has
    // given `circle` away would otherwise have Enter submit a word that now
    // resolves to somebody else's command.
    return found.length ? canonicalAlias(found[0], overrides) : typed;
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (isImeComposing(e, composingRef.current)) return;
    // Space commits like Enter, except while a command is asking for free text.
    // ⚠ The rule is in `spaceCommits` and reads the PROMPT'S KIND — the old one
    // guessed from the text and could never fire; see that file for what it cost.
    const commitOnSpace =
      e.key === " " && spaceCommits(session.pendingPrompt?.kind ?? null, text);

    if (e.key === "Enter" || commitOnSpace) {
      e.preventDefault();
      submit(enterChoice(e.currentTarget.value));
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      if (text) {
        setText("");
        setHistoryIdx(null);
        setArrowed(null);
      } else {
        onCancel();
      }
      return;
    }
    if (e.key === "ArrowDown" && suggestions.length) {
      e.preventDefault();
      setArrowed({ query: text, index: Math.min(highlight + 1, suggestions.length - 1) });
      return;
    }
    if (e.key === "ArrowUp" && suggestions.length) {
      e.preventDefault();
      setArrowed({ query: text, index: Math.max(highlight - 1, 0) });
      return;
    }
    // History traversal, preserving the partially-typed line.
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!inputHistory.length) return;
      const next = historyIdx === null ? inputHistory.length - 1 : Math.max(0, historyIdx - 1);
      if (historyIdx === null) draftRef.current = text;
      setHistoryIdx(next);
      setText(inputHistory[next]);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (historyIdx === null) return;
      const next = historyIdx + 1;
      if (next >= inputHistory.length) {
        setHistoryIdx(null);
        setText(draftRef.current);
      } else {
        setHistoryIdx(next);
        setText(inputHistory[next]);
      }
    }
  };

  return (
    <div
      style={{
        ...(dock === "top" ? { borderBottom: "1px solid var(--border)" } : { borderTop: "1px solid var(--border)" }),
        background: "var(--bg-panel)",
        // ⚠ `monospace` is APPENDED rather than the family being validated.
        // A browser cannot be asked whether a family exists before the page uses
        // it, so the worst case has to be the default monospace face rather than
        // a proportional one — which is exactly what §10.5's parenthesis
        // ("monospace enforced for coordinate alignment") is protecting.
        font: `${fontPx}px/${lineRatio} ${fontFamily}, monospace`,
        position: floating ? "absolute" : "relative",
        opacity,
        // Only the FADE transitions. Sliding the position or the height would
        // make a resize drag lag the pointer, which reads as a dropped frame.
        transition: "opacity 120ms ease",
        ...(floating
          ? {
              // §10.5: "overlays the canvas". Inset from the bottom-left of the
              // pane rather than filling the width, because a floating window
              // that spans the screen is a docked one that has stopped pushing
              // the canvas — which is the arrangement it exists to be an
              // alternative to.
              left: 12,
              bottom: 12,
              width: "min(720px, calc(100% - 24px))",
              border: "1px solid var(--border)",
              borderRadius: 4,
              boxShadow: "0 6px 20px rgba(0, 0, 0, 0.5)",
              // Above the canvas stack (1–3) and below a context menu (320),
              // which is the band the suggestion list already occupies.
              zIndex: 100,
            }
          : {}),
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/*
        §10.5's "resizable", as a grab strip on the edge the command line GROWS
        ACROSS — which is the top edge when it is docked at the bottom or
        floating, and the BOTTOM edge when it is docked at the top.

        ⚠ **It was always the top edge, and driving a top dock is what showed
        it.** A top-docked panel's fixed edge is the top, against the properties
        bar: a strip there is a handle on the one edge that cannot move, and
        dragging it up SHRANK the log while the pointer went the other way. The
        sign flips with the edge for the same reason — `growUp` is the whole of
        the difference.

        5px tall: a 1px border is not a target anyone can hit, and anything
        thicker starts swallowing clicks meant for the drawing.

        Pointer CAPTURE rather than window listeners, so a fast drag that leaves
        the strip keeps resizing and releasing outside the window still ends it.
      */}
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label={t("commandLine.aria.resize")}
        title={t("commandLine.tip.resize")}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          // From what is SHOWN, so a drag on a capped log moves at once rather
          // than first working through lines nobody can see.
          dragFrom.current = { y: e.clientY, lines };
          setDragLines(lines);
        }}
        onPointerMove={(e) => {
          const from = dragFrom.current;
          if (!from) return;
          // UP is bigger: the strip is the top edge, so dragging it up grows the
          // log downward-anchored, which is what every resizable bottom panel does.
          // UP is bigger when the panel grows upward; DOWN is bigger when it
          // hangs from the top. Either way the edge follows the pointer.
          const travelled = growUp ? from.y - e.clientY : e.clientY - from.y;
          // Capped as the log is, so the release stores what the drafter saw.
          setDragLines(shownCommandLines(clampLines(from.lines + travelled / logLinePx), windowPx, logLinePx));
        }}
        onPointerUp={() => {
          if (dragFrom.current && dragLines !== null) {
            useSettingsStore.getState().setDrafting({ commandLines: dragLines });
          }
          dragFrom.current = null;
          setDragLines(null);
        }}
        style={{
          position: "absolute",
          ...(growUp ? { top: -3 } : { bottom: -3 }),
          left: 0,
          right: 0,
          height: 5,
          cursor: "ns-resize",
          // Above the canvas stack for the same reason the suggestions are.
          zIndex: 100,
        }}
      />

      <div
        ref={logRef}
        /*
         * ⚠⚠ **`userSelect: "text"` is EXPLICIT, not inherited.** Reported from
         * the app: the transcript above the prompt could not be copied. Draft sets
         * `user-select: none` on eight chrome surfaces — a drafting application
         * should not select its own toolbars when you drag across them — and a
         * READ-OUT transcript is the one piece of chrome whose whole value is that
         * the text can be taken out of it. Saying so here means the log does not
         * depend on which ancestor is asked.
         */
        style={{
          height: lines * logLinePx,
          overflowY: "auto",
          overflowX: "hidden",
          padding: "4px 10px 0",
          userSelect: "text",
          cursor: "text",
        }}
        /*
         * ⛔ Draft's OWN menu, because the webview's is not offered here.
         * `nativeContextMenu.ts` exempts EDITABLE fields so their Cut/Copy/Paste
         * survives — the log is not editable, so it was suppressed along with the
         * rest of the chrome and nothing replaced it. An exemption written for
         * `<input>` does not reach a transcript.
         */
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setLogMenu({ x: e.clientX, y: e.clientY });
        }}
      >
        {shown.slice(-200).map((l, i) => (
          <div key={i} style={{ color: KIND_COLOR[l.kind], whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            {l.kind === "input" ? "> " : ""}
            {paint(l)}
          </div>
        ))}
      </div>

      {logMenu && (
        <ContextMenu
          x={logMenu.x}
          y={logMenu.y}
          onClose={() => setLogMenu(null)}
          items={[
            {
              label: t("commandLine.menu.copy"),
              /*
               * ⚠ Disabled rather than hidden when nothing is selected: a menu
               * whose items move depending on state is one a drafter has to read
               * every time. `toString()` on the live selection, so this reflects
               * what is selected at the moment of the click.
               */
              disabled: !String(window.getSelection() ?? "").length,
              onClick: () => copyOut(String(window.getSelection() ?? "")),
            },
            {
              label: t("commandLine.menu.copyAll"),
              /*
               * ⚠⚠ The TRANSCRIPT, not the DOM text: `log` is the same array the
               * lines are rendered from, so this copies what was read out rather
               * than whatever the renderer happened to lay out — and it is not
               * limited to the 200 lines on screen being visible.
               */
              onClick: () =>
                copyOut(log.map((l) => (l.kind === "input" ? "> " : "") + l.text).join("\n")),
            },
          ]}
        />
      )}

      <div
        data-cmd-prompt-row
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 6,
          rowGap: 2,
          padding: "4px 10px 6px",
          minWidth: 0,
        }}
      >
        {/* The live prompt is highlighted by the same rule as the log, or the
            keyword list a drafter is reading right now would be the one place
            §10.5's colours do not reach. */}
        <span style={{ color: "var(--text-dim)", whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxWidth: "100%" }}>
          {paint({ text: prompt || t("shell.commandPrompt"), kind: "prompt" })}
        </span>
        {/*
          The suggestion list hangs off the INPUT, not off the whole bar.
          Two things were wrong with the full-width version and this fixes both:

          ⚠ **The CANVAS painted over it.** The list had no `z-index` and
          `CanvasStack`'s layers sit at 1–3, so the drawing was composited ON TOP
          of the suggestions — the grid drew straight across them, which reads as
          a translucent popup and is not one: every colour in it is opaque, and
          `elementFromPoint` over the highlighted row returned the canvas. It
          needs to be above the drawing and below a context menu (320), which is
          what `.colorfield-pop` already uses for the same kind of thing.

          **And it spanned the whole window** for a list of six short rows,
          because `left: 0; right: 0` on the bar is the bar's width. Anchoring to
          the input instead puts it where the text is being completed — which is
          what a completion popup is — and `max-content` lets it be as small as
          its contents. The wrapper carries the `flex: 1` the input used to.
        */}
        <div style={{ position: "relative", flex: "1 1 140px", minWidth: 140 }}>
          {suggestions.length > 0 && (
            <div
              style={{
                position: "absolute",
                bottom: "calc(100% + 6px)",
                left: 0,
                width: "max-content",
                minWidth: 220,
                maxWidth: "min(460px, 80vw)",
                maxHeight: suggestionRows * suggestionRowPx,
                overflowY: "auto",
                background: "var(--bg-elev)",
                border: "1px solid var(--border)",
                boxShadow: "0 4px 14px rgba(0, 0, 0, 0.45)",
                zIndex: 100,
              }}
            >
              {suggestions.map((s, i) => (
                <div
                  key={s.id}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    // ⚠ The EFFECTIVE name, as Enter submits: the built-in
                    // `aliases[0]` may have been given to another command.
                    submit(canonicalAlias(s, registry.aliasOverrides()));
                  }}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    // A real gap rather than only `space-between`: at
                    // `max-content` the widest row sets the width, so without
                    // one the title and the alias of that row would touch.
                    gap: 24,
                    padding: "3px 10px",
                    cursor: "pointer",
                    background: i === highlight ? "var(--accent)" : "transparent",
                    color: i === highlight ? "var(--accent-fg)" : "var(--text)",
                  }}
                >
                  <span style={{ whiteSpace: "nowrap" }}>{commandTitle(s)}</span>
                  <span style={{ opacity: 0.7, whiteSpace: "nowrap" }}>
                    {/* The shorthand a drafter would actually type, through
                        §11.1's overrides — showing a built-in alias the command
                        no longer answers to is worse than showing none. */}
                    {shorthandAlias(s, registry.aliasOverrides()) ||
                      canonicalAlias(s, registry.aliasOverrides())}
                  </span>
                </div>
              ))}
            </div>
          )}
          <input
            ref={inputRef}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (historyIdx !== null) setHistoryIdx(null);
            }}
            onKeyDown={onKeyDown}
            onCompositionStart={() => {
              composingRef.current = true;
            }}
            onCompositionEnd={() => {
              composingRef.current = false;
            }}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            spellCheck={false}
            autoComplete="off"
            aria-label={t(session.isBusy ? "commandLine.aria.inputBusy" : "commandLine.aria.input")}
            style={{
              width: "100%",
              background: "transparent",
              border: "none",
              outline: "none",
              color: "var(--text)",
              font: "inherit",
              padding: 0,
            }}
          />
        </div>
      </div>
    </div>
  );
}
