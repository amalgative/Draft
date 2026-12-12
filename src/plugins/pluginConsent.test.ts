import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  approvePlugin,
  consentState,
  forgetLoaded,
  loadConsent,
  loadedHash,
  noteLoaded,
  pluginApprovals,
  pluginMayRead,
  revokeAllPlugins,
  revokePlugin,
  serializeConsent,
  sourceHash,
} from "./pluginConsent";

const A = "a".repeat(64);
const B = "b".repeat(64);

beforeEach(() => {
  revokeAllPlugins();
  forgetLoaded("demo");
  forgetLoaded("other");
});

describe("what Draft knows about a plugin's standing", () => {
  it("a plugin nobody approved is NEW", () => {
    expect(consentState("demo", A)).toBe("new");
  });

  it("the same bytes it was approved against are APPROVED", () => {
    approvePlugin("demo", A);
    expect(consentState("demo", A)).toBe("approved");
  });

  /**
   * ⚠⚠ The member the whole type exists for. A boolean gate would answer
   * `false` here and every caller would then say "a new plugin wants access",
   * which is false about the drafter's own history.
   */
  it("DIFFERENT bytes under an approved id are CHANGED, not new", () => {
    approvePlugin("demo", A);
    expect(consentState("demo", B)).toBe("changed");
  });

  it("an approval is per plugin — one does not answer for another", () => {
    approvePlugin("demo", A);
    expect(consentState("other", A)).toBe("new");
  });
});

describe("approving", () => {
  /** ⚠ The shape that would approve every unhashable plugin at once. */
  it("REFUSES an empty hash and records nothing", () => {
    expect(approvePlugin("demo", "")).toBe(false);
    expect(pluginApprovals()).toEqual([]);
  });

  it("refuses an empty plugin id", () => {
    expect(approvePlugin("", A)).toBe(false);
    expect(pluginApprovals()).toEqual([]);
  });

  it("a second approval REPLACES the first rather than accumulating", () => {
    approvePlugin("demo", A);
    approvePlugin("demo", B);
    expect(pluginApprovals().map((p) => p.hash)).toEqual([B]);
    expect(consentState("demo", A)).toBe("changed");
  });

  it("revoking takes it back", () => {
    approvePlugin("demo", A);
    revokePlugin("demo");
    expect(consentState("demo", A)).toBe("new");
  });
});

describe("may this running plugin read", () => {
  it("NOT LOADED is no, however approved", () => {
    approvePlugin("demo", A);
    expect(pluginMayRead("demo")).toBe(false);
  });

  it("loaded and unapproved is no", () => {
    noteLoaded("demo", A);
    expect(pluginMayRead("demo")).toBe(false);
  });

  /** ⚠ The one the hash exists for: approved code replaced by other code. */
  it("loaded from DIFFERENT source than was approved is no", () => {
    approvePlugin("demo", A);
    noteLoaded("demo", B);
    expect(pluginMayRead("demo")).toBe(false);
    expect(consentState("demo", B)).toBe("changed");
  });

  it("loaded from the approved source is yes", () => {
    approvePlugin("demo", A);
    noteLoaded("demo", A);
    expect(pluginMayRead("demo")).toBe(true);
  });

  it("stopping a plugin does NOT revoke it", () => {
    approvePlugin("demo", A);
    noteLoaded("demo", A);
    forgetLoaded("demo");
    expect(pluginMayRead("demo")).toBe(false);
    expect(loadedHash("demo")).toBeNull();
    expect(consentState("demo", A)).toBe("approved");
  });
});

describe("what AIACCESS is shown", () => {
  it("lists an approval whose plugin is not running, so it can be revoked", () => {
    approvePlugin("demo", A);
    expect(pluginApprovals()).toEqual([{ pluginId: "demo", hash: A, loaded: false }]);
  });

  it("marks the one that is running", () => {
    approvePlugin("demo", A);
    noteLoaded("demo", A);
    expect(pluginApprovals()[0]?.loaded).toBe(true);
  });

  /** ⚠ Running OTHER bytes is not "loaded" for this approval — it is the stale row. */
  it("does not mark a row whose plugin is running from different source", () => {
    approvePlugin("demo", A);
    noteLoaded("demo", B);
    expect(pluginApprovals()[0]?.loaded).toBe(false);
  });
});

describe("the persisted store", () => {
  it("round-trips through the file", () => {
    approvePlugin("demo", A);
    approvePlugin("other", B);
    const json = serializeConsent();
    revokeAllPlugins();
    expect(loadConsent(json)).toBe(2);
    expect(consentState("demo", A)).toBe("approved");
    expect(consentState("other", B)).toBe("approved");
  });

  it("does not write the loaded hashes — those are a fact about this launch", () => {
    approvePlugin("demo", A);
    noteLoaded("other", B);
    expect(serializeConsent()).not.toContain("other");
  });

  for (const [name, bad] of [
    ["absent", null],
    ["not JSON", "{"],
    ["an array", "[]"],
    ["a bare number", "7"],
    ["missing its approved table", '{"schema":1}'],
    ["an approved ARRAY", '{"schema":1,"approved":[]}'],
  ] as const) {
    it(`grants nothing and does not throw when the file is ${name}`, () => {
      approvePlugin("demo", A);
      expect(loadConsent(bad)).toBe(0);
      expect(consentState("demo", A)).toBe("new");
    });
  }

  /** ⚠⚠ The hand-edited shape that would approve every unhashable plugin. */
  it("refuses a row with an EMPTY hash", () => {
    expect(loadConsent('{"schema":1,"approved":{"demo":""}}')).toBe(0);
    expect(pluginApprovals()).toEqual([]);
  });

  it("refuses a row whose hash is not a string", () => {
    expect(loadConsent('{"schema":1,"approved":{"demo":true}}')).toBe(0);
    expect(pluginApprovals()).toEqual([]);
  });

  /** ⚠ Discarding the good row would silently revoke a decision the drafter made. */
  it("keeps a good row beside a malformed one", () => {
    expect(loadConsent(`{"schema":1,"approved":{"demo":"${A}","bad":null}}`)).toBe(1);
    expect(consentState("demo", A)).toBe("approved");
  });

  it("a load REPLACES what was held rather than merging into it", () => {
    approvePlugin("other", B);
    loadConsent(`{"schema":1,"approved":{"demo":"${A}"}}`);
    expect(pluginApprovals().map((p) => p.pluginId)).toEqual(["demo"]);
  });
});

describe("hashing the source", () => {
  it("matches the published SHA-256 vector", async () => {
    expect(await sourceHash("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("a one-character edit changes it", async () => {
    expect(await sourceHash("abc")).not.toBe(await sourceHash("abd"));
  });

  it("is lowercase hex, 64 characters, and pads a leading zero byte", async () => {
    const h = await sourceHash("");
    expect(h).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  });

  /**
   * ⚠⚠ The fail-closed path. If this ever answers a string on a platform
   * without SubtleCrypto, an unhashable plugin becomes an approvable one.
   */
  it("answers NULL where SubtleCrypto is missing, so approval cannot proceed", async () => {
    vi.stubGlobal("crypto", {});
    try {
      const h = await sourceHash("abc");
      expect(h).toBeNull();
      expect(approvePlugin("demo", h ?? "")).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
