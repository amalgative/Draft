// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { FileChooser, type ChooserFs, type ChooserText } from "./FileChooser";
import { requestFilePaths, type FileDialogRequest } from "./fileDialogRequest";
import type { DirEntry } from "./fileDialogModel";
import { typedTarget } from "./fileDialogTyped";

/**
 * ⛔⛔ **A NAME TYPED IN OPEN MODE WENT NOWHERE AND SAID NOTHING.**
 *
 * Found by the PM driving the built app, 2026-10-03, in IMPORT's chooser with
 * `doors.dxf` on screen: typing `doors.dxf` and pressing Open did nothing,
 * Enter in the name field did nothing, a full path did nothing — no message in
 * any case. Only a click on a row could open a file. `fileDialogTyped.ts` has
 * the account.
 *
 * ⚠⚠ **The FIRST tests in this directory to MOUNT the chooser.** Everything
 * else here tests an extracted model (`fileDialogAccept`, `fileDialogModel`) or
 * reads source (`chooserStatGuarded`) — and the defect lived in neither: both
 * models were right about what they decide, and the field's text was simply
 * never one of their inputs. Only the wiring could show it, so the wiring is
 * what is driven: a fake `ChooserFs`, a real request through
 * `requestFilePaths`, and DOM events on the real component.
 */

/* ── A small disk ─────────────────────────────────────────────────────────── */

const FILES = new Set([
  "/work/doors.dxf",
  "/work/notes.txt",
  "/work/sub/inner.dxf",
  "/other/far.dxf",
]);
/**
 * ⚠ Every path the fake knows is ABSOLUTE, so a relative one reaching it RAW
 * is not found — which is what the real host did with it, resolving against
 * its own working directory rather than the folder on screen.
 */
const DIRS = new Set(["/", "/work", "/work/sub", "/other", "/empty"]);

const entry = (path: string, isDir: boolean): DirEntry => ({
  name: path.split("/").pop()!,
  path,
  isDir,
  size: 10,
  modified: 0,
  hidden: false,
});

function makeFs(): ChooserFs & { [K in keyof ChooserFs]-?: ReturnType<typeof vi.fn> } {
  const parentOf = (p: string) => p.slice(0, p.lastIndexOf("/")) || "/";
  return {
    listDir: vi.fn(async (dir: string) => {
      if (!DIRS.has(dir)) throw new Error(`cannot list ${dir}`);
      return [
        ...[...DIRS].filter((d) => d !== "/" && d !== dir && parentOf(d) === dir).map((d) => entry(d, true)),
        ...[...FILES].filter((f) => parentOf(f) === dir).map((f) => entry(f, false)),
      ];
    }),
    userPlaces: vi.fn(async () => [["Home", "/work"]] as [string, string][]),
    pathExists: vi.fn(async (p: string) => FILES.has(p) || DIRS.has(p)),
    parentDir: vi.fn(async (p: string) => (p === "/" ? null : parentOf(p))),
    makeDir: vi.fn(async () => {}),
    isDir: vi.fn(async (p: string) => DIRS.has(p)),
    rename: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    createFile: vi.fn(async () => {}),
    describeSelection: vi.fn(async () => null),
  } as never;
}

/**
 * Every string is its own key, and every function names itself with its
 * argument — so an assertion reads which sentence was chosen, and for what.
 */
const TEXT = new Proxy({} as ChooserText, {
  get: (_t, key: string) => {
    if (key === "openElsewhereNote" || key === "describeError") return undefined;
    if (["removeNamedFromFavorites", "notAFolder", "noSuchFileOrFolder", "noFileCalled", "nothingMatching"].includes(key)) {
      return (arg: string) => `${key}(${arg})`;
    }
    return key;
  },
});

/* ── Mounting and driving ─────────────────────────────────────────────────── */

let root: Root | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

const flush = async () => {
  for (let i = 0; i < 6; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
};

const OPEN_DXF: FileDialogRequest = {
  mode: "open",
  title: "Import",
  formats: [{ label: "DXF", extensions: ["dxf"] }],
  startDir: "/work",
};

async function openChooser(
  req: FileDialogRequest = OPEN_DXF,
  fs: ReturnType<typeof makeFs> = makeFs(),
  places: { favourites?: string[]; recent?: string[] } = {},
) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <FileChooser
        fs={fs}
        text={TEXT}
        prefs={{ favourites: places.favourites ?? [], onFavouritesChange: () => {}, recent: places.recent ?? [] }}
      />,
    ),
  );
  const answer: { value: string[] | null | undefined } = { value: undefined };
  await act(async () => {
    void requestFilePaths(req).then((v) => {
      answer.value = v;
    });
  });
  await flush();
  return { fs, answer };
}

const q = <T extends Element>(sel: string) => host!.querySelector<T>(sel);
const nameField = () => q<HTMLInputElement>('input[aria-label="fileName"]')!;
const pathField = () => q<HTMLInputElement>('input[aria-label="path"]')!;
const acceptButton = () => q<HTMLButtonElement>(".filedlg-foot-actions .btn-primary")!;
const errorText = () => q(".filedlg-error")?.textContent ?? null;
const rowNames = () =>
  [...host!.querySelectorAll(".filedlg-row .filedlg-name")].map((r) => r.textContent!.replace(/^\S+\s/, ""));
const row = (name: string) =>
  [...host!.querySelectorAll<HTMLElement>(".filedlg-row")].find((r) =>
    r.querySelector(".filedlg-name")!.textContent!.endsWith(` ${name}`),
  )!;

/** ⚠ React ignores a plain `.value =`; the native setter plus `input` is what it hears. */
async function type(input: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    set.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function enter(el: Element) {
  await act(async () => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  });
  await flush();
}
async function click(el: Element) {
  await act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
  await flush();
}

/* ── The model ────────────────────────────────────────────────────────────── */

describe("typedTarget — what the name field points at", () => {
  it("a bare name is in the folder on screen", () => {
    expect(typedTarget("/work", "doors.dxf")).toEqual({ path: "/work/doors.dxf", typed: "doors.dxf", bare: true });
  });
  it("an absolute path stands as written; a relative one joins the folder", () => {
    expect(typedTarget("/work", "/other/far.dxf")?.path).toBe("/other/far.dxf");
    expect(typedTarget("/work", "sub/inner.dxf")?.path).toBe("/work/sub/inner.dxf");
    expect(typedTarget("/work/", "sub/inner.dxf")?.path).toBe("/work/sub/inner.dxf");
    expect(typedTarget("/work", "sub/inner.dxf")?.bare).toBe(false);
  });
  it("folds . and .. so the answer is a path a drafter would write", () => {
    expect(typedTarget("/work/sub", "../../other/./far.dxf")?.path).toBe("/other/far.dxf");
    expect(typedTarget("/", "..")?.path).toBe("/");
    expect(typedTarget("/work", ".")?.path).toBe("/work");
  });
  it("nothing typed asks nothing", () => {
    expect(typedTarget("/work", "   ")).toBeNull();
  });
});

/* ── Open mode, driven ────────────────────────────────────────────────────── */

describe("⛔ open mode: a typed name is an answer", () => {
  it("a NAME in the folder opens by the Open button — which was DISABLED for it", async () => {
    const { answer } = await openChooser();
    expect(rowNames()).toContain("doors.dxf");
    expect(acceptButton().disabled, "nothing selected, nothing typed").toBe(true);
    await type(nameField(), "doors.dxf");
    expect(acceptButton().disabled, "⛔ the defect: Open stayed disabled under a name it could open").toBe(false);
    await click(acceptButton());
    expect(answer.value).toEqual(["/work/doors.dxf"]);
  });

  it("a NAME opens by Enter in the field, and one Enter is ONE accept", async () => {
    const { fs, answer } = await openChooser();
    await type(nameField(), "doors.dxf");
    await enter(nameField());
    expect(answer.value).toEqual(["/work/doors.dxf"]);
    // ⚠ The field's Enter used to bubble to the dialog's and accept twice.
    expect(fs.isDir).toHaveBeenCalledTimes(1);
  });

  it("an ABSOLUTE path to a file opens it", async () => {
    const { answer } = await openChooser();
    await type(nameField(), "/other/far.dxf");
    await enter(nameField());
    expect(answer.value).toEqual(["/other/far.dxf"]);
  });

  it("a RELATIVE path opens from the folder on screen, .. included", async () => {
    let r = await openChooser();
    await type(nameField(), "sub/inner.dxf");
    await click(acceptButton());
    expect(r.answer.value).toEqual(["/work/sub/inner.dxf"]);
    act(() => root?.unmount());
    host?.remove();

    r = await openChooser();
    await type(nameField(), "../other/far.dxf");
    await enter(nameField());
    expect(r.answer.value).toEqual(["/other/far.dxf"]);
  });

  it("a typed FOLDER navigates there, stays open, and spends the name", async () => {
    const { answer } = await openChooser();
    await type(nameField(), "sub");
    await enter(nameField());
    expect(answer.value, "a folder is never the answer in open mode").toBeUndefined();
    expect(pathField().value).toBe("/work/sub");
    expect(rowNames()).toEqual(["inner.dxf"]);
    expect(nameField().value).toBe("");

    await type(nameField(), "/other");
    await click(acceptButton());
    expect(pathField().value).toBe("/other");
    expect(answer.value).toBeUndefined();
  });

  it("⛔ a NAME that is not here SAYS so, in the dialog, and the dialog stays", async () => {
    const { answer } = await openChooser();
    expect(errorText()).toBeNull();
    await type(nameField(), "door.dxf");
    await enter(nameField());
    expect(errorText()).toBe("noFileCalled(door.dxf)");
    expect(answer.value).toBeUndefined();
    // Correcting the name withdraws a refusal that was about the old one.
    await type(nameField(), "doors.dxf");
    expect(errorText()).toBeNull();
    await click(acceptButton());
    expect(answer.value).toEqual(["/work/doors.dxf"]);
  });

  it("⛔ a PATH that does not exist quotes the path, not 'here'", async () => {
    const { answer } = await openChooser();
    await type(nameField(), "/nowhere/x.dxf");
    await click(acceptButton());
    expect(errorText()).toBe("noSuchFileOrFolder(/nowhere/x.dxf)");
    expect(answer.value).toBeUndefined();
  });

  it("⛔ a host that cannot stat REPORTS, rather than doing nothing", async () => {
    const { fs, answer } = await openChooser();
    fs.isDir.mockRejectedValueOnce(new Error("permission denied"));
    await type(nameField(), "doors.dxf");
    await enter(nameField());
    expect(errorText()).toContain("permission denied");
    expect(answer.value).toBeUndefined();
  });

  it("the type FILTER is a view, not a refusal: a typed out-of-filter file opens", async () => {
    const { answer } = await openChooser();
    // The precondition that makes this mean anything: the filter HIDES it.
    expect(rowNames()).not.toContain("notes.txt");
    await type(nameField(), "notes.txt");
    await enter(nameField());
    expect(answer.value).toEqual(["/work/notes.txt"]);
  });

  it("a typed name OUTRANKS a selected row", async () => {
    const { answer } = await openChooser();
    await click(row("doors.dxf"));
    await type(nameField(), "sub/inner.dxf");
    await click(acceptButton());
    expect(answer.value).toEqual(["/work/sub/inner.dxf"]);
  });

  it("…until a row is clicked: a FOLDER clicked after typing is entered, not out-ranked", async () => {
    const { answer } = await openChooser();
    await type(nameField(), "doors.dxf");
    await click(row("sub"));
    // ⚠ The field still reads doors.dxf — a folder click does not write it —
    // which is exactly why "typed" is tracked rather than inferred from it.
    expect(nameField().value).toBe("doors.dxf");
    await click(acceptButton());
    expect(answer.value).toBeUndefined();
    expect(pathField().value).toBe("/work/sub");
  });

  it("selecting a row and pressing Open still opens the row", async () => {
    const { answer } = await openChooser();
    await click(row("doors.dxf"));
    await click(acceptButton());
    expect(answer.value).toEqual(["/work/doors.dxf"]);
  });

  it("OPEN's own request is MULTIPLE, and a typed name answers it too", async () => {
    const { answer } = await openChooser({ ...OPEN_DXF, multiple: true });
    expect(acceptButton().disabled).toBe(true);
    await type(nameField(), "doors.dxf");
    expect(acceptButton().disabled).toBe(false);
    await click(acceptButton());
    expect(answer.value).toEqual(["/work/doors.dxf"]);
  });
});

/* ── The LOCATION bar, on the same rule ───────────────────────────────────── */

describe("⛔ the location bar resolves against the folder ON SCREEN", () => {
  it("a relative FOLDER navigates from here, .. included", async () => {
    const { fs, answer } = await openChooser();
    await type(pathField(), "sub");
    await enter(pathField());
    expect(pathField().value).toBe("/work/sub");
    expect(rowNames()).toEqual(["inner.dxf"]);
    // ⛔ What the host used to be asked: the bare text, for ITS working folder.
    expect(fs.isDir).not.toHaveBeenCalledWith("sub");

    await type(pathField(), "../../other");
    await enter(pathField());
    expect(pathField().value).toBe("/other");
    expect(answer.value).toBeUndefined();
  });

  it("a relative FILE opens, from here", async () => {
    const { answer } = await openChooser();
    await type(pathField(), "sub/inner.dxf");
    await enter(pathField());
    expect(answer.value).toEqual(["/work/sub/inner.dxf"]);
  });

  it("an absolute path still stands as written", async () => {
    const { answer } = await openChooser();
    await type(pathField(), "/other/far.dxf");
    await enter(pathField());
    expect(answer.value).toEqual(["/other/far.dxf"]);
  });

  it("a relative path that is not there is refused with WHERE it was looked for", async () => {
    const { answer } = await openChooser();
    await type(pathField(), "nope");
    await enter(pathField());
    expect(errorText()).toBe("noSuchFileOrFolder(/work/nope)");
    expect(answer.value).toBeUndefined();
  });

  it("Enter on the folder already shown is still a refresh, not a move", async () => {
    const { fs } = await openChooser();
    const before = fs.listDir.mock.calls.length;
    await type(pathField(), ".");
    await enter(pathField());
    expect(pathField().value).toBe("/work");
    expect(fs.listDir.mock.calls.length).toBe(before + 1);
    // A refresh pushes nothing onto Back.
    expect(q<HTMLButtonElement>('button[aria-label="back"]')!.disabled).toBe(true);
  });
});

/* ── The empty listing ────────────────────────────────────────────────────── */

describe("the empty listing speaks the host's language", () => {
  it("says so through the host's words, naming the filter", async () => {
    await openChooser({ ...OPEN_DXF, startDir: "/empty" });
    expect(rowNames()).toEqual([]);
    expect(q(".filedlg-empty")?.textContent).toBe("nothingMatching(DXF)");
  });

  it("…and only when the listing IS empty", async () => {
    await openChooser();
    expect(q(".filedlg-empty")).toBeNull();
  });
});

/* ── Windows folders, through the mounted chooser ─────────────────────────── */

/**
 * ⛔⛔ **A Windows disk, spelled the way Draft's Rust commands spell it.**
 * Read from `src-tauri/src/commands/mod.rs`, 2026-10-03:
 *
 * - `list_dir` answers `entry.path()`, which is `std::fs::read_dir`'s folder
 *   AS SPELLED, joined with the name by `\` — none after a folder that already
 *   ends in a separator. So `C:/Users/me` lists `C:/Users/me\doors.dxf`.
 * - `parent_dir` is `Path::parent`, which takes either separator, keeps the
 *   spelling it was given, climbs `C:\Users` to `C:\`, and stops at `C:\`.
 * - Every other command hands the string to `std::fs` (or SQLite) unchanged,
 *   and Windows' file APIs take `/` or `\` alike — so membership here is by
 *   the path with its separators unified, as Windows would find it.
 *
 * ⚠ The strictness lives in the ASSERTIONS, not the fake: what spelling the
 * chooser hands the host and answers the caller with.
 */
/** One backslash per backslash below. */
const r = String.raw;

function makeWinFs(): ReturnType<typeof makeFs> {
  /** As Windows finds a path: either separator, no trailing one except a root's. */
  const key = (p: string) => {
    const k = p.replace(/\//g, "\\");
    return /^[A-Za-z]:\\$/.test(k) ? k : k.replace(/\\+$/, "");
  };
  const dirs = new Set(["C:\\", r`C:\Users`, r`C:\Users\me`, r`C:\Users\me\jobs`]);
  const files = new Set([r`C:\Users\me\doors.dxf`]);
  const parentKey = (k: string): string | null => {
    if (/^[A-Za-z]:\\$/.test(k)) return null;
    const up = k.slice(0, k.lastIndexOf("\\"));
    return /^[A-Za-z]:$/.test(up) ? up + "\\" : up;
  };
  const leaf = (k: string) => k.slice(k.lastIndexOf("\\") + 1);
  /** `Path::parent`, keeping the spelling it was given. */
  const parentDir = (p: string): string | null => {
    if (/^[A-Za-z]:[\\/]?$/.test(p)) return null;
    const trimmed = p.replace(/[\\/]+$/, "");
    const at = Math.max(trimmed.lastIndexOf("\\"), trimmed.lastIndexOf("/"));
    const up = trimmed.slice(0, at);
    return /^[A-Za-z]:$/.test(up) ? up + trimmed[at] : up;
  };
  return {
    listDir: vi.fn(async (dir: string) => {
      const k = key(dir);
      if (!dirs.has(k)) throw new Error(`${dir}: The system cannot find the path specified. (os error 3)`);
      const spell = (name: string) => (/[\\/]$/.test(dir) ? dir + name : `${dir}\\${name}`);
      const listed = (x: string, isDir: boolean): DirEntry => ({ ...entry("/x", isDir), name: leaf(x), path: spell(leaf(x)) });
      return [
        ...[...dirs].filter((d) => parentKey(d) === k).map((d) => listed(d, true)),
        ...[...files].filter((f) => parentKey(f) === k).map((f) => listed(f, false)),
      ];
    }),
    userPlaces: vi.fn(async () => [["Home", r`C:\Users\me`]] as [string, string][]),
    pathExists: vi.fn(async (p: string) => files.has(key(p)) || dirs.has(key(p))),
    parentDir: vi.fn(async (p: string) => parentDir(p)),
    makeDir: vi.fn(async (p: string) => {
      if (!dirs.has(parentKey(key(p)) ?? "")) throw new Error(`${p}: (os error 3)`);
      dirs.add(key(p));
    }),
    isDir: vi.fn(async (p: string) => dirs.has(key(p))),
    rename: vi.fn(async (from: string, to: string) => {
      if (!files.has(key(from))) throw new Error(`${from}: (os error 2)`);
      files.delete(key(from));
      files.add(key(to));
    }),
    remove: vi.fn(async () => {}),
    createFile: vi.fn(async (p: string) => {
      files.add(key(p));
    }),
    describeSelection: vi.fn(async () => null),
  } as never;
}

const ME = r`C:\Users\me`;
const OPEN_WIN: FileDialogRequest = { ...OPEN_DXF, startDir: ME };
const SAVE_WIN: FileDialogRequest = {
  mode: "save",
  title: "Export",
  formats: [{ label: "DXF", extensions: ["dxf"] }],
  startDir: ME,
};
const pointer = async (el: Element) => {
  await act(async () => {
    el.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true }));
  });
  await flush();
};
const menuItem = (label: string) =>
  [...document.body.querySelectorAll('[role="menuitem"]')].find((m) => m.textContent === label)!;
const rightClick = async (el: Element) => {
  await act(async () => {
    el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
  await flush();
};
const renameBar = () => q<HTMLButtonElement>('button[title="renameSelected"]')!;

describe("⛔ Windows folders: what the chooser builds and shows", () => {
  it("SAVE joins the name in the folder's own separator", async () => {
    const { answer } = await openChooser(SAVE_WIN, makeWinFs());
    expect(pathField().value).toBe(ME);
    await type(nameField(), "plan");
    await click(acceptButton());
    // ⛔ Was `C:\Users\me/plan.dxf` — `joinPath` always wrote `/`.
    expect(answer.value).toEqual([r`C:\Users\me\plan.dxf`]);
  });

  it("SAVE over an existing file asks about it BY NAME, and answers the listing's spelling", async () => {
    const { answer } = await openChooser(SAVE_WIN, makeWinFs());
    await type(nameField(), "doors");
    await enter(nameField());
    expect(q(".filedlg-confirm strong")?.textContent).toBe("doors.dxf");
    await click(q(".filedlg-confirm .btn-danger")!);
    expect(answer.value).toEqual([r`C:\Users\me\doors.dxf`]);
  });

  it("a full Windows path typed in the location bar puts its NAME in Save's field", async () => {
    await openChooser(SAVE_WIN, makeWinFs());
    await type(pathField(), r`C:\Users\me\doors.dxf`);
    await enter(pathField());
    expect(nameField().value).toBe("doors.dxf");
  });

  it("NEW FOLDER names the folder it is in, and makes the new one in its style", async () => {
    const { fs } = await openChooser(OPEN_WIN, makeWinFs());
    await click(q('button[title="newFolder"]')!);
    expect(q(".filedlg-confirm strong")?.textContent).toBe("me");
    await type(q<HTMLInputElement>('input[aria-label="newFolderName"]')!, "drawings");
    await click(q(".filedlg-confirm .btn-primary")!);
    expect(fs.makeDir).toHaveBeenCalledWith(r`C:\Users\me\drawings`);
    expect(pathField().value).toBe(r`C:\Users\me\drawings`);
    expect(errorText()).toBeNull();
  });

  it("UP climbs to the drive root and stops there; the root is shown by its own name", async () => {
    await openChooser(OPEN_WIN, makeWinFs());
    const up = q<HTMLButtonElement>('button[aria-label="upOneFolder"]')!;
    await click(up);
    expect(pathField().value).toBe(r`C:\Users`);
    await click(up);
    expect(pathField().value).toBe("C:\\");
    await click(up);
    expect(pathField().value).toBe("C:\\");
    expect(rowNames()).toEqual(["Users"]);
    await click(q('button[title="newFolder"]')!);
    expect(q(".filedlg-confirm strong")?.textContent, "a root has no leaf; it is named by itself").toBe("C:\\");
  });

  it("a selected file's NAME is its leaf: Rename stays off until it differs, then renames in place", async () => {
    const { fs } = await openChooser(OPEN_WIN, makeWinFs());
    await click(row("doors.dxf"));
    expect(nameField().value).toBe("doors.dxf");
    // ⛔ Was enabled: the "leaf" of `C:\Users\me\doors.dxf` was the whole path.
    expect(renameBar().disabled).toBe(true);
    await type(nameField(), "door2.dxf");
    expect(renameBar().disabled).toBe(false);
    await click(renameBar());
    expect(fs.rename).toHaveBeenCalledWith(r`C:\Users\me\doors.dxf`, r`C:\Users\me\door2.dxf`);
    // ⛔ And the listing is re-read — `goTo(dir, dir)` returned early and the
    // old name stayed on screen.
    expect(rowNames()).toContain("door2.dxf");
    expect(rowNames()).not.toContain("doors.dxf");
  });

  it("RENAME from the menu names the file, renames in place, and selects the result", async () => {
    const { fs } = await openChooser(OPEN_WIN, makeWinFs());
    await rightClick(row("doors.dxf"));
    await pointer(menuItem("rename"));
    expect(q(".filedlg-confirm strong")?.textContent).toBe("doors.dxf");
    await type(q<HTMLInputElement>('input[aria-label="newName"]')!, "gates.dxf");
    await click(q(".filedlg-confirm .btn-primary")!);
    expect(fs.rename).toHaveBeenCalledWith(r`C:\Users\me\doors.dxf`, r`C:\Users\me\gates.dxf`);
    expect(row("gates.dxf").getAttribute("aria-selected")).toBe("true");
  });

  it("NEW FILE from the menu is made in the folder's style and selected", async () => {
    const { fs } = await openChooser(OPEN_WIN, makeWinFs());
    await rightClick(q(".filedlg-list")!);
    await pointer(menuItem("newFileItem"));
    await type(q<HTMLInputElement>('input[aria-label="newFileName"]')!, "fresh.dxf");
    await click(q(".filedlg-confirm .btn-primary")!);
    expect(fs.createFile).toHaveBeenCalledWith(r`C:\Users\me\fresh.dxf`);
    expect(row("fresh.dxf").getAttribute("aria-selected")).toBe("true");
  });

  it("RECENT and FAVORITES show names, not whole Windows paths", async () => {
    await openChooser(SAVE_WIN, makeWinFs(), {
      recent: [r`C:\Users\me\doors.dxf`],
      favourites: [r`C:\Users\me\jobs`],
    });
    expect(q(".filedlg-recent")?.textContent).toBe("doors.dxf");
    expect(q(".filedlg-fav-row .filedlg-place")?.textContent).toBe("jobs");
    await click(q(".filedlg-recent")!);
    expect(nameField().value, "a recent file chosen in Save fills the name with its NAME").toBe("doors.dxf");
  });

  it("⚠ in a FORWARD-slashed folder a new file is made in that style and selected by the LISTING'S spelling", async () => {
    // `C:/Users/me` is reached by typing it; Rust then lists `C:/Users/me\fresh.dxf`.
    const { fs } = await openChooser({ ...OPEN_WIN, startDir: "C:/Users/me" }, makeWinFs());
    expect(row("doors.dxf").getAttribute("aria-selected")).toBe("false");
    await rightClick(q(".filedlg-list")!);
    await pointer(menuItem("newFileItem"));
    await type(q<HTMLInputElement>('input[aria-label="newFileName"]')!, "fresh.dxf");
    await click(q(".filedlg-confirm .btn-primary")!);
    expect(fs.createFile).toHaveBeenCalledWith("C:/Users/me/fresh.dxf");
    // ⚠ Selected by NAME from the listing — the path the chooser built is not
    // the spelling the host lists, and a row selected by it lights nothing.
    expect(row("fresh.dxf").getAttribute("aria-selected")).toBe("true");
  });

  it("⚠ …and a file RENAMED there from the menu is selected the same way", async () => {
    const { fs } = await openChooser({ ...OPEN_WIN, startDir: "C:/Users/me" }, makeWinFs());
    await rightClick(row("doors.dxf"));
    await pointer(menuItem("rename"));
    await type(q<HTMLInputElement>('input[aria-label="newName"]')!, "gates.dxf");
    await click(q(".filedlg-confirm .btn-primary")!);
    expect(fs.rename).toHaveBeenCalledWith(r`C:/Users/me\doors.dxf`, "C:/Users/me/gates.dxf");
    expect(row("gates.dxf").getAttribute("aria-selected")).toBe("true");
  });

  it("⚠ a folder whose spelling `leafOf` cannot read still shows the HOST'S names", async () => {
    // On Windows the chooser's last-resort start, `/`, lists `/Users`, and Rust
    // then joins with `\`: `/Users\me\doors.dxf` — POSIX-looking, so not read
    // as Windows. The host's own `name` is what the field and Rename compare.
    const fs = makeFs();
    fs.listDir.mockImplementation(async () => [
      { ...entry("/x", false), name: "doors.dxf", path: r`/Users\me\doors.dxf` },
    ]);
    await openChooser({ ...OPEN_DXF, startDir: r`/Users\me` }, fs);
    await click(row("doors.dxf"));
    expect(nameField().value).toBe("doors.dxf");
    expect(renameBar().disabled, "the field holds the file's own name").toBe(true);
  });
});

/* ── Save mode keeps what it had ──────────────────────────────────────────── */

describe("save mode is unchanged", () => {
  const SAVE_DXF: FileDialogRequest = {
    mode: "save",
    title: "Export",
    formats: [{ label: "DXF", extensions: ["dxf"] }],
    startDir: "/work",
  };

  it("a typed NEW name saves in the folder, gaining the format's extension", async () => {
    const { fs, answer } = await openChooser(SAVE_DXF);
    expect(acceptButton().disabled, "no name, no save").toBe(true);
    await type(nameField(), "plan");
    await click(acceptButton());
    expect(answer.value).toEqual(["/work/plan.dxf"]);
    // ⚠ The open-mode lookup never runs for a save: a typed save name is a
    // name to WRITE, and a folder of that name is not somewhere to go.
    expect(fs.isDir).not.toHaveBeenCalled();
  });

  it("a typed name that EXISTS asks before replacing, once per Enter", async () => {
    const { fs, answer } = await openChooser(SAVE_DXF);
    await type(nameField(), "doors");
    await enter(nameField());
    expect(answer.value, "an existing file is not overwritten unasked").toBeUndefined();
    expect(q(".filedlg-confirm")?.textContent).toContain("doors.dxf");
    expect(fs.pathExists).toHaveBeenCalledTimes(1);
    await click(q(".filedlg-confirm .btn-danger")!);
    expect(answer.value).toEqual(["/work/doors.dxf"]);
  });

  it("a nonexistent name is not refused in save mode — it is the file to create", async () => {
    const { answer } = await openChooser(SAVE_DXF);
    await type(nameField(), "door.dxf");
    await enter(nameField());
    expect(errorText()).toBeNull();
    expect(answer.value).toEqual(["/work/door.dxf"]);
  });
});

/* ── Save mode: a typed PATH goes where it says ───────────────────────────── */

/**
 * ⛔⛔ **A typed ABSOLUTE path in SAVE was joined onto the folder on screen.**
 *
 * Found by the PM driving the built app, 2026-10-06: the chooser was in
 * `/home/me`; typing `/var/home/me/.cache/amdr-tmp/drive/pub/plans.amdr`
 * and pressing Enter answered *Save failed: unable to open database file:
 * /home/me/var/home/me/…* (the login replaced with `me` here). Save went
 * through `joinIn`, which folds the name in BELOW the folder and so dropped the
 * leading separator. It resolves through `typedTarget` now, the rule Open and
 * the location bar already used.
 *
 * ⚠ Every absolute case expects a place OUTSIDE the folder on screen, which
 * the join cannot produce — so restoring it fails them rather than agreeing
 * by coincidence. Mutated 2026-10-06: restoring the join killed 9 of these 10;
 * the survivor is the ROOT case, which the join never reached either.
 */
describe("⛔ save mode: a typed path goes where it says", () => {
  const SAVE_DXF: FileDialogRequest = {
    mode: "save",
    title: "Export",
    formats: [{ label: "DXF", extensions: ["dxf"] }],
    startDir: "/work",
  };

  it("⛔ an ABSOLUTE POSIX path stands as typed — the PM's exact shape", async () => {
    const { answer } = await openChooser(SAVE_DXF);
    await type(nameField(), "/other/plans.dxf");
    await enter(nameField());
    // ⛔ Was `/work/other/plans.dxf`.
    expect(answer.value).toEqual(["/other/plans.dxf"]);
  });

  it("an absolute path still gains the format's extension, on its LEAF", async () => {
    const { answer } = await openChooser(SAVE_DXF);
    await type(nameField(), "/other/plans");
    await click(acceptButton());
    expect(answer.value).toEqual(["/other/plans.dxf"]);
  });

  it("an absolute path to an EXISTING file asks before replacing it, and names it", async () => {
    const { answer } = await openChooser(SAVE_DXF);
    await type(nameField(), "/other/far");
    await enter(nameField());
    expect(answer.value, "an existing file is not overwritten unasked").toBeUndefined();
    expect(q(".filedlg-confirm strong")?.textContent).toBe("far.dxf");
    await click(q(".filedlg-confirm .btn-danger")!);
    expect(answer.value).toEqual(["/other/far.dxf"]);
  });

  it("a RELATIVE subfolder path joins the folder on screen, .. included", async () => {
    let r = await openChooser(SAVE_DXF);
    await type(nameField(), "sub/plan");
    await enter(nameField());
    expect(r.answer.value).toEqual(["/work/sub/plan.dxf"]);
    act(() => root?.unmount());
    host?.remove();

    r = await openChooser(SAVE_DXF);
    await type(nameField(), "../other/plan");
    await enter(nameField());
    expect(r.answer.value).toEqual(["/other/plan.dxf"]);
  });

  it("⚠ a dot in a FOLDER on the way is not the file's extension", async () => {
    // `resolveSaveName("sub.d/plan")` found the "extension" `d/plan` and added none.
    const { answer } = await openChooser(SAVE_DXF);
    await type(nameField(), "sub.d/plan");
    await enter(nameField());
    expect(answer.value).toEqual(["/work/sub.d/plan.dxf"]);
  });

  it("a ROOT has no name to save under, and is not saved to", async () => {
    const { fs, answer } = await openChooser(SAVE_DXF);
    await type(nameField(), "/");
    await enter(nameField());
    expect(answer.value).toBeUndefined();
    expect(fs.pathExists).not.toHaveBeenCalled();
  });

  it("⛔ a Windows DRIVE path stands as typed", async () => {
    const { answer } = await openChooser(SAVE_WIN, makeWinFs());
    await type(nameField(), r`D:\jobs\plan`);
    await enter(nameField());
    expect(answer.value).toEqual([r`D:\jobs\plan.dxf`]);
  });

  it("⛔ a UNC path stands as typed", async () => {
    const { answer } = await openChooser(SAVE_WIN, makeWinFs());
    await type(nameField(), r`\\server\share\jobs\plan.dxf`);
    await enter(nameField());
    expect(answer.value).toEqual([r`\\server\share\jobs\plan.dxf`]);
  });

  it("on a Windows folder a relative path joins it in its style, and one separator is the drive's root", async () => {
    // ⚠ `run`, not `r`: `r` is `String.raw` in this file.
    let run = await openChooser(SAVE_WIN, makeWinFs());
    await type(nameField(), "jobs/plan");
    await enter(nameField());
    expect(run.answer.value).toEqual([r`C:\Users\me\jobs\plan.dxf`]);
    act(() => root?.unmount());
    host?.remove();

    run = await openChooser(SAVE_WIN, makeWinFs());
    await type(nameField(), r`\jobs\plan`);
    await enter(nameField());
    expect(run.answer.value).toEqual([r`C:\jobs\plan.dxf`]);
  });

  it("a full Windows path to an existing file asks before replacing it", async () => {
    const { answer } = await openChooser(SAVE_WIN, makeWinFs());
    await type(nameField(), r`C:\Users\me\doors`);
    await enter(nameField());
    expect(answer.value).toBeUndefined();
    expect(q(".filedlg-confirm strong")?.textContent).toBe("doors.dxf");
    await click(q(".filedlg-confirm .btn-danger")!);
    expect(answer.value).toEqual([r`C:\Users\me\doors.dxf`]);
  });
});
