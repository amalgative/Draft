import { useEffect, useRef, useState } from "react";
import { t } from "../i18n/t";
import { useLanguage } from "../i18n/useLanguage";
import { dismissWebUpdate, startWebUpdateWatch } from "../ipc/webUpdate";

/**
 * **A newer web version is on the server — offer the drafter a reload.**
 *
 * ⛔⛔ **It never reloads by itself, and that is not caution for its own sake.** A
 * reload mid-gesture discards an unsaved drawing, and the drafter is the only one
 * who knows whether their work is saved. The mechanism can tell that a deploy
 * happened; it cannot tell whether this is a safe moment.
 *
 * ⚠ FLOATING, not a bar in the layout. A notice that reflows the window moves the
 * canvas under a drafter who may be mid-gesture — the cure would be its own small
 * version of the disease. It costs nothing when there is nothing to say, because
 * it renders `null`.
 *
 * ⚠ Does nothing on the desktop app (`startWebUpdateWatch` refuses under Tauri)
 * or on the dev server, whose entry is not a hashed `/assets/` file.
 */
export function WebUpdateNotice() {
  useLanguage();
  const [showing, setShowing] = useState(false);
  // ⚠ A REF, not the state value: `startWebUpdateWatch` runs once and a callback
  // closing over `showing` would capture `false` from the first render forever.
  // ⛔ HONESTLY: with today's `announce` that defect is NOT observable — it is
  // `setShowing(true)`, React bails out on an unchanged value, and no test here
  // can tell the two apart. Mutating the ref back to the value on 2026-09-14 left
  // all five tests passing. The ref stays because `announce` is supplied by the
  // caller and its idempotence is this component's assumption rather than the
  // mechanism's guarantee — but it is defence, not a bug that was caught.
  const showingRef = useRef(false);
  showingRef.current = showing;

  useEffect(
    () =>
      startWebUpdateWatch(
        () => showingRef.current,
        () => setShowing(true),
      ),
    [],
  );

  if (!showing) return null;

  return (
    <div className="webupdate" role="status">
      <span className="webupdate-text">{t("webUpdate.available")}</span>
      <button type="button" className="btn webupdate-reload" onClick={() => window.location.reload()}>
        {t("webUpdate.reload")}
      </button>
      <button
        type="button"
        className="btn webupdate-dismiss"
        // ⚠ Tells the mechanism too, not just this component: a version the
        // drafter has dismissed must not be offered again, while a LATER deploy
        // still is.
        onClick={() => {
          dismissWebUpdate();
          setShowing(false);
        }}
      >
        {t("webUpdate.dismiss")}
      </button>
    </div>
  );
}
