import { afterEach, describe, expect, it, vi } from "vitest";
import { clearAllKeys, setKey } from "./keyStore";
import { assistantStatus, defaultProvider } from "./panelState";
import { ASSISTANT_PROVIDERS, isBuilt } from "./providers";
import {
  getChosenProvider,
  resetChosenProviderForTests,
  setChosenProvider,
} from "./providerChoice";
import { Drawing } from "../engine/scene/drawing";
import { deserialize, serialize } from "../io/amdr";
import { CommandSession } from "../commands/session";
import { registry } from "../commands/registry";

afterEach(() => {
  clearAllKeys();
  resetChosenProviderForTests();
  vi.unstubAllGlobals();
});

describe("§7.3 cloud assistant reachability and per-drawing consent", () => {
  it("keeps all built cloud rows gated on per-drawing aiCloudConsent and an API key", () => {
    const cloudRows = ASSISTANT_PROVIDERS.filter((p) => p.leavesTheMachine && isBuilt(p));
    expect(cloudRows.map((p) => p.id).sort()).toEqual(["claude", "google", "openai"]);

    for (const row of cloudRows) {
      setKey(row.id, "placeholder-not-a-credential");
      expect(
        assistantStatus({
          provider: row.id,
          local: null,
          hasKey: true,
          drawingConsented: false,
        }).kind,
      ).toBe("needs-consent");
      expect(
        assistantStatus({
          provider: row.id,
          local: null,
          hasKey: true,
          drawingConsented: true,
        }),
      ).toEqual({ kind: "ready", provider: row.id, model: null });
    }
  });

  it("persists per-drawing aiCloudConsent in .amdr without defaulting to true", () => {
    const fresh = new Drawing("d1", "ConsentTest");
    expect(fresh.aiCloudConsent).toBe(false);
    fresh.setAiCloudConsent(true);
    expect(fresh.modified).toBe(true);

    const { drawing: reopened } = deserialize(
      JSON.parse(JSON.stringify(serialize(fresh))),
      "reopened",
    );
    expect(reopened.aiCloudConsent).toBe(true);
    expect(reopened.modified).toBe(false);
  });

  it("keeps defaultProvider() local-first while allowing explicit cloud provider selection", async () => {
    const defChosen = ASSISTANT_PROVIDERS.find((p) => p.id === defaultProvider())!;
    expect(defChosen.leavesTheMachine).toBe(false);
    expect(getChosenProvider()).toBe(defaultProvider());

    const drawing = new Drawing("d2", "CloudAsk");
    drawing.setAiCloudConsent(true);
    setKey("openai", "placeholder-not-a-credential");
    setChosenProvider("openai");

    let calledUrl = "";
    vi.stubGlobal("fetch", async (u: string) => {
      calledUrl = u;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  note: "Line proposed",
                  commands: [{ id: "draw.line", answers: ["0,0", "10,0", ""] }],
                }),
              },
              finish_reason: "stop",
            },
          ],
        }),
      };
    });

    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    const running = session.run(registry.get("settings.assistant")!);
    await new Promise((r) => setTimeout(r, 0));
    session.submitText("Draw a horizontal line");
    await running;

    expect(calledUrl).toContain("api.openai.com");
  });
});
