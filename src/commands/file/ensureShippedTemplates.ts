import { t, tPlural } from "../../i18n/t";
import {
  amdrRead,
  amdrWrite,
  configPaths,
  ensureDefaultTemplatesDir,
  makeDir,
  pathExists,
  readTextFile,
  writeTextFile,
} from "../../ipc/commands";
import { canonicalDocumentHash, deserialize, serialize, amdrJson } from "../../io/amdr";
import { useSettingsStore } from "../../state/settingsStore";
import {
  SHIPPED_TEMPLATES,
  buildShippedTemplate,
  templateFileName,
  type ShippedTemplate,
} from "./shippedTemplates";

/**
 * Putting the shipped templates where a drafter can use them (`spec.md` §13).
 *
 * ⚠⚠ **DECIDED 2026-08-11: they are refreshed when the app version
 * changes, and that OVERWRITES a shipped template somebody had edited.** It was
 * asked, and chosen over leaving them read-only in the bundle. So the
 * destruction is bounded and stated rather than hidden: only files whose name
 * matches a shipped template are touched, a drafter who renamed their edited
 * copy keeps it forever, and the run that overwrites says so on the command
 * line instead of doing it quietly.
 *
 * ⚠ **The stamp is the APP VERSION, not a hash of the content.** A hash would
 * overwrite an edit the moment anything about a template changed mid-version,
 * which is the same destruction with no warning attached to it — "on update" is
 * a thing a drafter can predict.
 */

/** What the last write recorded, beside the templates it wrote. */
export const STAMP_FILE = "shipped.json";

export interface ShippedStamp {
  /** The app version that wrote this set. */
  readonly version: string;
  /** The names written, so a template dropped from the set is not orphaned silently. */
  readonly names: readonly string[];
  /**
   * ⛔ **The canonical hash of each template AS THIS APP WROTE IT**, so a later
   * run can tell a file it wrote from one a drafter has edited. Absent in a
   * stamp written before 2026-09-10; `LEGACY_HASHES` covers that set.
   */
  readonly hashes?: Readonly<Record<string, string>>;
}

/**
 * ⛔⛔ **THE 0.5.0 TEMPLATES, HASHED FROM THE ARTEFACTS THEMSELVES.**
 *
 * A stamp written before this mechanism existed records no hashes, so there is
 * nothing to tell an untouched file from an edited one — and the four templates
 * a drafter has are exactly the ones that need it, because the version stamp
 * can never trigger a refresh within 0.5.0.
 *
 * ⚠⚠ **These are hashes of the SHIPPED FILES, not of a reconstruction.** They
 * were taken on 2026-09-10 from the set written 2026-08-19 12:56 by a 0.5.0
 * build, read as `amdr_read` returns a document and normalised through
 * `deserialize` → `serialize`. **A rebuild from the source of that day would
 * have been a model of those files; these are the files.**
 *
 * ⚠ The set was proved unedited before being trusted: with the known source
 * changes undone, all four matched today's output exactly — and *all four
 * differed in the same ways*, which is a format change rather than four
 * independent edits.
 *
 * ⚠⚠ **NO TEST PROVES THESE MATCH THE SHIPPED FILES, and none can** — those
 * files are on a drafter's machine, not in this repository. `shippedTemplates.test.ts`
 * pins them against literals so they cannot be edited silently, and that is a
 * different claim. **The claim that they are the 2026-08-19 artefacts rests on
 * the measurement described above.** ⛔ The first version of that test fed these
 * constants in as the files it was matching and compared them with themselves; a
 * deliberately corrupted value passed all 36 cases.
 *
 * ⛔ **Every error here fails SAFE.** A wrong constant matches nothing, nothing
 * refreshes, and a drafter keeps what they have. The dangerous direction — a
 * constant that wrongly matches an EDITED file and overwrites it — cannot be
 * produced by a mistake in these values, because a mistake makes them match
 * less, never more.
 */
export const LEGACY_HASHES: Readonly<Record<string, string>> = {
  "Architectural (imperial).amdt": "3f1ddc1ffc494c4d",
  "Architectural (metric).amdt": "3f51a1ebfe14d6ad",
  "Engineering (imperial).amdt": "4820d21b5391ce1e",
  "Engineering (metric).amdt": "7cf7fce0537a8754",
};

/**
 * What a run should write, given what is already there.
 *
 * ⚠⚠ **PURE, and the only place the rule lives.** The IO below does what this
 * says and decides nothing, so the rule can be tested without a filesystem and
 * a test cannot pass by agreeing with a second copy of it. Every branch here is
 * a sentence a drafter would recognise:
 *
 * ⛔⛔ **THE VERSION NO LONGER DECIDES — CONTENT DOES, and that is the fix.**
 *
 * The old rule refreshed when the app version differed from the stamp. It could
 * not: `tauri.conf.json` says `0.5.0` and so does the stamp, while
 * `package.json` says `0.5.0-beta.1`, **so no beta bump could ever trigger a
 * refresh.** Measured 2026-09-10: a drafter's Engineering templates still named
 * their centreline layer `CENTRE` twenty days after `f007c68a` renamed it, and
 * would have kept it through the whole release.
 *
 * ⚠ **The reason for the version rule stands and is what this preserves**: a
 * template a drafter has EDITED must never be overwritten. The version was a
 * proxy for that and a poor one. A hash answers it directly.
 *
 * - **Missing** — write it. A template deleted by accident comes back.
 * - **Present, and already what this build would write** — do nothing. Rewriting
 *   only resets its timestamp and makes every launch look like it changed something.
 * - **Present, and its hash is one THIS APP WROTE** — stamped or `LEGACY_HASHES`.
 *   Ours, untouched, and stale: refresh it, and report it as replaced.
 * - **Present, and its hash is unknown** — a drafter edited it, or it is theirs.
 *   ⛔ **Left alone.** This is the branch the whole mechanism exists to protect,
 *   and it is also where every failure lands: an unreadable file, a hash that
 *   could not be taken, a legacy constant that is wrong. **Every error keeps
 *   what the drafter has.**
 */
export function templatesToWrite(
  current: string,
  stamp: ShippedStamp | null,
  present: readonly string[],
  /** Canonical hash of each template found on disk, by file name. */
  found: ReadonlyMap<string, string> = new Map(),
  /** Canonical hash of what this build WOULD write, by file name. */
  would: ReadonlyMap<string, string> = new Map(),
): { write: ShippedTemplate[]; replacing: string[]; kept: string[] } {
  const here = new Set(present);
  const known = (name: string, hash: string): boolean =>
    hash === stamp?.hashes?.[name] || hash === LEGACY_HASHES[name];

  const write: ShippedTemplate[] = [];
  const replacing: string[] = [];
  const kept: string[] = [];
  for (const tpl of SHIPPED_TEMPLATES) {
    const name = templateFileName(tpl);
    if (!here.has(name)) {
      write.push(tpl);
      continue;
    }
    const mine = found.get(name);
    const fresh = would.get(name);
    // ⚠ No hash for it — an unreadable file, or a run with hashing unavailable.
    // Treated as EDITED, which leaves it alone. The old rule wrote over it.
    if (mine === undefined) {
      kept.push(name);
      continue;
    }
    // Already says what this build would write. Rewriting it would only reset
    // its timestamp and make every launch look like it changed something.
    if (fresh !== undefined && mine === fresh) continue;
    if (known(name, mine)) {
      write.push(tpl);
      replacing.push(name);
    } else {
      kept.push(name);
    }
  }
  // ⚠ `current` is no longer what decides. It stays for the stamp it writes and
  // because a version in the file is how anyone reads the history of this
  // folder; see the block above `ensureShippedTemplates`.
  void current;
  return { write, replacing, kept };
}

/**
 * Where templates live.
 *
 * ⚠⚠ **ONE answer, read by everything.** The drafter's setting wins; empty
 * means the folder beside `settings.json`, which only the host knows. The
 * pickers, the shipped-set writer and `TEMPLATEFOLDER` all call this — a picker
 * that opened somewhere the writer had not written to would be a folder with no
 * templates in it and no way to tell why.
 *
 * @returns null when there is no filesystem at all (the browser preview).
 */
export async function resolveTemplatesFolder(): Promise<string | null> {
  const set = useSettingsStore.getState().drafting.templatesFolder.trim();
  if (set) return set;
  try {
    return (await configPaths()).templates ?? null;
  } catch {
    return null;
  }
}

/**
 * The folder the shipped set is written to, the version deciding a refresh,
 * and whether that folder is Draft's own default.
 *
 * ⚠ `own` is decided by COMPARING with `configPaths().templates`, not by
 * re-reading the setting, so `resolveTemplatesFolder` stays the one answer to
 * "where do templates live".
 */
async function where(): Promise<{ dir: string; version: string; own: boolean } | null> {
  try {
    const dir = await resolveTemplatesFolder();
    const paths = await configPaths();
    if (!dir || !paths.version) return null;
    return { dir, version: paths.version, own: dir === paths.templates };
  } catch {
    return null;
  }
}

/**
 * Write any shipped template that should be there.
 *
 * ⚠ **Never throws and never blocks a launch.** This runs at startup, and a
 * drafter whose config directory is read-only must still get an application —
 * missing templates are an inconvenience and a failed start is not.
 *
 * @returns a line to echo, or null when there was nothing to do.
 */
export async function ensureShippedTemplates(): Promise<string | null> {
  const at = await where();
  // No host filesystem — the browser preview. There is nowhere to put them and
  // saying so on every launch would be noise.
  if (!at) return null;

  /**
   * ⛔⛔ **DRAFT'S OWN FOLDER IS MADE WITH ITS PARENTS; A DRAFTER'S IS NOT.**
   *
   * On a brand-new install the app's config folder does not exist yet. The
   * licence screen's save used to create it before this ran; open mode has no
   * screen, so this is the FIRST writer there, and `makeDir` — one level, which
   * the chooser's New Folder needs — failed on the missing parent. Every write
   * below then failed too, and the first start said all four templates could
   * not be written.
   *
   * ⚠ A folder the drafter typed is still made one level at a time. It can be
   * on a network share, and with the share unmounted a recursive create would
   * build the path on the local disk under the mount point and put the
   * templates where nobody would look. A missing parent there is reported by
   * the writes below, which is the honest outcome.
   */
  try {
    if (at.own) await ensureDefaultTemplatesDir();
    else await makeDir(at.dir);
  } catch {
    // Already there, or cannot be made. The writes below report either way.
  }

  const stampPath = `${at.dir}/${STAMP_FILE}`;
  let stamp: ShippedStamp | null = null;
  try {
    if (await pathExists(stampPath)) stamp = JSON.parse(await readTextFile(stampPath));
  } catch {
    // ⚠ An unreadable stamp is treated as NO stamp, which writes only what is
    // missing. Treating it as "some other version" would overwrite a drafter's
    // edits because a file we own failed to parse.
    stamp = null;
  }

  const present: string[] = [];
  const found = new Map<string, string>();
  const would = new Map<string, string>();
  for (const tpl of SHIPPED_TEMPLATES) {
    const name = templateFileName(tpl);
    /**
     * ⛔⛔ **FIRST, before anything below can `continue` past it.** This used to
     * come after the presence check, so a template that was MISSING — every
     * template, on a new install — had no hash here, and the stamp written
     * after creating it recorded none (`"hashes": {}`, measured on a first
     * start). A later run then found an unknown hash, read the file as EDITED,
     * and would have kept every template on that install unrefreshed for good.
     */
    try {
      would.set(name, canonicalDocumentHash(serialize(buildShippedTemplate(tpl), tpl.units)));
    } catch {
      // Without it the "already current" shortcut is skipped, nothing worse.
    }
    try {
      if (!(await pathExists(`${at.dir}/${name}`))) continue;
      present.push(name);
      /**
       * ⚠ Normalised through `deserialize` → `serialize` before hashing, so the
       * comparison is between two documents rather than two file formats. Three
       * of the four differences between the 2026-08-19 set and today's output
       * were representation — the schema number, two optional fields and a
       * uniform scale written as a scalar rather than a pair — and all three
       * vanish here. **Only the layer rename is content.**
       */
      const raw = await amdrRead(`${at.dir}/${name}`);
      if (raw === null) continue;
      const read = deserialize(JSON.parse(raw) as unknown, name);
      found.set(name, canonicalDocumentHash(serialize(read.drawing, read.units)));
    } catch {
      // ⚠ No hash for it, which `templatesToWrite` treats as EDITED and leaves
      // alone. A file we cannot read is the last one to overwrite.
    }
  }

  const { write, replacing } = templatesToWrite(at.version, stamp, present, found, would);
  if (!write.length) return null;

  const failed: string[] = [];
  for (const tpl of write) {
    try {
      const drawing = buildShippedTemplate(tpl);
      const dto = serialize(drawing, tpl.units);
      await amdrWrite(`${at.dir}/${templateFileName(tpl)}`, amdrJson(dto));
    } catch {
      failed.push(tpl.name);
    }
  }

  const written = write.length - failed.length;
  if (written > 0) {
    try {
      const next: ShippedStamp = {
        version: at.version,
        names: SHIPPED_TEMPLATES.map(templateFileName),
        /**
         * ⚠ The hash of what was just WRITTEN, taken from `would` — the same
         * normalised form the next run will take from disk. A hash recorded in
         * one representation and compared in another would match nothing and
         * refuse every refresh, which is indistinguishable from "everyone edited
         * their templates".
         */
        hashes: Object.fromEntries(
          SHIPPED_TEMPLATES.map(templateFileName)
            .map((n) => [n, would.get(n) ?? stamp?.hashes?.[n]])
            .filter((e): e is [string, string] => typeof e[1] === "string"),
        ),
      };
      await writeTextFile(stampPath, JSON.stringify(next, null, 2));
    } catch {
      // ⚠ An unwritable stamp means the next launch writes what is missing
      // again, which is idempotent. It must not undo the templates that landed.
    }
  }

  return describeRun(written, replacing, failed);
}

/**
 * ⚠ **Says what was REPLACED, not merely what was written.** The choice was an
 * update that overwrites an edited shipped template; a drafter finding their
 * changed title block reverted with no line in the log would have no way to
 * know Draft did it.
 */
export function describeRun(
  written: number,
  replacing: readonly string[],
  failed: readonly string[],
): string | null {
  if (!written && !failed.length) return null;
  const parts: string[] = [];
  if (written) parts.push(t("template.echo.added", { templates: tPlural("count.templates", written) }));
  if (replacing.length) {
    parts.push(
      t("template.echo.replaced", {
        templates: tPlural("count.shippedTemplates", replacing.length),
        names: replacing.join(", "),
      }),
    );
  }
  if (failed.length) parts.push(t("template.refuse.couldNotWrite", { names: failed.join(", ") }));
  return `${parts.join(" — ")}.`;
}
