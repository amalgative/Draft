// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { CommandSession } from "../commands/session";
import { Drawing } from "../engine/scene/drawing";
import { useSettingsStore } from "../state/settingsStore";

const mockReadPluginFolder = vi.fn();
const mockLoadPlugins = vi.fn(async (_candidates?: unknown, _io?: unknown) => []);
const mockStopAllPlugins = vi.fn();

vi.mock("./pluginHost", () => ({
  readPluginFolder: (...args: unknown[]) => mockReadPluginFolder(...args),
}));

vi.mock("./pluginLoader", () => ({
  defaultLoaderIo: (context?: () => unknown) => ({ context }),
  loadPlugins: (candidates: unknown, io: unknown) => mockLoadPlugins(candidates, io),
  stopAllPlugins: () => mockStopAllPlugins(),
}));

const { notifyPluginHostReload } = await import("./pluginReloadSignal");
const { usePluginHost } = await import("./usePluginHost");

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function HostProbe({ drawing, session }: { drawing: Drawing; session: CommandSession }) {
  usePluginHost({ drawing, session });
  return null;
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  vi.clearAllMocks();
  useSettingsStore.getState().setDrafting({ pluginFolder: "" });
});

describe("usePluginHost", () => {
  it("loads accepted folder plugins, reloads when notified, and stops plugins on clear/unmount", async () => {
    const drawing = new Drawing("d", "Test");
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });

    mockReadPluginFolder.mockResolvedValue({
      found: [
        { file: "demo.js", path: "/plugins/demo.js", id: "demo", refusal: null },
        { file: "bad.txt", path: "/plugins/bad.txt", id: null, refusal: "not-javascript" },
      ],
      problem: null,
    });
    useSettingsStore.getState().setDrafting({ pluginFolder: "/plugins" });

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(createElement(HostProbe, { drawing, session }));
    });

    expect(mockReadPluginFolder).toHaveBeenCalledWith("/plugins");
    expect(mockLoadPlugins).toHaveBeenCalledTimes(1);
    const firstArgs = mockLoadPlugins.mock.calls[0] as unknown[];
    expect(firstArgs[0]).toEqual([
      { file: "demo.js", path: "/plugins/demo.js", id: "demo", refusal: null },
    ]);

    await act(async () => {
      notifyPluginHostReload();
    });
    expect(mockLoadPlugins).toHaveBeenCalledTimes(2);

    await act(async () => {
      useSettingsStore.getState().setDrafting({ pluginFolder: "" });
    });
    expect(mockStopAllPlugins).toHaveBeenCalled();
  });
});
