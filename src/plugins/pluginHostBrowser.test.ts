import { afterEach, describe, expect, it } from "vitest";
import { pickBrowserDirectory, resetBrowserDirsForTest, type DirHandleLike } from "../ipc/browserDirs";
import type { FileHandleLike } from "../ipc/browserHandles";
import { readPluginFolder } from "./pluginHost";

const g = globalThis as unknown as { showDirectoryPicker?: unknown };
const origPicker = g.showDirectoryPicker;

afterEach(() => {
  resetBrowserDirsForTest();
  if (origPicker === undefined) delete g.showDirectoryPicker;
  else g.showDirectoryPicker = origPicker;
});

describe("readPluginFolder in browser mode with fsadir:", () => {
  it("discovers and classifies .js plugin entries inside a Chromium directory handle", async () => {
    const content = new TextEncoder().encode("// ok");
    const pluginFile: FileHandleLike = {
      name: "demo-tool.js",
      getFile: async () => ({
        size: content.byteLength,
        arrayBuffer: async () => content.buffer,
      } as File),
      createWritable: async () => ({ write: async () => undefined, close: async () => undefined }),
      isSameEntry: async () => false,
    };
    const dirHandle: DirHandleLike = {
      kind: "directory",
      name: "draft-plugins",
      async *values() {
        yield pluginFile;
      },
      getFileHandle: async () => pluginFile,
      getDirectoryHandle: async () => {
        throw new Error("none");
      },
      isSameEntry: async (o) => o === dirHandle,
    };

    g.showDirectoryPicker = async () => dirHandle;
    const folder = await pickBrowserDirectory();
    expect(folder).not.toBeNull();

    const reading = await readPluginFolder(folder!);
    expect(reading.problem).toBeNull();
    expect(reading.found).toHaveLength(1);
    expect(reading.found[0]!.id).toBe("demo-tool");
    expect(reading.found[0]!.refusal).toBeNull();
  });
});
