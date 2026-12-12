import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
import { readFileSync } from "node:fs";
import { failureText, isEngineError } from "./failureText";
import { t } from "./i18n/t";
import { codeWithoutComments } from "./i18n/sourceScan";
import { errorText } from "./commands/errorText";
import { CommandSession } from "./commands/session";
import { Drawing } from "./engine/scene/drawing";
import type { CommandDef } from "./commands/types";
import { readTextFile } from "./ipc/commands";
import { keepWritten, newWritePath } from "./ipc/browserFiles";
import { renderFailure } from "./ui/common/plotHost";

/**
 * ⛔⛔ **AN ENGINE'S EXCEPTION NEVER REACHES A DRAFTER AS TEXT** (0.6.7).
 *
 * Found by the AppImage, 2026-10-20: *"Could not read …: Type error"* —
 * JavaScriptCore's whole message for a TextDecoder that refused a byte. The
 * read sentence was fixed then (`readFailure.ts`); this holds the REST: a
 * command that throws (`session.echo.commandFailed`), every refusal that
 * quotes `errorText`, and the sites outside `src/commands` that quoted a caught
 * error themselves. `failureText` is the one rule.
 */

const quiet = <T>(f: () => T): T => {
  const was = console.error;
  console.error = () => {};
  try {
    return f();
  } finally {
    console.error = was;
  }
};

describe("⛔ failureText: the engine's own exceptions are Draft's clause; everything else keeps its words", () => {
  it("each of the language's own error classes says `error.unexpected`, and the engine's text is LOGGED", () => {
    for (const err of [new TypeError("Type error"), new RangeError("Maximum call stack size exceeded"), new SyntaxError("JSON.parse: bad"), new ReferenceError("x is not defined"), new EvalError("e"), new URIError("u")]) {
      expect(isEngineError(err), err.name).toBe(true);
      const logged: unknown[] = [];
      const was = console.error;
      console.error = (...a: unknown[]) => logged.push(...a);
      try {
        expect(failureText(err), err.name).toBe(t("error.unexpected"));
      } finally {
        console.error = was;
      }
      expect(logged, `${err.name} was not logged`).toContain(err);
    }
  });

  it("⚠ a host's string, Draft's own Error and an empty-message Error keep what they say", () => {
    expect(failureText("No such file or directory (os error 2)")).toBe("No such file or directory (os error 2)");
    expect(failureText(new Error("already a sentence"))).toBe("already a sentence");
    expect(failureText(Object.assign(new Error(""), { name: "AbortError" }))).toBe("AbortError");
    // ⚠ A DOMException is the platform's, not the language's: kept.
    expect(isEngineError(new DOMException("The operation was aborted.", "AbortError"))).toBe(false);
  });

  it("errorText IS failureText — every `{error}` in src/commands follows the rule", () => {
    const err = new TypeError("Cannot read properties of undefined (reading 'x')");
    expect(quiet(() => errorText(err))).toBe(t("error.unexpected"));
  });
});

describe("⛔⛔ a command that throws an ENGINE exception says Draft's sentence", () => {
  const defOf = (run: CommandDef["run"]): CommandDef =>
    ({ id: "test.thrower", title: "Thrower", aliases: ["THROW"], category: "Draw", run }) as CommandDef;

  it("`session.echo.commandFailed` carries Draft's clause, never the engine's words", async () => {
    const said: { text: string; kind?: string }[] = [];
    const session = new CommandSession(new Drawing("d1", "Drawing1"), {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (text, kind) => said.push({ text, kind }),
    });
    await quiet(() =>
      session.run(
        defOf(async () => {
          // ⚠ A REAL engine fault, not one constructed by hand.
          const nothing = undefined as unknown as { x: number };
          void nothing.x;
        }),
      ),
    );
    const failed = said.filter((s) => s.kind === "error");
    expect(failed).toHaveLength(1);
    expect(failed[0]!.text).toContain(t("error.unexpected"));
    expect(failed[0]!.text).not.toMatch(/undefined|reading 'x'|TypeError|Type error/);
  });
});

describe("⛔ a caught error is never quoted raw outside `src/commands` either — the sweep, held", () => {
  /**
   * `String(err)`, and `err instanceof Error ? err.message : String(err)`, in
   * any source that is not a test. Each one LEFT is named with its reason:
   *
   * - `licensing/` — vendored; `licensingVendorDrift` holds it to its source.
   * - `plugins/` — the detail goes to a PLUGIN over its protocol, not to a
   *   drafter.
   * - `io/amdrSqlite.ts` — wraps the JSON engine's message into its own
   *   `Error("bad document json: …")`; the drafter-facing reads above it
   *   replace engine errors, but this wrapper is a plain `Error` and listed.
   * - `ipc/commands.ts` `revealProblem` — the Rust side's message, a string.
   * - `failureText.ts` — the rule itself.
   *
   * ⚠ `ui/common/` WAS on this list until 2026-10-20 (fix/085) and is held now.
   * It may import nothing outside itself, so neither file there calls
   * `failureText`: the chooser asks its host (`ChooserText.describeError`,
   * which Draft's `FileDialog` answers with `failureText`), and `renderFailure`
   * gives the language's own classes the host's sentence itself. Each keeps ONE
   * line that quotes a caught error — the chooser's default for a host that
   * supplies no describer, and `renderFailure`'s for an error that is not the
   * engine's — and those two lines, not the folder, are what is allowed below.
   * The behaviour is held by `ui/chooserErrorText.test.tsx`,
   * `ui/common/renderFailure.test.ts` and the agreement test after this one.
   */
  const LEFT = /^src\/(licensing\/|plugins\/)|^src\/io\/amdrSqlite\.ts$|^src\/failureText\.ts$/;
  const ALLOWED_LINES = [
    /const said = String\(error\);/,
    // `FileChooser.tsx`: the default for a host with no `describeError` — what it showed before.
    /return describe \? describe\(err\) : String\(err\);/,
    // `plotHost.ts` `renderFailure`: reached only AFTER the engine's classes took the fallback.
    /const message = error instanceof Error \? error\.message : typeof error === "string" \? error : "";/,
  ];
  const SOURCES: Record<string, string> = import.meta.glob("./**/*.{ts,tsx}", {
    query: "?raw",
    import: "default",
    eager: true,
  });

  it("every source is scanned, and only the named ones still quote a caught error", () => {
    const files = Object.entries(SOURCES)
      .map(([name, text]) => [name.replace(/^\.\//, "src/"), text] as const)
      .filter(([name]) => !/\.test\.tsx?$/.test(name) && !name.includes("/__fixtures__/"));
    expect(files.length, "the census read nothing").toBeGreaterThan(500);
    const offenders = files
      .filter(([name]) => !LEFT.test(name))
      .flatMap(([name, text]) =>
        codeWithoutComments(text)
          .split("\n")
          .map((line, i) => ({ line, at: `${name}:${i + 1}` }))
          .filter(({ line }) => /String\(\s*(err|error|e)\s*\)|\b(err|error|e) instanceof Error \? (err|error|e)\.message/.test(line))
          .filter(({ line }) => !ALLOWED_LINES.some((re) => re.test(line)))
          .map(({ at }) => at),
      );
    expect(offenders, "a caught error quoted raw — use failureText (or errorText in src/commands)").toEqual([]);
  });
});

describe("⛔ the plot surface's engine test IS failureText's — one rule, two copies, held agreeing", () => {
  /**
   * `renderFailure` lives in `ui/common`, which may import nothing outside
   * itself, so it names the language's six classes again rather than calling
   * `isEngineError`. Two lists of one rule drift; this holds them to one answer
   * over every shape a renderer can throw that carries a message.
   */
  it("renderFailure takes the fallback for exactly the errors isEngineError calls the engine's", () => {
    class HostTypeError extends TypeError {}
    class HostError extends Error {}
    const thrown: unknown[] = [
      new TypeError("t"),
      new RangeError("r"),
      new SyntaxError("s"),
      new ReferenceError("f"),
      new EvalError("e"),
      new URIError("u"),
      new HostTypeError("sub"),
      new Error("plain"),
      new HostError("host"),
      new DOMException("dom", "NotFoundError"),
      Object.assign(new Error("named"), { name: "TypeError" }),
      "a host string",
    ];
    for (const err of thrown) {
      const out = quiet(() => renderFailure(err, "FALLBACK"));
      const tookFallback = out.kind === "failed" && out.reason === "FALLBACK";
      expect(tookFallback, `${String(err)}: renderFailure and isEngineError disagree`).toBe(isEngineError(err));
    }
  });
});

describe("⛔ readTextFile reads a DXF by its own era, in the browser build as on the desktop", () => {
  const bytes = new Uint8Array(readFileSync(new URL("../fixtures/ezdxf-dimstyles.dxf", import.meta.url)));

  it("the R2000 cp1252 fixture comes back as text, its ± intact", async () => {
    const path = newWritePath("ezdxf-dimstyles.dxf");
    keepWritten(path, bytes);
    const text = await readTextFile(path);
    expect(text).toContain("±");
    expect(text).toContain("AC1015");
  });

  it("an R2018 DXF that is not UTF-8 is refused in a SENTENCE, not by the engine", async () => {
    const path = newWritePath("broken.dxf");
    const head = new TextEncoder().encode("0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1032\n0\nENDSEC\n999\n");
    keepWritten(path, new Uint8Array([...head, 0xb1, 0x0a]));
    await expect(readTextFile(path)).rejects.toThrow(t("fileImport.refuse.dxfNotUtf8", { path }));
  });

  it("⚠ a file that is not a DXF still reads as strict UTF-8, as it did", async () => {
    const path = newWritePath("notes.svg");
    keepWritten(path, new Uint8Array([0x3c, 0xb1, 0x3e]));
    await expect(readTextFile(path)).rejects.toThrow();
  });
});
