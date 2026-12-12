import { afterEach, describe, expect, it, vi } from "vitest";
import { openPublishListFile, publishCommand, usePublishIo } from "./publishCommand";
import { t } from "../../i18n/t";
import { plotCommand } from "./plotCommand";
import { registry } from "../registry";
import { bus } from "../../ipc/bus";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { serialize } from "../../io/amdr";
import { PUBLISH_LIST_FORMAT, PUBLISH_LIST_VERSION, writePublishList } from "../../io/publishList";
import type { PublishIo } from "./publish";
import type { CommandContext } from "../types";

/**
 * PUBLISH is its OWN command (decided 2026-10-06), and no longer PLOT's alias.
 *
 * ⚠ Two routes, PLOT's reason for each: the WINDOW when the shell is up, and a
 * typed list path when it is not — a macro or a headless run would hang on a
 * window nothing can type into.
 */
const files = new Map<string, string>();
vi.mock("../../ipc/commands", async (original) => ({
  ...(await original<typeof import("../../ipc/commands")>()),
  readTextFile: async (path: string) => {
    const text = files.get(path);
    if (text === undefined) throw new Error("no such file");
    return text;
  },
}));

function ctxFor(answers: string[]) {
  const echoes: { text: string; kind?: string }[] = [];
  const refusals: string[] = [];
  return {
    echoes,
    refusals,
    ctx: {
      drawing: new Drawing("d", "D"),
      echo: (text: string, kind?: string) => echoes.push({ text, kind }),
      refuse: (why: string) => refusals.push(why),
      getString: async () => {
        const next = answers.shift();
        return next === undefined ? { kind: "cancelled" as const } : { kind: "string" as const, value: next };
      },
    } as unknown as CommandContext,
  };
}

afterEach(() => {
  usePublishIo(null);
  files.clear();
});

describe("PUBLISH, the command", () => {
  it("is its own command and PLOT no longer answers to `publish`", () => {
    expect(publishCommand.aliases).toContain("publish");
    expect(plotCommand.aliases).not.toContain("publish");
    expect(registry.search("publish")[0]!.id).toBe("layout.publish");
  });

  it("opens the WINDOW when the shell is listening", async () => {
    let opened = 0;
    const off = bus.on("publish:open", () => void opened++);
    try {
      const { ctx } = ctxFor([]);
      await publishCommand.run(ctx);
      expect(opened).toBe(1);
    } finally {
      off();
    }
  });

  it("with no window, publishes a typed list file and names what it could not reach", async () => {
    const d = new Drawing("plans", "plans");
    const sheet = d.addLayout("A-101", { width: 12, height: 9 }, "layout:A-101");
    d.setActiveSpace(sheet.id);
    d.add(makeLine(d.nextId(), pt(1, 1), pt(5, 5), d.activeLayer));
    files.set(
      "/jobs/issue.amdpub",
      writePublishList(
        {
          name: "Issue",
          entries: [
            { drawing: "/jobs/plans.amdr", sheetId: "layout:A-101", sheet: "A-101", enabled: true },
            { drawing: "/jobs/gone.amdr", sheetId: "x", sheet: "S-1", enabled: true },
          ],
          settings: { kind: "each" },
          output: { kind: "pdf", pdf: "combined" },
        },
        "/jobs/issue.amdpub",
      ),
    );
    const wrote: string[] = [];
    const io: PublishIo = {
      readDrawing: async (p) => (p === "/jobs/plans.amdr" ? JSON.stringify(serialize(d)) : null),
      openDrawing: async () => null,
      writeFile: async (p) => void wrote.push(p),
      stagingPath: async (n) => n,
      spool: async () => ({ ok: true, message: "" }),
      canSpool: () => true,
      printInBrowser: async () => "dialog",
      reloadReferences: async () => [],
      now: () => new Date(2026, 9, 6),
    };
    usePublishIo(io);
    const { ctx, echoes } = ctxFor(["/jobs/issue.amdpub"]);
    await publishCommand.run(ctx);
    expect(wrote).toEqual(["/jobs/Issue.pdf"]);
    const missed = echoes.filter((e) => e.kind === "error").map((e) => e.text);
    expect(missed.some((m) => m.includes("S-1") && m.includes("/jobs/gone.amdr"))).toBe(true);
    expect(echoes[echoes.length - 1]!.text).toContain("Published 1 sheet");
  });

  it("refuses a list file it cannot read, by path", async () => {
    const { ctx, refusals } = ctxFor(["/jobs/none.amdpub"]);
    await publishCommand.run(ctx);
    expect(refusals[0]).toContain("/jobs/none.amdpub");
  });
});

/**
 * ⛔ **A list refusal is ONE sentence naming the file ONCE, with no validator
 * text** (DRIVE nd1). The window said *"Could not read the list X: X is not a
 * publish list: format: Invalid literal value, expected
 * "amalgative-draft-publish-list""* — its read-or-parse `catch` wrapped the
 * parser's own refusal. Both doors now read through `openPublishListFile`, so
 * these hold for the window as well as the command line.
 */
describe("⛔ a publish list that cannot be used is refused in one sentence", () => {
  const PATH = "/jobs/odd.amdpub";
  const count = (hay: string, needle: string) => hay.split(needle).length - 1;

  async function refusalFor(text: string | undefined): Promise<string> {
    if (text !== undefined) files.set(PATH, text);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const opened = await openPublishListFile(PATH);
      expect("refusal" in opened, "the file was accepted").toBe(true);
      return (opened as { refusal: string }).refusal;
    } finally {
      warn.mockRestore();
    }
  }

  it("⛔ another program's JSON: the catalogue sentence, the path once, no schema words", async () => {
    const said = await refusalFor(JSON.stringify({ format: "something-else", version: 1 }));
    expect(said).toBe(t("publish.refuse.notAList", { path: PATH }));
    expect(count(said, PATH)).toBe(1);
    expect(said).not.toMatch(/Invalid|literal|expected|format:/);
  });

  it("⚠ not JSON at all: the same sentence, not the parser's", async () => {
    const said = await refusalFor("this is not json {");
    expect(said).toBe(t("publish.refuse.notAList", { path: PATH }));
  });

  it("⚠ a list from a newer version names the file once", async () => {
    const said = await refusalFor(
      JSON.stringify({ format: PUBLISH_LIST_FORMAT, version: PUBLISH_LIST_VERSION + 1 }),
    );
    expect(said).toBe(
      t("publish.refuse.newerList", { path: PATH, saved: PUBLISH_LIST_VERSION + 1, supported: PUBLISH_LIST_VERSION }),
    );
    expect(count(said, PATH)).toBe(1);
  });

  it("⚠ a file that cannot be read names it once, with the platform's words", async () => {
    const said = await refusalFor(undefined);
    expect(said).toBe(t("publish.refuse.cannotReadList", { path: PATH, error: "no such file" }));
    expect(count(said, PATH)).toBe(1);
  });

  it("⚠ the raw reason goes to the console", async () => {
    files.set(PATH, JSON.stringify({ format: "something-else", version: 1 }));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await openPublishListFile(PATH);
      expect(warn).toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it("⚠ and the command line refuses with that same sentence", async () => {
    files.set(PATH, JSON.stringify({ format: "something-else", version: 1 }));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { ctx, refusals } = ctxFor([PATH]);
    try {
      await publishCommand.run(ctx);
    } finally {
      warn.mockRestore();
    }
    expect(refusals).toEqual([t("publish.refuse.notAList", { path: PATH })]);
  });
});
