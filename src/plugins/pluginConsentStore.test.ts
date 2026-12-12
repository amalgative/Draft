import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see bridge/wired.test.ts
import { readFileSync, readdirSync } from "node:fs";

const load = vi.fn<() => Promise<string | null>>();
const save = vi.fn<(json: string) => Promise<void>>();
vi.mock("../ipc/commands", () => ({
  pluginConsentLoad: () => load(),
  pluginConsentSave: (json: string) => save(json),
}));

const {
  approvePlugin,
  consentState,
  onConsentChanged,
  revokeAllPlugins,
  revokePlugin,
  serializeConsent,
} = await import("./pluginConsent");
const { clearConsentPersistFailure, consentPersistFailed, startPluginConsent, writeConsentNow } =
  await import("./pluginConsentStore");

const A = "a".repeat(64);
const B = "b".repeat(64);
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  onConsentChanged(null);
  revokeAllPlugins();
  load.mockReset();
  save.mockReset();
  save.mockResolvedValue(undefined);
  clearConsentPersistFailure();
});

afterEach(() => {
  onConsentChanged(null);
});

describe("the approvals survive a launch", () => {
  it("takes what the file held", async () => {
    load.mockResolvedValue(`{"schema":1,"approved":{"demo":"${A}"}}`);
    expect(await startPluginConsent()).toBe(1);
    expect(consentState("demo", A)).toBe("approved");
  });

  it("a first run with no file grants nothing", async () => {
    load.mockResolvedValue(null);
    expect(await startPluginConsent()).toBe(0);
    expect(consentState("demo", A)).toBe("new");
  });

  /** ⚠ A file that cannot be READ is the same as one that cannot be parsed: nothing. */
  it("a read that REJECTS grants nothing and does not throw", async () => {
    load.mockRejectedValue(new Error("no such file"));
    await expect(startPluginConsent()).resolves.toBe(0);
    expect(consentState("demo", A)).toBe("new");
  });

  /** ⚠⚠ The reader must never destroy what it could not read. */
  it("a load does NOT write the file back", async () => {
    load.mockResolvedValue("{ not json");
    await startPluginConsent();
    await flush();
    expect(save).not.toHaveBeenCalled();
  });
});

describe("a change reaches the file", () => {
  beforeEach(async () => {
    load.mockResolvedValue(null);
    await startPluginConsent();
    save.mockClear();
  });

  it("approving writes the approvals", async () => {
    approvePlugin("demo", A);
    await flush();
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0]).toContain(A);
  });

  it("revoking writes too — a withdrawal that is not saved did not happen", async () => {
    approvePlugin("demo", A);
    await flush();
    save.mockClear();
    revokePlugin("demo");
    await flush();
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0]).not.toContain(A);
  });

  /**
   * ⚠ The write serialises at the moment of writing, so a second change cannot
   * be overtaken by a stale snapshot and put back an approval since revoked.
   */
  it("writes the state as it is when the write happens", async () => {
    approvePlugin("demo", A);
    approvePlugin("demo", B);
    await flush();
    for (const [json] of save.mock.calls) expect(json).toBe(serializeConsent());
  });

  /**
   * ⚠⚠ **TWO WRITES NEVER OVERLAP, and the LAST state is what lands.** A slow
   * first write finishing after a fast second one would leave the older table on
   * disk — an approval the drafter had already revoked, back at the next launch.
   */
  it("a slow write is not overtaken by the one behind it", async () => {
    const first: { release?: () => void } = {};
    let inFlight = 0;
    let overlapped = false;
    save.mockImplementation(async () => {
      inFlight++;
      if (inFlight > 1) overlapped = true;
      if (!first.release) {
        await new Promise<void>((r) => {
          first.release = r;
        });
      }
      inFlight--;
    });

    approvePlugin("demo", A);
    await flush();
    revokePlugin("demo");
    await flush();
    expect(save).toHaveBeenCalledTimes(1);

    first.release?.();
    await flush();
    await flush();

    expect(overlapped).toBe(false);
    expect(save).toHaveBeenCalledTimes(2);
    // ⚠ The REVOKE is what reached disk last, which is the whole point.
    expect(save.mock.calls[save.mock.calls.length - 1]?.[0]).not.toContain(A);
  });
});

describe("⚠⚠ a save that fails is REMEMBERED, because revoke is the unsafe direction", () => {
  beforeEach(async () => {
    load.mockResolvedValue(null);
    await startPluginConsent();
  });

  it("a rejected write is recorded rather than swallowed", async () => {
    save.mockRejectedValue(new Error("read-only config dir"));
    await writeConsentNow();
    expect(consentPersistFailed()).toBe(true);
  });

  it("a later write that succeeds clears it", async () => {
    save.mockRejectedValue(new Error("read-only config dir"));
    await writeConsentNow();
    save.mockResolvedValue(undefined);
    await writeConsentNow();
    expect(consentPersistFailed()).toBe(false);
  });

  it("nothing has failed on a clean run", async () => {
    approvePlugin("demo", A);
    await flush();
    expect(consentPersistFailed()).toBe(false);
  });
});

/**
 * ⚠⚠ **WHAT CALLS THIS?** `startBridge` was complete, correct, tested and had no
 * caller anywhere in `src/` — a feature that reported success while dialling
 * nothing. A consent table nobody loads is the same defect pointed at the
 * drafter's own decisions: **every approval would silently be forgotten, and the
 * only symptom is a prompt they thought they had answered.**
 */
describe("the approvals are loaded by the running app", () => {
  const SRC = decodeURIComponent(new URL("../", import.meta.url).pathname);

  function sources(dir: string, out: [string, string][] = []): [string, string][] {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = `${dir}${e.name}`;
      if (e.isDirectory()) sources(`${full}/`, out);
      else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) {
        out.push([full.slice(SRC.length), readFileSync(full, "utf8")]);
      }
    }
    return out;
  }

  /** ⚠ Prove the instrument: a scan that finds nothing must say WHY. */
  it("the scan can read the tree", () => {
    const all = sources(SRC);
    expect(all.length).toBeGreaterThan(100);
    expect(all.map(([p]) => p)).toContain("main.tsx");
  });

  it("⚠⚠ something outside plugins/ CALLS startPluginConsent", () => {
    const callers = sources(SRC)
      .filter(([p]) => !p.startsWith("plugins/"))
      .filter(([, text]) => text.includes("startPluginConsent("))
      .map(([p]) => p);
    expect(callers).not.toEqual([]);
  });
});
