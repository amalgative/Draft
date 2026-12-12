import { t } from "../i18n/t";
import { useEffect, useRef, useState } from "react";
import type { CameraState } from "../engine/viewport/camera";
import type { TextEntity } from "../engine/scene/entity";
import { editorPlacement } from "../engine/scene/textEdit";
import type { TextStyle } from "../engine/scene/textStyle";

/**
 * The in-place text editor (spec.md §8.2, §14 gap 11).
 *
 * **A real `<textarea>`, not a canvas-drawn caret.** Selection, the caret,
 * double-click-to-select-a-word, IME composition for non-Latin input, the system
 * spell-checker and every accessibility affordance come free and would each be a
 * project to reimplement. The cost is that the glyphs are laid out by the browser
 * rather than by `drawText`, so a wrapped line may break one word differently
 * from the committed result — a difference that lasts until the drafter clicks
 * away, and is a far smaller price than a hand-rolled caret.
 *
 * Where it goes is `textEdit.ts`'s answer, which is tested; this component's job
 * is to mount it, focus it, and decide what commits.
 *
 * **Commit is Escape-or-anything-else**, deliberately inverted from a dialog:
 * - Enter inserts a LINE BREAK. That is the entire point of the feature — §8.2's
 *   note that a hard break has to be typed as `\P` at the command line is the
 *   gap this closes, so Enter cannot mean "done".
 * - Escape CANCELS, leaving the text as it was.
 * - Blur commits — clicking anywhere else in the drawing is how a drafter
 *   finishes typing, and the alternative (a modal that must be dismissed) is the
 *   thing in-place editing exists to avoid.
 * - Ctrl/Cmd+Enter commits too, for a keyboard-only finish.
 */
export function InPlaceTextEditor({
  entity,
  style,
  camera,
  onCommit,
  onCancel,
}: {
  entity: TextEntity;
  style: TextStyle;
  camera: CameraState;
  onCommit: (value: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(entity.content);
  const ref = useRef<HTMLTextAreaElement>(null);
  // Escape resolves the request as cancelled; without this the blur that
  // FOLLOWS the unmount would commit the abandoned text a moment later.
  const cancelled = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    // Existing text opens SELECTED, new text opens with an empty caret. That is
    // what makes retyping a label one gesture — the commonest edit by far — while
    // still letting a drafter click into it to change one word.
    el.setSelectionRange(0, el.value.length);
  }, []);

  const place = editorPlacement({ ...entity, content: value }, style, camera);

  return (
    <textarea
      ref={ref}
      aria-label={t("textEditor.aria.edit")}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        // Stopped at this element rather than let through: the drawing view
        // binds Escape, function keys and single-letter shortcuts on `window`
        // with capture, and every one of them would fire on a keystroke meant
        // for the text.
        e.stopPropagation();
        if (e.key === "Escape") {
          e.preventDefault();
          cancelled.current = true;
          onCancel();
        } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          onCommit(value);
        }
      }}
      onBlur={() => {
        if (!cancelled.current) onCommit(value);
      }}
      /**
       * ⚠⚠ **THE ONE PLACE THIS ATTRIBUTE WAS WRONG, and it is now `spellCheck`
       * unset so the webview checks.** The request was *misspelled words underlined
       * automatically, and a right-click on one offering a list of correct
       * spellings* — **that is what a `<textarea>` does natively**, and Draft was
       * switching it off in the only field where a drafter types drawing text.
       *
       * ⚠ `spellCheck={false}` remains on the other ELEVEN inputs and they are all
       * correct: a file name, a layer name, a numeric box, a search field, the
       * command line. **Squiggling a layer called `A-WALL-FULL` helps nobody**, and
       * removing it everywhere would be the same paste error with the opposite sign.
       *
       * ⚠⚠ **It arrived as a paste, not a decision.** Twelve identical attributes
       * landed across every input in the app; nobody weighed native spell checking
       * and declined it. *A repeated attribute applied uniformly looks like a policy
       * and is unfalsifiable from the inside* — every site agrees with every other
       * site, so there is nothing for a reader to notice.
       *
       * ⚠ The right-click half needs nothing: `nativeContextMenu.ts` already exempts
       * `input, textarea, [contenteditable]` from its suppressor, deliberately, so
       * the webview's own menu — suggestions, Ignore Spelling, Learn Spelling — is
       * already reachable here.
       */
      style={{
        position: "absolute",
        /**
         * ⛔⛔ **ABOVE THE CANVASES, and without this the editor is UNCLICKABLE.**
         *
         * `CanvasStack` gives its three layers `zIndex: 1, 2, 3`. This textarea is
         * `position: absolute` with no z-index, so it stacked BENEATH all of them —
         * **it received keystrokes only because `focus()` is called on it in code,
         * and every pointer event went to the interaction canvas instead.**
         *
         * ⚠⚠ Two consequences, and the second is the one that hid the first:
         * **a drafter could not click to move the caret inside their own text**, and
         * a RIGHT-click never reached the textarea — so WebKit's spelling menu could
         * not appear and the pane's own handler ended the command instead, committing
         * the edit. *A list of corrections on right-click was requested; it was
         * unreachable by construction.*
         *
         * ⚠ Found by driving the real build, then by measuring: the LEFT-click
         * control at the same pixel did not move the caret either, which is what
         * said the target was never the textarea rather than that focus was being
         * stolen.
         */
        zIndex: 10,
        left: place.left,
        top: place.top,
        width: place.width,
        height: place.height,
        transform: `rotate(${place.rotation}deg)`,
        transformOrigin: `${place.originX}px ${place.originY}px`,
        font: place.font,
        lineHeight: `${place.lineHeightPx}px`,
        textAlign: place.textAlign,
        padding: place.fontPx * 0.25,
        margin: 0,
        border: "1px solid var(--accent)",
        // Opaque, not transparent-over-the-glyphs. Two copies of the same text a
        // pixel apart is unreadable, and the entity underneath is still drawn —
        // hiding it would make the box blink at the moment it opens.
        // ⛔ fix/119: the CANVAS's tokens — this box sits on the drawing, which is
        //   dark in every theme. `--panel-bg` was defined nowhere (its fallback is
        //   the canvas colour, so nothing moves), and `--text` is the THEME's,
        //   dark in Light: dark text on this dark box.
        background: "var(--canvas-bg)",
        color: "var(--canvas-text)",
        caretColor: "var(--accent)",
        outline: "none",
        resize: "none",
        overflow: "hidden",
        // Wrap exactly where the entity does: on words, honouring the same
        // explicit breaks. `pre-wrap` keeps trailing spaces, which matter to
        // someone typing a label with deliberate padding.
        whiteSpace: "pre-wrap",
        boxSizing: "border-box",
      }}
    />
  );
}
