import { t, tPlural } from "../i18n/t";
import { configPaths } from "../ipc/commands";
import type { SettingsNotice } from "../state/settingsPersistence";

/**
 * **The sentence a §11.1 settings notice becomes — separated from the component
 * that shows it, so it can be tested at all.**
 *
 * ⚠ There is no React test infrastructure in this repository: no `jsdom`, no
 * testing-library, no `.test.tsx`. **Nothing can mount a component and assert a
 * line appeared.** Keeping the wording here means the part that can be wrong in
 * a way a drafter would notice — a missing key, a wrong plural, a lost path —
 * is reachable from `vitest`, and only the mounting is left to driving.
 *
 * ⚠⚠ **`configPaths()` rather than a path in the payload.** Persistence does
 * not know where the file is, and inventing `"settings.json"` would put a name
 * in a drafter's sentence that is not the name of any file on their disk.
 * `restored` is the exception and travels WITH its path, because quarantine
 * CHOOSES the name — it takes the next free one — so only persistence can say
 * where the file actually went.
 */
export interface NoticeLine {
  readonly text: string;
  readonly kind: "info" | "error";
}

export async function settingsNoticeLine(notice: SettingsNotice): Promise<NoticeLine> {
  /**
   * ⚠ Every caller must survive `configPaths()` rejecting. **Losing the path is
   * worth less than losing the sentence** — and the bare filename is at least
   * true of the file's name, if not of its location.
   */
  const paths = await configPaths().catch(() => null);

  switch (notice.kind) {
    case "restored":
      // ⚠ `info`, not `error`: nothing is wrong NOW. The sentence exists so the
      // drafter knows a file appeared in their config directory, and why.
      return { text: t("settings.echo.restored", { corrupt: notice.corrupt }), kind: "info" };

    case "notSaving":
      return {
        text: t("settings.echo.notSaving", { path: paths?.settings ?? "settings.json" }),
        kind: "error",
      };

    case "backupFailed":
      return {
        text: t("settings.echo.backupFailed", { path: paths?.backup ?? "settings.backup.json" }),
        kind: "error",
      };

    case "ignoredValues":
      // ⚠ `error`: a setting the drafter wrote down did not take effect, and
      // the file needs editing before it will.
      return {
        text: tPlural("settings.echo.ignoredValues", notice.keys.length, {
          path: paths?.settings ?? "settings.json",
          keys: notice.keys.join(", "),
        }),
        kind: "error",
      };
  }
}
