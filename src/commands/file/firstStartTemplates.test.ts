import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ensureShippedTemplates, STAMP_FILE, type ShippedStamp } from "./ensureShippedTemplates";
import { buildShippedTemplate, SHIPPED_TEMPLATES, templateFileName } from "./shippedTemplates";
import { createDrawing } from "../../engine/scene/drawing";
import { useSettingsStore } from "../../state/settingsStore";

/**
 * ⛔⛔ **THE FIRST START OF A BRAND-NEW INSTALL, ON THE DESKTOP BRANCH.**
 *
 * Found by driving a real AppImage with an empty config home: the very first
 * start echoed *"could not write: Architectural (imperial), …"* and wrote no
 * templates; the second start wrote all four.
 *
 * ⚠⚠ **The cause was an ORDERING nobody had written down.** The licence screen
 * used to save `license.json` before `App` ran, and that save is what created
 * the app's config folder. Open mode removed the screen, so the templates
 * writer became the FIRST thing to touch that folder — and it made
 * `<config>/templates` with `make_dir`, which is `create_dir`: one level, and
 * an error when the parent is missing. The error was swallowed and every write
 * after it failed for want of a parent.
 *
 * ⚠ **The fake below is the host's filesystem, with the host's semantics.**
 * `make_dir` refuses a missing parent exactly as `std::fs::create_dir` does, and
 * a write refuses a missing folder as SQLite and `std::fs::write` do. A fake
 * that created parents would pass on the broken code — the premise case below
 * proves it does not.
 *
 * ⚠ `hasTauri()` reads `"__TAURI_INTERNALS__" in window`, and `invoke` calls
 * `window.__TAURI_INTERNALS__.invoke`, so stubbing that one object is the whole
 * of what puts this file on the desktop branch.
 */

const CONFIG_HOME = "/home/drafter/.config";
const APP_CONFIG = `${CONFIG_HOME}/com.amalgative.draft`;
const DEFAULT_TEMPLATES = `${APP_CONFIG}/templates`;

const parentOf = (p: string) => p.slice(0, p.lastIndexOf("/")) || "/";

/** A host filesystem that knows folders and files, and nothing that is not there. */
function fakeHost(existing: string[]) {
  const dirs = new Set<string>(["/"]);
  for (const d of existing) {
    for (let p = d; p && p !== "/"; p = parentOf(p)) dirs.add(p);
  }
  const files = new Map<string, string>();
  const calls: string[] = [];

  const needParent = (path: string) => {
    if (!dirs.has(parentOf(path))) throw `${path}: No such file or directory (os error 2)`;
  };

  const invoke = async (cmd: string, args: Record<string, unknown> = {}): Promise<unknown> => {
    calls.push(cmd);
    const path = args.path as string;
    switch (cmd) {
      case "config_paths":
        return {
          settings: `${APP_CONFIG}/settings.json`,
          keybindings: `${APP_CONFIG}/keybindings.json`,
          backup: `${APP_CONFIG}/settings.backup.json`,
          templates: DEFAULT_TEMPLATES,
          version: "0.6.6",
        };
      // `std::fs::create_dir`: one level, and an error if it is already there.
      case "make_dir":
        needParent(path);
        if (dirs.has(path) || files.has(path)) throw `${path}: File exists (os error 17)`;
        dirs.add(path);
        return null;
      // `std::fs::create_dir_all` on the DEFAULT templates folder only.
      case "templates_dir_ensure":
        for (let p = DEFAULT_TEMPLATES; p && p !== "/"; p = parentOf(p)) dirs.add(p);
        return DEFAULT_TEMPLATES;
      case "path_exists":
        return dirs.has(path) || files.has(path);
      case "amdr_write":
        needParent(path);
        files.set(path, args.docJson as string);
        return null;
      case "write_text_file":
        needParent(path);
        files.set(path, args.contents as string);
        return null;
      case "read_text_file":
      case "amdr_read":
        if (!files.has(path)) throw `${path}: No such file or directory (os error 2)`;
        return files.get(path);
      default:
        // What Tauri says for a name `generate_handler!` does not list.
        throw `Command ${cmd} not found`;
    }
  };
  return { dirs, files, calls, invoke };
}

let host: ReturnType<typeof fakeHost>;
const setTemplatesFolder = (templatesFolder: string) =>
  useSettingsStore.setState((s) => ({ drafting: { ...s.drafting, templatesFolder } }));

function boot(existing: string[]) {
  host = fakeHost(existing);
  vi.stubGlobal("window", { __TAURI_INTERNALS__: { invoke: host.invoke } });
}

const NAMES = SHIPPED_TEMPLATES.map(templateFileName);

beforeEach(() => setTemplatesFolder(""));
afterEach(() => {
  vi.unstubAllGlobals();
  setTemplatesFolder("");
});

describe("⛔ the first start of a brand-new install", () => {
  it("⚠ the premise: the fake's make_dir is create_dir, so it cannot make the folder in one step", async () => {
    boot([CONFIG_HOME]);
    // If this resolved, the fake would be more forgiving than the host and the
    // case below would pass on the code that failed in the AppImage.
    await expect(host.invoke("make_dir", { path: DEFAULT_TEMPLATES })).rejects.toMatch(/os error 2/);
    await expect(host.invoke("amdr_write", { path: `${DEFAULT_TEMPLATES}/x.amdt` })).rejects.toMatch(/os error 2/);
  });

  it("⛔⛔ writes all four templates and the stamp when the app's config folder does not exist yet", async () => {
    boot([CONFIG_HOME]);
    expect(host.dirs.has(APP_CONFIG), "the premise: nothing has created the config folder").toBe(false);

    const said = await ensureShippedTemplates();

    expect(said ?? "", "the first start reported a failure").not.toMatch(/could not write/i);
    for (const name of NAMES) {
      expect(host.files.has(`${DEFAULT_TEMPLATES}/${name}`), `${name} was not written`).toBe(true);
    }
    expect(host.files.has(`${DEFAULT_TEMPLATES}/${STAMP_FILE}`), "no stamp beside them").toBe(true);
  });

  /**
   * ⛔⛔ **The stamp must know the hash of every template it just created.**
   * Measured on the first start of the fixed AppImage: four templates, and a
   * stamp saying `"hashes": {}` — the hashes were taken only for templates that
   * were already PRESENT. A later version would then find hashes it never
   * wrote, read all four as edited by the drafter, and never refresh them.
   */
  it("⛔⛔ and the stamp records a hash for every template it created", async () => {
    boot([CONFIG_HOME]);
    await ensureShippedTemplates();
    const stamp = JSON.parse(host.files.get(`${DEFAULT_TEMPLATES}/${STAMP_FILE}`)!) as ShippedStamp;
    expect(Object.keys(stamp.hashes ?? {}).sort()).toEqual([...NAMES].sort());
    for (const name of NAMES) expect(stamp.hashes?.[name]).toMatch(/^[0-9a-f]{16}$/);
  });

  it("⚠ and the second start has nothing to do", async () => {
    boot([CONFIG_HOME]);
    await ensureShippedTemplates();
    const before = new Map(host.files);
    expect(await ensureShippedTemplates()).toBeNull();
    expect(host.files).toEqual(before);
  });

  it("⚠ a config folder that already exists is not an error either", async () => {
    boot([DEFAULT_TEMPLATES]);
    const said = await ensureShippedTemplates();
    expect(said ?? "").not.toMatch(/could not write/i);
    for (const name of NAMES) expect(host.files.has(`${DEFAULT_TEMPLATES}/${name}`)).toBe(true);
  });
});

/**
 * ⚠⚠ **A DRAFTER'S OWN FOLDER IS STILL MADE ONE LEVEL AT A TIME, and that is
 * deliberate.** The recursive creation belongs to the folder Draft owns. A
 * templates folder a drafter typed can sit on a network share, and when the
 * share is not mounted its mount point is an empty local directory: a
 * recursive create would build the path on the local disk underneath it and
 * write the templates there, where nobody would look for them.
 */
describe("⚠ a templates folder the drafter chose", () => {
  it("is created when its parent exists", async () => {
    boot([CONFIG_HOME, "/mnt/share"]);
    setTemplatesFolder("/mnt/share/templates");
    const said = await ensureShippedTemplates();
    expect(said ?? "").not.toMatch(/could not write/i);
    for (const name of NAMES) expect(host.files.has(`/mnt/share/templates/${name}`)).toBe(true);
    expect(host.calls, "Draft's own folder was made for a folder it does not own").not.toContain(
      "templates_dir_ensure",
    );
  });

  it("⛔ is NOT built recursively when its parent is missing — the failure is reported instead", async () => {
    boot([CONFIG_HOME]);
    setTemplatesFolder("/mnt/share/templates");
    const said = await ensureShippedTemplates();
    expect(said ?? "").toMatch(/could not write/i);
    expect(host.dirs.has("/mnt/share"), "a missing parent was created").toBe(false);
  });
});

/**
 * ⛔ **Writing the templates numbers no drawing** (DRIVE 10-19).
 *
 * In a brand-new profile the first drawing a drafter made was `Drawing9`. Every
 * start builds the four shipped templates to hash them, and a first start builds
 * them again to write them — and the builder went through `createDrawing`, which
 * hands out `DrawingN` and registers the drawing as open. Eight builds, eight
 * numbers: NEW opened `Drawing9` on a first start and `Drawing5` on any later one.
 *
 * ⚠ The sequence is module state shared by every test in this file, so these
 * compare a drawing made before with one made after, rather than expect `Drawing1`.
 */
describe("⛔ the templates take no number from the untitled drawings", () => {
  const seq = (d: { name: string }) => Number(/^Drawing(\d+)$/.exec(d.name)?.[1]);

  it("⛔ a first start writes four templates and the next drawing is still the next number", async () => {
    boot([CONFIG_HOME]);
    const before = createDrawing();
    await ensureShippedTemplates();
    const written = NAMES.filter((n) => host.files.has(`${DEFAULT_TEMPLATES}/${n}`));
    expect(written, "the premise: all four were written").toEqual(NAMES);
    expect(seq(createDrawing()), "the templates took numbers from the sequence").toBe(seq(before) + 1);
    // ⚠ ("…and none was left registered as open" went with the write-only
    // `drawings` map itself, fix/082: there is no such registry to be left in.)
  });

  it("⚠ and so does a later start, which builds all four only to hash them", async () => {
    boot([CONFIG_HOME]);
    await ensureShippedTemplates();
    const before = createDrawing();
    expect(await ensureShippedTemplates(), "the premise: nothing to write").toBeNull();
    expect(seq(createDrawing())).toBe(seq(before) + 1);
  });

  it("a template is still built as a new document is: one sheet, an author tag, its own name, unmodified", () => {
    for (const tpl of SHIPPED_TEMPLATES) {
      const d = buildShippedTemplate(tpl);
      expect(d.name).toBe(tpl.name);
      expect(d.layouts().map((l) => l.name)).toEqual(["Sheet"]);
      expect(d.author).not.toBe("");
      expect(d.modified).toBe(false);
    }
  });
});
