import { t } from "../i18n/t";

/**
 * ⚠⚠⚠ **THE SIDEBAR'S FIRST PLACE IS A LABEL; THE REST ARE DIRECTORY NAMES.**
 *
 * Rust's `user_places` returns `[label, path]` pairs, and the first is special:
 *
 * ```rust
 * let mut out = vec![("Home".to_string(), home.to_string_lossy().to_string())];
 * for name in ["Desktop", "Documents", "Downloads", "Pictures"] { … }
 * ```
 *
 * **`Home` is a pure LABEL — no directory of that name exists.** The other four
 * are the real BASENAMES of real folders, read off the disk. So exactly one of
 * them is translatable, and translating any of the others would put *Bureau* in
 * the sidebar while the path bar and the file list both still said `Desktop`.
 *
 * ## ⚠ Why this is host code and not part of the portable contract
 *
 * The places are DATA, delivered through `ChooserFs.userPlaces()` — which the
 * HOST supplies. They are not words `FileChooser` renders from `ChooserText`,
 * so this belongs to Draft's adapter and `ui/common` is not touched at all.
 * ⚠ The handoff costed this as *"three layers, a `.rs` change, so cargo must be
 * run"*. There is one layer, and no Rust.
 *
 * ## ⚠⚠ Why the FIRST entry rather than a match on the word "Home"
 *
 * Position is already load-bearing and `FileChooser` says so in as many words —
 * it takes `found[0]?.[1]` as the fallback start directory. Matching the string
 * `"Home"` would be a guard keyed to a NAME: it would rename a real
 * `~/Home` directory if one existed, and would stop working the day Rust's
 * label changed. **Reading the contract beats matching the output of it.**
 *
 * ⚠ `t()` is called HERE, per call, not captured when the adapter object is
 * built — `FileDialog`'s `fs` is memoised on `[]`, and a label resolved at memo
 * time would freeze in the language the dialog first opened in. That is the
 * `SETTINGS_TREE` trap, one layer down.
 */
export function namedPlaces(places: readonly (readonly [string, string])[]): [string, string][] {
  return places.map(([label, path], i) => [i === 0 ? t("chooser.home") : label, path]);
}
