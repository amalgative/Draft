import { describe, expect, test } from "vitest";
import {
  acceptedOf,
  classifyFolder,
  MAX_PLUGIN_BYTES,
  pluginIdFor,
} from "./pluginFolder";
import type { DirEntry } from "../ui/common/fileDialogModel";

/**
 * The plugin folder, before anything executes.
 *
 * ⚠⚠ **This slice REFUSES everything it cannot vouch for and reports every
 * refusal.** A loader that quietly skipped what it did not like would answer
 * "no plugins" for a folder the drafter can see four files in, and their next
 * move would be to check the folder. §13.2's rule: a loss is reported.
 */
const f = (name: string, over: Partial<DirEntry> = {}): DirEntry => ({
  name,
  path: `/p/${name}`,
  isDir: false,
  size: 100,
  modified: 0,
  hidden: false,
  ...over,
});

const reasons = (entries: DirEntry[]) =>
  classifyFolder(entries).map((c) => `${c.file}:${c.refusal ?? "ok"}`);

describe("what the folder offers, and what Draft makes of it", () => {
  test("a plain .js and a .mjs are plugins", () => {
    expect(reasons([f("hatch.js"), f("walls.mjs")])).toEqual(["hatch.js:ok", "walls.mjs:ok"]);
  });

  test("⚠ every entry comes back, refused ones included", () => {
    // The whole point: the refusal is the product. A folder of four files must
    // not answer "no plugins" and leave the drafter looking at four files.
    const all = classifyFolder([f("a.js"), f("notes.txt"), f("lib", { isDir: true })]);
    expect(all).toHaveLength(3);
    expect(acceptedOf(all).map((c) => c.file)).toEqual(["a.js"]);
  });

  test("⚠⚠ a DIRECTORY named like a script is refused as a directory", () => {
    // Asking about the extension before the kind would call it a plugin.
    expect(reasons([f("bundle.js", { isDir: true })])).toEqual(["bundle.js:is-a-directory"]);
  });

  test("⚠ an editor's leavings are refused by NAME, not by reading them", () => {
    expect(reasons([f(".hatch.js.swp"), f("x.js", { hidden: true })])).toEqual([
      ".hatch.js.swp:hidden",
      "x.js:hidden",
    ]);
  });

  test("a non-script is refused, and .json is not a script", () => {
    expect(reasons([f("readme.md"), f("data.json"), f("a.ts")])).toEqual([
      "readme.md:not-javascript",
      "data.json:not-javascript",
      "a.ts:not-javascript",
    ]);
  });

  test("⚠ an empty file is refused before it is ever opened", () => {
    expect(reasons([f("new.js", { size: 0 })])).toEqual(["new.js:empty-file"]);
  });

  test("⚠ a file above the ceiling is refused rather than read", () => {
    // A drafter who points Draft at Downloads should get a refusal, not a hang.
    expect(reasons([f("big.js", { size: MAX_PLUGIN_BYTES + 1 })])).toEqual(["big.js:too-large"]);
    expect(reasons([f("edge.js", { size: MAX_PLUGIN_BYTES })])).toEqual(["edge.js:ok"]);
  });

  test("⚠⚠ two files that differ only in CASE or EXTENSION collide, and the second is refused", () => {
    // The ids are lowercased because they key command ids, so these are one id.
    // Taking the last silently would make which plugin ran depend on the order
    // the filesystem happened to return — and `register()` throws on a duplicate
    // command id, so it would surface as a crash on load, not a name clash.
    expect(reasons([f("Hatch.js"), f("hatch.mjs")])).toEqual([
      "Hatch.js:ok",
      "hatch.mjs:duplicate-name",
    ]);
  });

  test("⚠ a name that cannot be an id is refused, and the id is never invented", () => {
    // `my.thing.js` would give `plugin.my.thing.hello`, which no longer parses
    // as three parts.
    expect(pluginIdFor("my.thing.js")).toBeNull();
    expect(pluginIdFor("-leading.js")).toBeNull();
    expect(pluginIdFor("spaced name.js")).toBeNull();
    expect(reasons([f("my.thing.js")])).toEqual(["my.thing.js:bad-name"]);
  });

  test("⚠ the id comes off the filename, lowercased, without its extension", () => {
    expect(pluginIdFor("Hatch_Tools-2.mjs")).toBe("hatch_tools-2");
    expect(classifyFolder([f("Hatch_Tools-2.mjs")])[0].id).toBe("hatch_tools-2");
  });

  test("⚠ a refused file carries NO id, so nothing can namespace against it", () => {
    expect(classifyFolder([f("readme.md")])[0].id).toBe("");
  });

  test("an empty folder is not an error", () => {
    expect(classifyFolder([])).toEqual([]);
  });
});
