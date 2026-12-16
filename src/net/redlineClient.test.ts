import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildRedlineHandoffUrls,
  createPlanroomShare,
  ensurePlanroomFolder,
  fetchHuddleDocumentPdf,
  fetchPlanroomFilePdf,
  joinPlanroom,
  publishPdfToPlanroom,
  sanitizeHuddleDocId,
  uploadPdfToHuddle,
} from "./redlineClient";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("redlineClient", () => {
  it("joins a planroom and normalizes wss:// server URLs to https://", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        planroomId: "pr_1",
        ticket: "tkt_1",
        role: "editor",
        title: "Permit Review",
        state: "active",
      }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const joined = await joinPlanroom("wss://sync.example.com/", { code: "AB12-CD34", identity: "Reviewer" });
    expect(joined.planroomId).toBe("pr_1");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://sync.example.com/planrooms/join",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("creates nested folders sequentially and ignores 409 already-exists", async () => {
    const calls: string[] = [];
    globalThis.fetch = vi.fn(async (url, init) => {
      calls.push(`${init?.method} ${url}`);
      if (String(url).endsWith("/folders") && calls.length === 1) return jsonResponse({ error: "exists" }, 409);
      return jsonResponse({ ok: true }, 201);
    }) as unknown as typeof fetch;

    const clean = await ensurePlanroomFolder("http://localhost:8080", "pr_1", "tkt_1", "Arch\\Issued/");
    expect(clean).toBe("Arch/Issued");
    expect(calls).toHaveLength(2);
  });

  it("uploads a new PDF when no file matches folder + name", async () => {
    const seen: string[] = [];
    globalThis.fetch = vi.fn(async (url, init) => {
      seen.push(`${init?.method} ${url}`);
      if (init?.method === "POST" && String(url).endsWith("/folders")) return jsonResponse({ ok: true }, 201);
      if (init?.method === "GET" && String(url).endsWith("/planrooms/pr_1")) {
        return jsonResponse({ planroomId: "pr_1", folders: ["Issued"], files: [] });
      }
      if (init?.method === "PUT" && String(url).includes("/planrooms/pr_1/files?")) {
        return jsonResponse({ fileId: "f_10", version: 1 }, 201);
      }
      return jsonResponse({}, 404);
    }) as unknown as typeof fetch;

    const out = await publishPdfToPlanroom("http://localhost:8080", {
      planroomId: "pr_1",
      ticket: "tkt_1",
      folder: "Issued",
      name: "A-101.pdf",
      pdfBytes: new Uint8Array([37, 80, 68, 70]),
    });
    expect(out).toEqual({
      fileId: "f_10",
      folder: "Issued",
      name: "A-101.pdf",
      version: 1,
      unchanged: false,
      action: "upload",
    });
    expect(seen.some((s) => s.includes("/files?folder=Issued&name=A-101.pdf"))).toBe(true);
  });

  it("checks out and checks in when a PDF already exists in the folder (including unchanged)", async () => {
    const seen: string[] = [];
    globalThis.fetch = vi.fn(async (url, init) => {
      seen.push(`${init?.method} ${url}`);
      if (init?.method === "GET" && String(url).endsWith("/planrooms/pr_1")) {
        return jsonResponse({
          planroomId: "pr_1",
          folders: [],
          files: [{ fileId: "f_existing", folder: "", name: "A-101.pdf", currentVersion: 2 }],
        });
      }
      if (init?.method === "POST" && String(url).endsWith("/files/f_existing/checkout")) {
        return jsonResponse({ checkedOut: true });
      }
      if (init?.method === "PUT" && String(url).includes("/files/f_existing/checkin?")) {
        return jsonResponse({ version: 2, unchanged: true });
      }
      return jsonResponse({}, 404);
    }) as unknown as typeof fetch;

    const out = await publishPdfToPlanroom("http://localhost:8080", {
      planroomId: "pr_1",
      ticket: "tkt_1",
      name: "a-101.pdf",
      pdfBytes: new Uint8Array([1, 2, 3]),
    });
    expect(out).toEqual({
      fileId: "f_existing",
      folder: "",
      name: "A-101.pdf",
      version: 2,
      unchanged: true,
      action: "checkin",
    });
    expect(seen.some((s) => s.endsWith("/checkout"))).toBe(true);
    expect(seen.some((s) => s.includes("/checkin?"))).toBe(true);
  });

  it("creates share links, uploads to huddle, downloads PDFs, and builds handoff URLs", async () => {
    globalThis.fetch = vi.fn(async (url, init) => {
      if (init?.method === "POST" && String(url).endsWith("/shares")) {
        return jsonResponse({ token: "sh_abc" }, 201);
      }
      if (init?.method === "PUT" && String(url).includes("/huddles/hud_1/documents/")) {
        return jsonResponse({ docId: "A-101", name: "A-101.pdf", bytes: 4 }, 201);
      }
      if (init?.method === "GET" && String(url).includes("/pdf")) {
        return new Response(new Uint8Array([9, 8, 7]), { status: 200, headers: { ETag: '"h1"' } });
      }
      return jsonResponse({}, 404);
    }) as unknown as typeof fetch;

    const share = await createPlanroomShare("http://localhost:8080", "pr_1", "tkt_1", { fileId: "f_1" });
    expect(share.shareUrl).toBe("http://localhost:8080/s/sh_abc");

    expect(sanitizeHuddleDocId("Sheet A/101 #1")).toBe("Sheet-A-101-1");
    const hUp = await uploadPdfToHuddle("http://localhost:8080", {
      huddleId: "hud_1",
      ticket: "tkt_h",
      docId: "Sheet A/101",
      name: "A-101.pdf",
      pdfBytes: new Uint8Array([1, 2, 3, 4]),
      pages: 2,
    });
    expect(hUp.docId).toBe("A-101");

    const prPdf = await fetchPlanroomFilePdf("http://localhost:8080", "pr_1", "tkt_1", "f_1");
    expect(Array.from(prPdf.bytes)).toEqual([9, 8, 7]);
    expect(prPdf.etag).toBe('"h1"');

    const hPdf = await fetchHuddleDocumentPdf("http://localhost:8080", "hud_1", "tkt_h", "A-101");
    expect(Array.from(hPdf.bytes)).toEqual([9, 8, 7]);

    const urls = buildRedlineHandoffUrls("ws://localhost:8080", {
      kind: "planroom",
      code: "PR-1234",
      fileId: "f_1",
    });
    expect(urls.desktopUrl).toContain("amalgative-redline://planroom?");
    expect(urls.desktopUrl).toContain("code=PR-1234");
    expect(urls.webUrl).toContain("http://localhost:8080/planroom?");
  });
});
