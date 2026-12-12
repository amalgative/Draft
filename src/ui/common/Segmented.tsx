import type { ReactNode } from "react";

/**
 * A segmented choice: a short set of mutually exclusive values shown side by
 * side, one of them lit.
 *
 * The counterpart of `Toggle` for a setting that picks ONE OF A FEW rather than
 * turning a mode on — the ribbon's icon size and its dock are the first two. A
 * dropdown hides the other values behind a click, which is the wrong trade when
 * there are three or four of them and the point of the control is to show a
 * drafter what the choices ARE (2026-10-07: the ribbon's sizes and docks had
 * shipped, and a daily user of the app did not know they existed).
 *
 * `role="radiogroup"` and `role="radio"`, so a screen reader announces "3 of 4,
 * checked" rather than a row of unrelated buttons. ⚠ Every segment carries its
 * value's NAME as its text, so the group needs only `ariaLabel` for the
 * question; the answers name themselves.
 *
 * ⚠ **Portable**: this folder imports nothing outside itself, so labels arrive
 * finished — the host translates, this lays out.
 *
 * ⚠⚠ **Never inside a `<label>`.** A click on a label's TEXT is re-dispatched to
 * its first labelable descendant, which here is the first segment — so a row
 * built as `<label>` would set the first value whenever the drafter clicked its
 * caption. `SettingsPanel` renders a segmented row as a `<div>` for that reason.
 */
export interface SegmentedOption {
  readonly value: string;
  readonly label: ReactNode;
  readonly title?: string;
}

export function Segmented({
  value,
  options,
  onChange,
  ariaLabel,
  compact,
}: {
  value: string;
  options: readonly SegmentedOption[];
  onChange: (next: string) => void;
  /** The question the group answers, for a screen reader. */
  ariaLabel?: string;
  /** Tighter padding, for a context menu row. */
  compact?: boolean;
}) {
  return (
    <span
      role="radiogroup"
      aria-label={ariaLabel}
      className={"seg" + (compact ? " seg-compact" : "")}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            className={"seg-btn" + (on ? " on" : "")}
            title={o.title}
            onClick={() => {
              if (!on) onChange(o.value);
            }}
          >
            {o.label}
          </button>
        );
      })}
    </span>
  );
}
