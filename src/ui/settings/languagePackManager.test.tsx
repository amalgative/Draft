// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let mockedSavePath: string | null = "/tmp/lang-out.csv";
let mockedReadPath: string | null = "/tmp/lang-in.json";
let mockedReadContent = JSON.stringify({ "settings.language.label": "IdiomaCustom" });
const writtenFiles: { path: string; text: string }[] = [];

vi.mock("../../ipc/commands", async () => {
  const actual = await vi.importActual<typeof import("../../ipc/commands")>("../../ipc/commands");
  return {
    ...actual,
    pickSaveAs: vi.fn(async () => mockedSavePath),
    pickFileToRead: vi.fn(async () => mockedReadPath),
    writeTextFile: vi.fn(async (path: string, text: string) => {
      writtenFiles.push({ path, text });
    }),
    readTextFile: vi.fn(async () => mockedReadContent),
  };
});

import { LanguagePackManager } from "./LanguagePackManager";
import { clearCustomOverlay, customOverlaySummary } from "../../i18n/customOverlay";
import { useSettingsStore } from "../../state/settingsStore";

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("LanguagePackManager", () => {
  let host: HTMLDivElement | null = null;
  let root: Root | null = null;

  beforeEach(() => {
    writtenFiles.length = 0;
    mockedSavePath = "/tmp/lang-out.csv";
    mockedReadPath = "/tmp/lang-in.json";
    mockedReadContent = JSON.stringify({ "settings.language.label": "IdiomaCustom" });
    clearCustomOverlay("en-US");
    useSettingsStore.getState().setDrafting({ language: "en-US" });
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root!.unmount();
      });
      root = null;
    }
    host?.remove();
    host = null;
    clearCustomOverlay("en-US");
  });

  it("renders built-in coverage, exports CSV templates, and imports + clears custom overrides", async () => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(<LanguagePackManager />);
    });

    const buttons = () => Array.from(host!.querySelectorAll("button"));
    const exportBtn = buttons().find((b) => /Export CSV|settings\.langPack\.exportCsv/.test(b.textContent ?? ""))!;
    expect(exportBtn).toBeDefined();

    await act(async () => {
      exportBtn.click();
      await flush();
      await flush();
      await flush();
      await flush();
    });

    await vi.waitFor(() => {
      expect(writtenFiles).toHaveLength(1);
      expect(buttons().every((b) => !b.disabled)).toBe(true);
    });
    expect(writtenFiles[0]!.path).toBe("/tmp/lang-out.csv");
    expect(writtenFiles[0]!.text).toContain('"key","english","translation","placeholders"');

    const importBtn = buttons().find((b) => /Import CSV\/JSON|settings\.langPack\.importPack/.test(b.textContent ?? ""))!;
    expect(importBtn).toBeDefined();

    await act(async () => {
      importBtn.click();
      await flush();
      await flush();
      await flush();
      await flush();
    });

    await vi.waitFor(() => {
      expect(customOverlaySummary("en-US").count, host?.textContent ?? "").toBe(1);
    });

    const clearBtn = buttons().find((b) => /Clear overrides|settings\.langPack\.clearCustom/.test(b.textContent ?? ""))!;
    expect(clearBtn).toBeDefined();

    await act(async () => {
      clearBtn.click();
    });
    expect(customOverlaySummary("en-US").count).toBe(0);
  });
});
