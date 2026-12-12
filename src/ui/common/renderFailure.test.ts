import { describe, expect, it, vi } from "vitest";
import { renderFailure } from "./plotHost";

/**
 * The `reason`, with the union narrowed.
 *
 * ⚠⚠ **`PageRender` is a union and `reason` lives only on the `failed` arm** —
 * so `renderFailure(x, y).reason` is a TYPE ERROR, and the first version of this
 * file was full of them while **vitest reported 5 passed**. Vitest transpiles;
 * it does not typecheck. `npm test` runs `tsc --noEmit` first and that is the
 * only reason it was caught. **A green test run is not a green build.**
 */
const reasonOf = (thrown: unknown, fallback: string): string => {
  const out = renderFailure(thrown, fallback);
  expect(out.kind, "renderFailure must always produce the failed state").toBe("failed");
  return out.kind === "failed" ? out.reason : "";
};

/**
 * ⚠⚠ **THE SENTENCE A THROWN ERROR BECOMES — and it had no test at all.**
 *
 * `PlotPreviewSurface` calls this when the host's page renderer throws, and puts
 * `reason` straight onto the canvas. Until 2026-08-28 the function ended
 * `|| "The preview could not be drawn."` — **a portable module inventing an
 * English sentence**, which is the one thing `ui/common` is defined by not
 * doing. It is a required parameter now, supplied from `PlotText`.
 *
 * ⚠⚠ **Nothing in this repository could have found that string.**
 * `jsxTextChildren` and `literalRenderedAttrs` both read `.tsx` and both exclude
 * the `plotDrift`-gated files; `plotHost.ts` is a gated `.ts`. It was found by
 * SWEEPING the folder to check a handoff heading that claimed there was no
 * English left in it — `tools/ui-common-english.mjs` is that sweep, kept.
 *
 * ⚠ The fallback path is the ONLY reason the parameter exists, and it is the
 * path a normal run never takes: an `Error` almost always carries a message. So
 * it is exactly the shape that ships untested and is read in the wrong language
 * by the one drafter whose renderer threw something odd.
 */
describe("⚠ renderFailure says what went wrong, in the host's words", () => {
  it("prefers the error's OWN message — the usual path, and it is the host's", () => {
    expect(renderFailure(new Error("Sheet 3 is not a page"), "FALLBACK")).toEqual({
      kind: "failed",
      reason: "Sheet 3 is not a page",
    });
  });

  it("takes a thrown STRING as the message — hosts throw those", () => {
    expect(reasonOf("no renderer installed", "FALLBACK")).toBe("no renderer installed");
  });

  /**
   * ⚠⚠⚠ **THIS TEST WAS WRITTEN ASSERTING THE OPPOSITE, AND THE CODE WAS THEN
   * CHANGED TO MATCH IT.** Both halves are worth keeping.
   *
   * The first draft expected a thrown `{}` and a thrown `null` to reach the
   * fallback. Under the original code they did not — it ended `: String(error)`,
   * and `String({})` is `"[object Object]"` while `String(null)` is `"null"`,
   * **both truthy**, so the `||` could never fire. Exactly two shapes reached
   * it: an `Error` with an empty message, and a thrown empty string.
   *
   * ⚠ That was recorded as a FINDING rather than fixed, because it is a
   * behaviour question for this dialog rather than a translation one — the
   * drafter was shown **`[object Object]`** on the plot canvas, under a comment
   * in `PlotPreviewSurface` promising the state "says what went wrong".
   * **Ruled on 2026-08-28: the sentence wins.** `[object Object]` carries
   * no information either, and the sentence at least translates.
   *
   * ⚠⚠ **The test found it; the reading had not.** The function had no test at
   * all, and writing one corrected an assumption I had already written down as
   * fact in a handoff.
   */
  it("⛔ falls back on ANY throw that carries no message of its own", () => {
    expect(reasonOf(new Error(""), "FALLBACK")).toBe("FALLBACK");
    expect(reasonOf("", "FALLBACK")).toBe("FALLBACK");
    // ⚠ These four used to reach the canvas as "[object Object]", "null",
    // "undefined" and "0". They are the ruling.
    expect(reasonOf({}, "FALLBACK")).toBe("FALLBACK");
    expect(reasonOf(null, "FALLBACK")).toBe("FALLBACK");
    expect(reasonOf(undefined, "FALLBACK")).toBe("FALLBACK");
    expect(reasonOf(0, "FALLBACK")).toBe("FALLBACK");
  });

  it("⛔ and no default stringification can reach a drafter at all", () => {
    // The rule as a property rather than four examples.
    for (const thrown of [{}, [], null, undefined, 0, false, new Date(0)]) {
      expect(reasonOf(thrown, "FALLBACK"), `${typeof thrown} leaked`).toBe("FALLBACK");
    }
  });

  it("⛔ never returns an EMPTY reason — the dialog would render a blank state", () => {
    for (const thrown of [new Error(""), {}, null, undefined, "", 0]) {
      expect(reasonOf(thrown, "FALLBACK"), `${String(thrown)} produced nothing`).not.toBe(
        "",
      );
    }
  });
});

/**
 * ⛔⛔ **AN ENGINE'S EXCEPTION IS NOT A MESSAGE EITHER** (2026-10-20).
 *
 * A `TypeError` HAS a message, so the rule above let it through — and the
 * message is the JavaScript engine's: *"Type error"* in WebKitGTK, a sentence
 * about `undefined` in V8, English whatever the drafter reads. It now takes the
 * host's sentence like any throw with nothing to say, and the engine's text
 * goes to the console, where a report can still name the fault.
 */
describe("⛔ renderFailure: the engine's own exceptions take the host's sentence", () => {
  const quietly = <T>(f: (log: unknown[]) => T): T => {
    const log: unknown[] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => {
      log.push(...a);
    });
    try {
      return f(log);
    } finally {
      spy.mockRestore();
    }
  };

  it("each of the language's six classes says the FALLBACK, and is logged", () => {
    const engine = [
      new TypeError("Type error"),
      new RangeError("Maximum call stack size exceeded"),
      new SyntaxError("JSON.parse: bad"),
      new ReferenceError("x is not defined"),
      new EvalError("e"),
      new URIError("u"),
    ];
    for (const err of engine) {
      quietly((log) => {
        expect(reasonOf(err, "FALLBACK"), err.name).toBe("FALLBACK");
        expect(log, `${err.name} was not logged`).toContain(err);
      });
    }
  });

  it("⚠ a host's own Error, a thrown string and a DOMException keep their words, unlogged", () => {
    quietly((log) => {
      expect(reasonOf(new Error("Sheet 3 is not a page"), "FALLBACK")).toBe("Sheet 3 is not a page");
      expect(reasonOf("no renderer installed", "FALLBACK")).toBe("no renderer installed");
      expect(reasonOf(new DOMException("The page is gone.", "NotFoundError"), "FALLBACK")).toBe("The page is gone.");
      expect(log).toEqual([]);
    });
  });
});
