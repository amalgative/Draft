// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { ACTIVITY_PANELS } from "../../commands/panels";
import { registry } from "../../commands/registry";
import { useSettingsStore } from "../../state/settingsStore";
import { ALL_SETTING_ACTIONS, ALL_SETTING_ROWS, SETTINGS_TREE } from "../settings/settingsSchema";
import { recordSuiteActivity, resetSuiteActivityForTests } from "../../net/suiteActivity";
import { SuiteActivitySection } from "./collab/SuiteActivitySection";
import { ServerCloudCard } from "./collab/ServerCloudCard";
import { CloudHubSection } from "./collab/CloudHubSection";
import { CollabPanel } from "./CollabPanel";
import { diffSequenceParams, diffSequenceTable } from "../../commands/annotate/sequenceSyncCommand";
import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../../commands/session";

describe("Collaboration panel registration & Settings overhaul", () => {
  it("registers the shipped Collaboration panel with unique icon and COLLAB aliases", () => {
    const def = ACTIVITY_PANELS.find((p) => p.id === "collab");
    expect(def).toBeDefined();
    expect(def?.icon).toBe("collaboration");
    expect(def?.stage).toBe("shipped");
    expect(registry.resolve("collabpanel")?.id).toBe("panel.collab");
    expect(registry.resolve("collab")?.id).toBe("panel.collab");
  });

  it("moves non-mouse rows out of Interface > Mouse and keeps zoomSpeed", () => {
    const iface = SETTINGS_TREE.find((g) => g.group === "Interface");
    const mouse = iface?.subs.find((s) => s.sub === "Mouse");
    expect(mouse?.rows.map((r) => r.key)).toEqual(["zoomSpeed"]);
  });

  it("adds Collaboration and AI & Plugins groups with their actions", () => {
    const groups = SETTINGS_TREE.map((g) => g.group);
    expect(groups).toContain("Collaboration");
    expect(groups).toContain("AI & Plugins");

    const rowKeys = new Set(ALL_SETTING_ROWS.map((r) => r.key));
    for (const k of [
      "baseUnit",
      "lengthType",
      "angleType",
      "workingFolder",
      "templatesFolder",
      "dxfVersion",
      "camKerf",
      "textSingleLine",
      "ribbonShowLabels",
      "ribbonMinimized",
      "propBarShowAll",
      "sheetPanelAuto",
      "trimAcrossPlanes",
      "mcpBridgeUrl",
      "pluginFolder",
      "collabServerUrl",
      "collabDisplayName",
      "collabAutoCheckpoint",
      "collabShowCursors",
    ]) {
      expect(rowKeys.has(k), `missing setting row ${k}`).toBe(true);
    }

    const actions = new Set(ALL_SETTING_ACTIONS.map((a) => a.command));
    for (const cmd of [
      "SERVERAUTH",
      "COLLABPANEL",
      "DRAFTSPACE",
      "SHARE",
      "VCOMPACT",
      "AIKEY",
      "AIACCESS",
      "ASSISTANT",
      "PLUGINS",
      "ELEV",
      "LIMITS",
      "SETTINGSRELOAD",
      "STYLE",
      "DIMSTYLE",
      "LTSCALE",
      "WSRESET",
      "MACRO",
    ]) {
      expect(actions.has(cmd), `missing setting action ${cmd}`).toBe(true);
    }
  });

  it("defaults and updates collaboration preferences in settingsStore", () => {
    const initial = useSettingsStore.getInitialState().drafting;
    expect(initial.collabServerUrl).toBe("");
    expect(initial.collabDisplayName).toBe("");
    expect(initial.collabAutoCheckpoint).toBe(false);
    expect(initial.collabShowCursors).toBe(true);

    useSettingsStore.getState().setDrafting({
      collabServerUrl: "https://sync.example.com",
      collabDisplayName: "drafter-1",
      collabAutoCheckpoint: true,
      collabShowCursors: false,
    });
    const next = useSettingsStore.getState().drafting;
    expect(next.collabServerUrl).toBe("https://sync.example.com");
    expect(next.collabDisplayName).toBe("drafter-1");
    expect(next.collabAutoCheckpoint).toBe(true);
    expect(next.collabShowCursors).toBe(false);

    useSettingsStore.getState().setDrafting({
      collabServerUrl: initial.collabServerUrl,
      collabDisplayName: initial.collabDisplayName,
      collabAutoCheckpoint: initial.collabAutoCheckpoint,
      collabShowCursors: initial.collabShowCursors,
    });
  });

  it("renders suite activity entries and empty state cleanly", () => {
    resetSuiteActivityForTests();
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
      act(() => {
        root.render(createElement(SuiteActivitySection));
      });
      expect(host.textContent).toMatch(/No Redline or Sequence|suiteActivity\.empty/);

      act(() => {
        recordSuiteActivity({
          kind: "redline.publish",
          heading: "PUBLISHREDLINE:PR-9",
          detail: "Sheet-A",
          targetRef: "PR-9",
        });
      });
      expect(host.textContent).toContain("PUBLISHREDLINE:PR-9");
      expect(host.textContent).toContain("Sheet-A");
    } finally {
      act(() => {
        root.unmount();
      });
      host.remove();
      resetSuiteActivityForTests();
    }
  });

  it("computes non-mutating Sequence table and parameter diffs for inline preview", () => {
    const drawing = new Drawing("d-seq-preview", "Preview");
    const tDiff = diffSequenceTable(null, {
      roomId: "seq-1",
      sheetId: "s-1",
      title: "Door Schedule",
      columns: [
        { id: "c1", name: "Door", index: 0 },
        { id: "c2", name: "Width", index: 1 },
      ],
      rows: [
        { id: "r1", index: 0 },
        { id: "r2", index: 1 },
      ],
      grid: [["Door", "Width"], ["D1", "900"]],
    });
    expect(tDiff.addedRows).toBe(2);
    expect(tDiff.changedCells).toBe(4);
    const pDiff = diffSequenceParams(drawing, [{ name: "Width", value: 900 }]);
    expect(pDiff.unmatched).toBe(1);
    expect(pDiff.changed).toBe(0);
  });

  it("renders aligned collab grids and compact .collab-btn buttons without raw .btn buttons", () => {
    const drawing = new Drawing("d-collab-ui", "Collab");
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
      act(() => {
        root.render(createElement(CollabPanel, { drawing, session }));
      });
      const panel = host.querySelector(".views-panel.collab-panel");
      expect(panel).not.toBeNull();

      const fieldRows = panel!.querySelectorAll(".collab-field-row");
      expect(fieldRows.length).toBe(6);
      for (const row of fieldRows) {
        expect(row.querySelector("input.collab-input")).not.toBeNull();
        expect(row.querySelector("button.collab-btn")).not.toBeNull();
      }

      const grids = panel!.querySelectorAll(".collab-actions");
      expect(grids.length).toBeGreaterThanOrEqual(4);
      expect(panel!.querySelector(".collab-actions--1")).not.toBeNull();
      expect(panel!.querySelector(".collab-actions--2")).not.toBeNull();

      const buttons = [...panel!.querySelectorAll("button:not(.uisel)")];
      expect(buttons.length).toBeGreaterThanOrEqual(10);
      for (const btn of buttons) {
        expect(btn.classList.contains("collab-btn")).toBe(true);
        expect(btn.classList.contains("btn")).toBe(false);
      }
    } finally {
      act(() => {
        root.unmount();
      });
      host.remove();
    }
  });

  it("renders v0.2.12 pairing link controls on ServerCloudCard and applies valid links", async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          version: "0.2.12",
          connectUri: "amalgative://connect?url=http%3A%2F%2F10.0.0.9%3A8080",
          resumableUploads: { enabled: true, endpoint: "/uploads", maxChunkBytes: 8_388_608 },
          capabilities: { cloud: { enabled: true, provider: "Cloud", projectHub: true, mentions: true } },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      )) as typeof fetch;
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    let applied = "";
    try {
      await act(async () => {
        root.render(
          createElement(ServerCloudCard, {
            serverUrl: "http://10.0.0.9:8080",
            onApplyServerUrl: (url) => {
              applied = url;
            },
          }),
        );
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(host.querySelector('[data-testid="server-resumable-badge"]')).not.toBeNull();
      expect(host.querySelector('[data-testid="server-copy-connect-uri"]')).not.toBeNull();

      const input = host.querySelector<HTMLInputElement>('[data-testid="server-pair-input"]')!;
      const applyBtn = host.querySelector<HTMLButtonElement>('[data-testid="server-pair-apply"]')!;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      act(() => {
        setter.call(input, "amalgative://connect?url=https%3A%2F%2Fpaired.example");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      act(() => {
        applyBtn.click();
      });
      expect(applied).toBe("https://paired.example");
    } finally {
      globalThis.fetch = origFetch;
      act(() => {
        root.unmount();
      });
      host.remove();
    }
  });

  it("renders CloudHubSection projects, live SSE mentions, and mark-read action", async () => {
    const origFetch = globalThis.fetch;
    const encoder = new TextEncoder();
    globalThis.fetch = (async (input: string | URL) => {
      const url = String(input);
      if (url.endsWith("/cloud/me")) {
        return new Response(
          JSON.stringify({
            org: { orgId: "o1", slug: "acme", displayName: "Acme Studio", planTier: "pro", subscriptionStatus: "active" },
            actor: { kind: "user", identity: "ada@acme.example" },
            projects: [
              {
                id: "p1",
                orgId: "o1",
                name: "Canal House",
                createdAt: 1,
                links: [
                  {
                    projectId: "p1",
                    kind: "draft_space",
                    resourceId: "sp1",
                    label: "Main BIM",
                    linkedAt: 1,
                    openUrl: "amalgative://open?kind=draft_space&id=sp1",
                    webOpenUrl: "https://cloud.example/open/resource?kind=draft_space&id=sp1",
                  },
                ],
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("/cloud/notifications?unread=1")) {
        return new Response(JSON.stringify({ notifications: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.endsWith("/cloud/notifications/stream")) {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode('event: connected\ndata: {"recipient":"ada@acme.example","orgId":"o1"}\n\n'));
            controller.enqueue(
              encoder.encode(
                'event: mention\ndata: {"id":"m1","projectId":"p1","recipient":"ada@acme.example","actor":"bob","resourceKind":"draft_space","resourceId":"sp1","excerpt":"@ada check stair","at":5,"readAt":null}\n\n',
              ),
            );
            controller.close();
          },
        });
        return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } });
      }
      if (url.endsWith("/cloud/notifications/m1/read")) {
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
      await act(async () => {
        root.render(createElement(CloudHubSection, { serverUrl: "https://cloud.example", token: "ams_t" }));
        await new Promise((r) => setTimeout(r, 20));
      });
      expect(host.querySelector('[data-testid="cloud-hub-org"]')?.textContent).toBe("Acme Studio");
      expect(host.querySelector('[data-testid="cloud-project-p1"]')?.textContent).toContain("Canal House");
      expect(host.querySelector('[data-testid="cloud-hub-live"]')).not.toBeNull();
      expect(host.querySelector('[data-testid="cloud-mention-m1"]')).not.toBeNull();

      await act(async () => {
        host.querySelector<HTMLButtonElement>('[data-testid="cloud-mark-read-m1"]')!.click();
        await new Promise((r) => setTimeout(r, 10));
      });
      expect(host.querySelector('[data-testid="cloud-mention-m1"]')).toBeNull();
    } finally {
      globalThis.fetch = origFetch;
      act(() => {
        root.unmount();
      });
      host.remove();
    }
  });

  it("discovers LAN servers via onDiscoverLan and applies a chosen server URL", async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ version: "0.2.12" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })) as typeof fetch;
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    let chosen = "";
    try {
      await act(async () => {
        root.render(
          createElement(ServerCloudCard, {
            serverUrl: "http://localhost:8080",
            onApplyServerUrl: (url) => {
              chosen = url;
            },
            onDiscoverLan: async () => [
              {
                name: "Studio Server",
                host: "192.168.1.42",
                port: 8080,
                url: "http://192.168.1.42:8080",
                version: "0.2.12",
                path: "/",
                pki: true,
              },
            ],
          }),
        );
        await Promise.resolve();
      });
      await act(async () => {
        host.querySelector<HTMLButtonElement>('[data-testid="server-scan-lan"]')!.click();
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(host.querySelector('[data-testid="server-lan-list"]')?.textContent).toContain("Studio Server");
      act(() => {
        host.querySelector<HTMLButtonElement>('[data-testid="server-lan-use-8080"]')!.click();
      });
      expect(chosen).toBe("http://192.168.1.42:8080");
    } finally {
      globalThis.fetch = origFetch;
      act(() => {
        root.unmount();
      });
      host.remove();
    }
  });
});
