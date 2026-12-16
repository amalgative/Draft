import { afterEach, describe, expect, it } from "vitest";
import {
  isDirInBrowser,
  listDirInBrowser,
  pickBrowserDirectory,
  readBrowserDirFileBytes,
  rememberBrowserDirHandle,
  resetBrowserDirsForTest,
  resolveRelativeInBrowserDir,
  type DirHandleLike,
} from "./browserDirs";
import type { FileHandleLike } from "./browserHandles";

function makeMemFileHandle(name: string, content: string): FileHandleLike {
  const bytes = new TextEncoder().encode(content);
  return {
    name,
    getFile: async () => ({
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    }),
    createWritable: async () => ({ write: async () => undefined, close: async () => undefined }),
    isSameEntry: async () => false,
  };
}

function makeMemDirHandle(
  name: string,
  files: Record<string, FileHandleLike>,
  subdirs: Record<string, DirHandleLike> = {},
): DirHandleLike {
  const self: DirHandleLike = {
    kind: "directory",
    name,
    async *values() {
      for (const f of Object.values(files)) yield f;
      for (const d of Object.values(subdirs)) yield d;
    },
    getFileHandle: async (n) => {
      const f = files[n];
      if (!f) throw new Error("ENOENT");
      return f;
    },
    getDirectoryHandle: async (n) => {
      const d = subdirs[n];
      if (!d) throw new Error("ENOENT");
      return d;
    },
    isSameEntry: async (other) => other === self,
  };
  return self;
}

const g = globalThis as unknown as { showDirectoryPicker?: unknown };
const origPicker = g.showDirectoryPicker;

afterEach(() => {
  resetBrowserDirsForTest();
  if (origPicker === undefined) delete g.showDirectoryPicker;
  else g.showDirectoryPicker = origPicker;
});

describe("browserDirs (Chromium fsadir: handles)", () => {
  it("picks, lists, and reads nested files inside a remembered directory handle", async () => {
    const plugFile = makeMemFileHandle("hello.js", "// plugin");
    const subFile = makeMemFileHandle("column.amdr", "SUBDATA");
    const subDir = makeMemDirHandle("details", { "column.amdr": subFile });
    const root = makeMemDirHandle("Project", { "hello.js": plugFile }, { details: subDir });

    g.showDirectoryPicker = async () => root;
    const token = await pickBrowserDirectory();
    expect(token).not.toBeNull();
    expect(await rememberBrowserDirHandle(root)).toBe(token);
    expect(await isDirInBrowser(token!)).toBe(true);

    const entries = await listDirInBrowser(token!);
    expect(entries.map((e) => [e.name, e.isDir])).toEqual([
      ["hello.js", false],
      ["details", true],
    ]);

    const raw = await readBrowserDirFileBytes(`${token}/details/column.amdr`);
    expect(new TextDecoder().decode(raw)).toBe("SUBDATA");
  });

  it("resolves relative XREF paths within a granted directory and refuses escaping above root", () => {
    const host = "fsadir:abc123/Project/sheets/plan.amdr";
    expect(resolveRelativeInBrowserDir(host, "detail.amdr")).toBe(
      "fsadir:abc123/Project/sheets/detail.amdr",
    );
    expect(resolveRelativeInBrowserDir(host, "../details/column.amdr")).toBe(
      "fsadir:abc123/Project/details/column.amdr",
    );
    expect(resolveRelativeInBrowserDir(host, "../../outside.amdr")).toBeNull();
    expect(resolveRelativeInBrowserDir(host, "/abs/outside.amdr")).toBeNull();
  });
});
