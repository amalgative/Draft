import { describe, expect, it } from "vitest";
import {
  createDraftSpace,
  createDraftSpaceDrawing,
  deleteDraftSpace,
  fetchDraftSpaceAsset,
  getDraftCheckpoint,
  getDraftSpace,
  inviteToDraftSpace,
  joinDraftSpace,
  listDraftSpaceInvites,
  putDraftCheckpoint,
  removeDraftSpaceInvite,
  sha256Hex,
  uploadDraftSpaceAsset,
  uploadDraftSpaceAssetResumable,
  type CachedDraftAsset,
} from "./draftSpacesClient";
import { ServerHttpError, type FetchLike } from "./serverAuth";

function jsonRes(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("draftSpacesClient", () => {
  it("handles Draft Space lifecycle, invites, drawings, VCOMPACT checkpoints, and ETag 304 XREF assets", async () => {
    const assetBytes = new TextEncoder().encode("0\nSECTION\n2\nHEADER\n0\nENDSEC\n0\nEOF\n");
    const expectedHash = await sha256Hex(assetBytes);
    const seenRequests: { url: string; method?: string; inm?: string | null }[] = [];

    const fetchMock: FetchLike = async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      seenRequests.push({
        url,
        method: init?.method,
        inm: headers.get("if-none-match"),
      });

      if (url.endsWith("/draft-spaces") && init?.method === "POST") {
        return jsonRes(201, { spaceId: "dr-aaaaaaaaaaaaaaaa", code: "JOIN-1234", hostKey: "hk-1" });
      }
      if (url.endsWith("/draft-spaces/join")) {
        return jsonRes(200, {
          spaceId: "dr-aaaaaaaaaaaaaaaa",
          title: "Bridge Framing",
          state: "open",
          role: "host",
          mode: "open",
          ticket: "tkt-host",
          drawings: [],
          assets: [],
        });
      }
      if (url.endsWith("/draft-spaces/dr-aaaaaaaaaaaaaaaa") && init?.method === "GET") {
        return jsonRes(200, {
          spaceId: "dr-aaaaaaaaaaaaaaaa",
          title: "Bridge Framing",
          state: "open",
          role: "host",
          mode: "open",
          openRole: "edit",
          drawings: [],
          assets: [],
        });
      }
      if (url.endsWith("/drawings") && init?.method === "POST") {
        return jsonRes(201, {
          spaceId: "dr-aaaaaaaaaaaaaaaa",
          drawingId: "dwg-bbbbbbbbbbbb",
          name: "Pier.amdr",
          roomId: "doc:dr-aaaaaaaaaaaaaaaa/dwg-bbbbbbbbbbbb",
          createdBy: "ada@firm.example",
          createdAt: 1000,
        });
      }
      if (url.endsWith("/invites") && init?.method === "GET") {
        return jsonRes(200, {
          mode: "open",
          openRole: "edit",
          invites: [{ email: "bo@firm.example", role: "edit" }],
        });
      }
      if (url.endsWith("/invites") && init?.method === "POST") {
        return jsonRes(200, { email: "bo@firm.example", role: "edit" });
      }
      if (url.endsWith("/invites/remove") && init?.method === "POST") {
        return jsonRes(200, { removed: "bo@firm.example" });
      }
      if (url.includes("/checkpoint") && init?.method === "PUT") {
        return jsonRes(200, {
          spaceId: "dr-aaaaaaaaaaaaaaaa",
          drawingId: "dwg-bbbbbbbbbbbb",
          roomId: "doc:dr-aaaaaaaaaaaaaaaa/dwg-bbbbbbbbbbbb",
          branch: "main",
          seq: 5,
          createdAt: 2000,
          createdBy: "ada@firm.example",
        });
      }
      if (url.includes("/checkpoint") && init?.method === "GET") {
        return jsonRes(200, {
          checkpoint: {
            branch: "main",
            seq: 5,
            createdAt: 2000,
            createdBy: "ada@firm.example",
            snapshot: { entities: [] },
          },
          tailDeltas: 2,
        });
      }
      if (url.includes("/assets?") && init?.method === "PUT") {
        expect(url).toContain(`sha256=${expectedHash}`);
        return jsonRes(201, {
          spaceId: "dr-aaaaaaaaaaaaaaaa",
          assetId: "ast-cccccccccccc",
          name: "titleblock.dxf",
          contentType: "application/dxf",
          sha256: expectedHash,
          bytes: assetBytes.length,
          uploadedBy: "ada@firm.example",
          uploadedAt: 3000,
        });
      }
      if (url.endsWith("/assets/ast-cccccccccccc") && init?.method === "GET") {
        const etag = `"${expectedHash}"`;
        if (headers.get("if-none-match") === etag) {
          return new Response(null, { status: 304, headers: { etag } });
        }
        return new Response(assetBytes, {
          status: 200,
          headers: { etag, "content-type": "application/dxf" },
        });
      }
      if (url.endsWith("/delete")) {
        return jsonRes(200, { deleted: true });
      }
      return jsonRes(404, { reason: "unexpected route" });
    };

    const created = await createDraftSpace(
      "http://localhost:8080",
      { title: "Bridge Framing", identity: "ada@firm.example", hostCode: "HOST" },
      { fetchFn: fetchMock },
    );
    expect(created.spaceId).toBe("dr-aaaaaaaaaaaaaaaa");

    const joined = await joinDraftSpace(
      "http://localhost:8080",
      { code: created.code, identity: "ada@firm.example", hostKey: created.hostKey },
      { fetchFn: fetchMock },
    );
    expect(joined.ticket).toBe("tkt-host");

    const summary = await getDraftSpace("http://localhost:8080", created.spaceId, joined.ticket, {
      fetchFn: fetchMock,
    });
    expect(summary.title).toBe("Bridge Framing");

    const dwg = await createDraftSpaceDrawing(
      "http://localhost:8080",
      created.spaceId,
      joined.ticket,
      "Pier.amdr",
      { fetchFn: fetchMock },
    );
    expect(dwg.roomId).toBe("doc:dr-aaaaaaaaaaaaaaaa/dwg-bbbbbbbbbbbb");

    expect(
      (
        await inviteToDraftSpace(
          "http://localhost:8080",
          created.spaceId,
          joined.ticket,
          { email: "bo@firm.example", role: "edit" },
          { fetchFn: fetchMock },
        )
      ).role,
    ).toBe("edit");
    expect((await listDraftSpaceInvites("http://localhost:8080", created.spaceId, joined.ticket, { fetchFn: fetchMock })).invites).toHaveLength(1);
    expect((await removeDraftSpaceInvite("http://localhost:8080", created.spaceId, joined.ticket, "bo@firm.example", { fetchFn: fetchMock })).removed).toBe("bo@firm.example");

    const cpPut = await putDraftCheckpoint(
      "http://localhost:8080",
      created.spaceId,
      dwg.drawingId,
      joined.ticket,
      { branch: "main", seq: 5, snapshot: { entities: [] } },
      { fetchFn: fetchMock },
    );
    expect(cpPut.seq).toBe(5);
    const cpGet = await getDraftCheckpoint(
      "http://localhost:8080",
      created.spaceId,
      dwg.drawingId,
      joined.ticket,
      "main",
      { fetchFn: fetchMock },
    );
    expect(cpGet?.tailDeltas).toBe(2);

    const uploaded = await uploadDraftSpaceAsset(
      "http://localhost:8080",
      created.spaceId,
      joined.ticket,
      { name: "titleblock.dxf", bytes: assetBytes, contentType: "application/dxf" },
      { fetchFn: fetchMock },
    );
    expect(uploaded.sha256).toBe(expectedHash);

    const cache = new Map<string, CachedDraftAsset>();
    const firstFetch = await fetchDraftSpaceAsset(
      "http://localhost:8080",
      created.spaceId,
      uploaded.assetId,
      joined.ticket,
      cache,
      { fetchFn: fetchMock },
    );
    expect(firstFetch.fromCache).toBe(false);
    expect(firstFetch.bytes).toEqual(assetBytes);

    const secondFetch = await fetchDraftSpaceAsset(
      "http://localhost:8080",
      created.spaceId,
      uploaded.assetId,
      joined.ticket,
      cache,
      { fetchFn: fetchMock },
    );
    expect(secondFetch.fromCache).toBe(true);
    expect(secondFetch.bytes).toEqual(assetBytes);
    expect(seenRequests[seenRequests.length - 1]?.inm).toBe(`"${expectedHash}"`);

    expect((await deleteDraftSpace("http://localhost:8080", created.spaceId, joined.ticket, { fetchFn: fetchMock })).deleted).toBe(true);
  });

  it("follows 302/307 presigned redirects without forwarding auth header on asset GET", async () => {
    const payload = new Uint8Array([9, 8, 7, 6]);
    const calls: { url: string; auth: string | null }[] = [];
    const redirectFetch: FetchLike = async (input, init) => {
      const url = String(input);
      const authHeader = new Headers(init?.headers).get("authorization");
      calls.push({ url, auth: authHeader });
      if (url.includes("/draft-spaces/sp1/assets/as1")) {
        return new Response(null, {
          status: 307,
          headers: { location: "https://cdn.example/presigned/as1?sig=ok" },
        });
      }
      return new Response(payload, {
        status: 200,
        headers: { "content-type": "application/octet-stream", etag: '"r1"' },
      });
    };

    const res = await fetchDraftSpaceAsset("http://localhost:8080", "sp1", "as1", "tk", undefined, {
      fetchFn: redirectFetch,
    });
    expect(res.bytes).toEqual(payload);
    expect(res.etag).toBe('"r1"');
    expect(calls).toEqual([
      { url: "http://localhost:8080/draft-spaces/sp1/assets/as1", auth: "Bearer tk" },
      { url: "https://cdn.example/presigned/as1?sig=ok", auth: null },
    ]);
  });

  it("uploads multi-chunk Draft Space assets with 409 expectedOffset recovery", async () => {
    const payload = new Uint8Array(10);
    for (let i = 0; i < payload.length; i++) payload[i] = i + 1;
    const expectedHash = await sha256Hex(payload);
    let serverBuf = new Uint8Array(0);
    let injectedConflict = false;
    const progress: number[] = [];

    const mockFetch: FetchLike = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.endsWith("/uploads") && method === "POST") {
        const body = JSON.parse(String(init?.body)) as { sha256: string; totalBytes: number; target: string };
        expect(body.target).toBe("draft-asset");
        expect(body.sha256).toBe(expectedHash);
        expect(body.totalBytes).toBe(10);
        return jsonRes(201, { uploadId: "upl-1", chunkSize: 4, maxChunkBytes: 8, offset: 0 });
      }
      if (url.endsWith("/uploads/upl-1") && method === "PATCH") {
        const offset = Number(new Headers(init?.headers).get("x-upload-offset"));
        if (offset === 4 && !injectedConflict) {
          injectedConflict = true;
          serverBuf = payload.slice(0, 6);
          return jsonRes(409, { reason: "offset_mismatch", expectedOffset: 6 });
        }
        expect(offset).toBe(serverBuf.byteLength);
        const chunk = new Uint8Array(init?.body as ArrayBuffer);
        const merged = new Uint8Array(serverBuf.byteLength + chunk.byteLength);
        merged.set(serverBuf);
        merged.set(chunk, serverBuf.byteLength);
        serverBuf = merged;
        return jsonRes(200, { uploadId: "upl-1", offset: serverBuf.byteLength, totalBytes: 10 });
      }
      if (url.endsWith("/uploads/upl-1/commit") && method === "POST") {
        expect(serverBuf).toEqual(payload);
        return jsonRes(201, {
          spaceId: "sp1",
          assetId: "as-resumable",
          name: "site.dxf",
          contentType: "application/dxf",
          sha256: expectedHash,
          bytes: 10,
          uploadedBy: "ada",
          uploadedAt: 1,
        });
      }
      return jsonRes(404, { reason: "unexpected" });
    };

    const asset = await uploadDraftSpaceAssetResumable(
      "http://localhost:8080",
      "sp1",
      "tk",
      { name: "site.dxf", bytes: payload, contentType: "application/dxf" },
      { fetchFn: mockFetch, onProgress: (p) => progress.push(p.uploadedBytes) },
    );
    expect(asset.assetId).toBe("as-resumable");
    expect(injectedConflict).toBe(true);
    expect(progress).toEqual([4, 10]);
  });

  it("surfaces 413 quota errors without falling back, and falls back to PUT on 404 in auto mode", async () => {
    const payload = new Uint8Array([1, 2, 3, 4, 5]);
    const quotaFetch: FetchLike = async (input) => {
      if (String(input).endsWith("/uploads")) {
        return jsonRes(413, { reason: "storage quota exceeded (AMED_MAX_STORAGE_MB)" });
      }
      throw new Error("should not fall back to PUT on 413");
    };
    await expect(
      uploadDraftSpaceAsset(
        "http://localhost:8080",
        "sp1",
        "tk",
        { name: "big.bin", bytes: payload },
        { fetchFn: quotaFetch, chunkThresholdBytes: 2 },
      ),
    ).rejects.toMatchObject({ status: 413, name: "ServerHttpError" });

    let sawLegacyPut = false;
    const oldServerFetch: FetchLike = async (input, init) => {
      const url = String(input);
      if (url.endsWith("/uploads")) return jsonRes(404, { reason: "not found" });
      if (url.includes("/draft-spaces/sp1/assets?") && init?.method === "PUT") {
        sawLegacyPut = true;
        return jsonRes(201, {
          spaceId: "sp1",
          assetId: "as-legacy",
          name: "big.bin",
          contentType: "application/octet-stream",
          sha256: await sha256Hex(payload),
          bytes: 5,
          uploadedBy: "ada",
          uploadedAt: 1,
        });
      }
      return jsonRes(500, { reason: "unexpected" });
    };
    const fallback = await uploadDraftSpaceAsset(
      "http://localhost:8080",
      "sp1",
      "tk",
      { name: "big.bin", bytes: payload },
      { fetchFn: oldServerFetch, chunkThresholdBytes: 2 },
    );
    expect(sawLegacyPut).toBe(true);
    expect(fallback.assetId).toBe("as-legacy");
  });

  it("aborts resumable upload cleanly and sends DELETE /uploads/:id", async () => {
    const ac = new AbortController();
    let deleted = false;
    const payload = new Uint8Array(8);
    const mockFetch: FetchLike = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.endsWith("/uploads") && method === "POST") {
        return jsonRes(201, { uploadId: "upl-abort", chunkSize: 4, offset: 0 });
      }
      if (url.endsWith("/uploads/upl-abort") && method === "PATCH") {
        ac.abort();
        return jsonRes(200, { uploadId: "upl-abort", offset: 4, totalBytes: 8 });
      }
      if (url.endsWith("/uploads/upl-abort") && method === "DELETE") {
        deleted = true;
        return jsonRes(200, { deleted: true });
      }
      return jsonRes(500, { reason: "unexpected" });
    };
    await expect(
      uploadDraftSpaceAssetResumable(
        "http://localhost:8080",
        "sp1",
        "tk",
        { name: "cancel.bin", bytes: payload },
        { fetchFn: mockFetch, signal: ac.signal },
      ),
    ).rejects.toSatisfy((e: unknown) => e instanceof Error && e.name === "AbortError" && !(e instanceof ServerHttpError));
    expect(deleted).toBe(true);
  });
});
