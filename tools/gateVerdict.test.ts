import { describe, expect, it } from "vitest";
import { GATE_EXIT, REQUIRED_STEPS, gateExitCode, gateHeadline, verdictRefusal } from "./gateVerdict.mjs";

/**
 * The two decisions a gate verdict drives: the gate's EXIT CODE, and whether
 * `release.mjs` may cut on it. Pure functions; the wiring into the two scripts
 * is pinned end to end by `gate.checks.test.ts` and `release.checks.test.ts`.
 */

describe("the gate's exit code", () => {
  it("PASS and complete exits 0", () => {
    expect(gateExitCode({ ok: true, complete: true })).toBe(GATE_EXIT.PASS);
    expect(GATE_EXIT.PASS).toBe(0);
  });

  /** ⛔⛔ The 2026-10-06 defect: INCOMPLETE printed a pass and exited 0. */
  it("⛔⛔ INCOMPLETE exits NON-ZERO, and not with the FAIL code", () => {
    const code = gateExitCode({ ok: true, complete: false });
    expect(code).not.toBe(0);
    expect(code).toBe(GATE_EXIT.INCOMPLETE);
    expect(code).not.toBe(GATE_EXIT.FAIL);
  });

  it("⚠ --allow-incomplete is the ONLY way an incomplete run exits 0", () => {
    expect(gateExitCode({ ok: true, complete: false }, { allowIncomplete: true })).toBe(0);
    expect(gateExitCode({ ok: true, complete: false }, {})).not.toBe(0);
  });

  it("⛔ --allow-incomplete never turns a FAILURE into a pass", () => {
    expect(gateExitCode({ ok: false, complete: false }, { allowIncomplete: true })).toBe(GATE_EXIT.FAIL);
    expect(gateExitCode({ ok: false, complete: true }, { allowIncomplete: true })).toBe(GATE_EXIT.FAIL);
  });

  it("the headline cannot say PASS over an incomplete run unless it was asked to accept one", () => {
    expect(gateHeadline({ ok: true, complete: true })).toBe("PASS");
    expect(gateHeadline({ ok: true, complete: false })).toMatch(/^INCOMPLETE — NOT A PASS/);
    expect(gateHeadline({ ok: true, complete: false }, { allowIncomplete: true })).toMatch(/^PASS \(INCOMPLETE/);
    expect(gateHeadline({ ok: false, complete: false })).toBe("FAIL");
  });
});

const HEAD = "0123456789abcdef0123456789abcdef01234567";
const T0 = Date.parse("2026-10-06T12:00:00Z");

const good = (over: Record<string, unknown> = {}) => ({
  commit: HEAD,
  started: "2026-10-06T12:00:01Z",
  ok: true,
  complete: true,
  dirty: false,
  dirtyPaths: [],
  steps: Object.fromEntries(REQUIRED_STEPS.map((s) => [s, "ok"])),
  ...over,
});

describe("verdictRefusal — may a release be cut on this verdict?", () => {
  const expectFor = { head: HEAD, notBefore: T0 };

  it("⚠ CONTROL — a fresh, complete, passing verdict for HEAD is accepted", () => {
    expect(verdictRefusal(good(), expectFor)).toBeNull();
  });

  it("⛔ a MISSING verdict is refused", () => {
    expect(verdictRefusal(null, expectFor)).toContain("no gate-verdict.json");
    expect(verdictRefusal(undefined, expectFor)).toContain("no gate-verdict.json");
  });

  it("⛔ a verdict for ANOTHER commit is refused", () => {
    const why = verdictRefusal(good({ commit: "feedfacefeedfacefeedfacefeedfacefeedface" }), expectFor);
    expect(why).toContain("feedface");
    expect(why).toContain("another tree");
  });

  it("⛔ a verdict with no commit is refused, and so is a caller with no HEAD", () => {
    expect(verdictRefusal(good({ commit: "" }), expectFor)).toContain("another tree");
    expect(verdictRefusal(good(), { head: "", notBefore: T0 })).toContain("another tree");
  });

  it("⛔ an EARLIER run of the same commit is refused — it is not this release's gate", () => {
    expect(verdictRefusal(good({ started: "2026-10-06T11:59:59Z" }), expectFor)).toContain("earlier gate");
    expect(verdictRefusal(good({ started: undefined }), expectFor)).toContain("earlier gate");
  });

  it("⛔ a FAILED verdict is refused and names the failing step", () => {
    const steps = { ...good().steps, rust: "exit 101" };
    const why = verdictRefusal(good({ ok: false, steps }), expectFor);
    expect(why).toContain("FAILED");
    expect(why).toContain("rust (exit 101)");
  });

  it("⛔ an INCOMPLETE verdict is refused and names what never ran", () => {
    const { rust: _r, notices: _n, ...steps } = good().steps as Record<string, string>;
    const why = verdictRefusal(good({ complete: false, steps }), expectFor);
    expect(why).toContain("INCOMPLETE");
    expect(why).toContain("rust, notices");
  });

  it("⛔ a verdict CLAIMING complete with a required step absent is refused anyway", () => {
    const { webkit: _w, ...steps } = good().steps as Record<string, string>;
    expect(verdictRefusal(good({ steps }), expectFor)).toContain("webkit");
  });

  it("⛔ complete:false is refused even when every step reads ok", () => {
    expect(verdictRefusal(good({ complete: false }), expectFor)).toContain("INCOMPLETE");
  });

  it("⛔ a gate run over somebody else's uncommitted change is refused", () => {
    const why = verdictRefusal(good({ dirty: true, dirtyPaths: ["surface.json", "src/peer.ts"] }), {
      ...expectFor,
      allowDirty: ["surface.json"],
    });
    expect(why).toContain("src/peer.ts");
    expect(why).not.toContain("surface.json");
  });

  it("⚠ CONTROL — dirty only with what the release itself wrote is accepted", () => {
    expect(
      verdictRefusal(good({ dirty: true, dirtyPaths: ["surface.json"] }), { ...expectFor, allowDirty: ["surface.json"] }),
    ).toBeNull();
  });

  it("⛔ dirty with no list of paths is refused — it cannot be judged", () => {
    expect(verdictRefusal(good({ dirty: true, dirtyPaths: undefined }), expectFor)).toContain("did not record");
  });
});
