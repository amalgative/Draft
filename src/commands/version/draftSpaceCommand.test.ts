import { afterEach, describe, expect, it, vi } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { VersionLog } from "../../engine/version/versionLog";
import * as ipcCommands from "../../ipc/commands";
import * as draftSocketMod from "../../net/draftSocket";
import { DRAFT_TRUNK } from "../../net/draftTransport";
import type { CommandContext, StringRequest, StringResult } from "../types";
import { draftSpaceCommand, currentDraftSpace, resetDraftSpace } from "./draftSpaceCommand";
import { currentShare, endShare } from "./shareCommands";

function makeCtx(answers: StringResult[]): {
  ctx: CommandContext;
  echoes: string[];
} {
  const queue = [...answers];
  const echoes: string[] = [];
  const drawing = new Drawing("dwg-local", "Plan A");
  const versions = new VersionLog();
  const ctx = {
    drawing,
    versions,
    getString: async (_req: StringRequest): Promise<StringResult> => {
      return queue.shift() ?? { kind: "cancelled" };
    },
    echo: (text: string) => {
      echoes.push(text);
    },
  } as unknown as CommandContext;
  return { ctx, echoes };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  endShare();
  resetDraftSpace();
});

describe("draftSpaceCommand", () => {
  it("creates and joins a Draft Space, opens a drawing room, pushes a checkpoint, and handles asset blobs", async () => {
    const capturedUrls: string[] = [];
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      capturedUrls.push(url);
      if (url === "https://space.example.com/auth/config") {
        return jsonResponse({
          mode: "off",
          emailEnabled: false,
          oidcEnabled: false,
          allowedDomains: [],
          sessionTtlHours: 720,
          legacyJoinAllowed: true,
        });
      }
      if (url === "https://space.example.com/draft-spaces" && init?.method === "POST") {
        return jsonResponse({ spaceId: "dr-space01", code: "JOIN-123", hostKey: "hk-1" });
      }
      if (url === "https://space.example.com/draft-spaces/join") {
        return jsonResponse({
          spaceId: "dr-space01",
          title: "Bridge Rehab",
          state: "open",
          role: "host",
          mode: "invite",
          ticket: "tkt_host",
          drawings: [],
          assets: [],
        });
      }
      if (url === "https://space.example.com/draft-spaces/dr-space01") {
        return jsonResponse({
          spaceId: "dr-space01",
          title: "Bridge Rehab",
          state: "open",
          role: "host",
          mode: "invite",
          openRole: "view",
          drawings: [
            {
              spaceId: "dr-space01",
              drawingId: "dwg-001",
              name: "Main Plan",
              roomId: "doc:dr-space01/dwg-001",
              createdBy: "drafter",
              createdAt: 100,
            },
          ],
          assets: [
            {
              spaceId: "dr-space01",
              assetId: "ast-001",
              name: "survey.pdf",
              contentType: "application/pdf",
              sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
              bytes: 3,
              uploadedBy: "drafter",
              uploadedAt: 101,
            },
          ],
        });
      }
      if (url === "https://space.example.com/draft-spaces/dr-space01/drawings") {
        return jsonResponse({
          spaceId: "dr-space01",
          drawingId: "dwg-001",
          name: "Main Plan",
          roomId: "doc:dr-space01/dwg-001",
          createdBy: "drafter",
          createdAt: 100,
        });
      }
      if (url === "https://space.example.com/draft-spaces/dr-space01/drawings/dwg-001/checkpoint") {
        return jsonResponse({
          spaceId: "dr-space01",
          drawingId: "dwg-001",
          roomId: "doc:dr-space01/dwg-001",
          branch: DRAFT_TRUNK,
          seq: 0,
          createdAt: 200,
          createdBy: "drafter",
        });
      }
      if (url === "https://space.example.com/draft-spaces/dr-space01/assets") {
        return jsonResponse({
          spaceId: "dr-space01",
          assetId: "ast-001",
          name: "survey.pdf",
          contentType: "application/octet-stream",
          sha256: "00",
          bytes: 3,
          uploadedBy: "drafter",
          uploadedAt: 101,
        });
      }
      if (url === "https://space.example.com/draft-spaces/dr-space01/assets/ast-001") {
        return new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: { etag: '"sha-1"', "content-type": "application/pdf" },
        });
      }
      return jsonResponse({ error: "unexpected" }, 404);
    });

    const socketSpy = vi
      .spyOn(draftSocketMod, "openDraftSocket")
      .mockReturnValue({ close: vi.fn() });

    const { ctx: createCtx, echoes: createEchoes } = makeCtx([
      { kind: "keyword", keyword: "Create" },
      { kind: "string", value: "https://space.example.com" },
      { kind: "string", value: "Bridge Rehab" },
      { kind: "keyword", keyword: "Invite" },
      { kind: "string", value: "drafter" },
    ]);
    await draftSpaceCommand.run(createCtx);
    expect(currentDraftSpace()?.spaceId).toBe("dr-space01");
    expect(createEchoes[0]).toContain("JOIN-123");

    const { ctx: openCtx } = makeCtx([
      { kind: "keyword", keyword: "Open" },
      { kind: "string", value: "Main Plan" },
    ]);
    await draftSpaceCommand.run(openCtx);
    expect(socketSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "wss://space.example.com",
        room: "doc:dr-space01/dwg-001",
        token: "tkt_host",
      }),
    );
    expect(currentShare()?.space?.drawingId).toBe("dwg-001");

    const { ctx: cpCtx } = makeCtx([
      { kind: "keyword", keyword: "Checkpoint" },
      { kind: "keyword", keyword: "Push" },
    ]);
    await draftSpaceCommand.run(cpCtx);
    expect(capturedUrls).toContain(
      "https://space.example.com/draft-spaces/dr-space01/drawings/dwg-001/checkpoint",
    );

    vi.spyOn(ipcCommands, "pickFileToRead").mockResolvedValue("/tmp/survey.pdf");
    vi.spyOn(ipcCommands, "readFileBytes").mockResolvedValue(new Uint8Array([1, 2, 3]));
    const { ctx: upCtx } = makeCtx([{ kind: "keyword", keyword: "UploadAsset" }]);
    await draftSpaceCommand.run(upCtx);

    vi.spyOn(ipcCommands, "pickSaveAs").mockResolvedValue("/tmp/out.pdf");
    const writeBytesSpy = vi.spyOn(ipcCommands, "writeFileBytes").mockResolvedValue(undefined);
    const { ctx: downCtx } = makeCtx([
      { kind: "keyword", keyword: "DownloadAsset" },
      { kind: "string", value: "ast-001" },
    ]);
    await draftSpaceCommand.run(downCtx);
    expect(writeBytesSpy).toHaveBeenCalledWith("/tmp/out.pdf", new Uint8Array([1, 2, 3]));

    const { ctx: leaveCtx } = makeCtx([{ kind: "keyword", keyword: "Leave" }]);
    await draftSpaceCommand.run(leaveCtx);
    expect(currentDraftSpace()).toBeNull();
    expect(currentShare()).toBeNull();
    expect(fetchMock).toHaveBeenCalled();
  });
});
