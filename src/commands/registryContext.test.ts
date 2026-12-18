import { afterEach, describe, expect, it } from "vitest";
import { registry } from "./registryCore";
import type { CommandDef } from "./types";

const noopRun = async () => {};

const makeCmd = (overrides: Partial<CommandDef> & { id: string; title: string; aliases: string[] }): CommandDef => ({
  run: noopRun,
  ...overrides,
});

afterEach(() => {
  registry.unregisterPrefix("testctx.");
  registry.setActiveContext({ docKind: "amdr", mode: "drafting" });
});

describe("CommandRegistry context-scoped alias resolution & search", () => {
  it("resolves and ranks shared aliases according to active docKind & workspaceMode", () => {
    registry.register(
      makeCmd({
        id: "testctx.cadgrid",
        title: "Cad Grid",
        aliases: ["ctxgrid"],
        docKinds: ["amdr", "amsys"],
      }),
    );
    registry.register(
      makeCmd({
        id: "testctx.bimgrid",
        title: "Aaa Bim Grid", // Alphabetically earlier, so tie-breaker alone would pick this if tier didn't win.
        aliases: ["ctxgrid"],
        docKinds: ["ambd"],
      }),
    );

    registry.setActiveContext({ docKind: "amdr", mode: "drafting" });
    expect(registry.resolve("ctxgrid")?.id).toBe("testctx.cadgrid");
    expect(registry.search("ctxgrid")[0]?.id).toBe("testctx.cadgrid");
    expect(registry.search("ctxgrid").some((c) => c.id === "testctx.bimgrid")).toBe(false);

    registry.setActiveContext({ docKind: "ambd", mode: "bim" });
    expect(registry.resolve("ctxgrid")?.id).toBe("testctx.bimgrid");
    expect(registry.search("ctxgrid")[0]?.id).toBe("testctx.bimgrid");
    expect(registry.search("ctxgrid").some((c) => c.id === "testctx.cadgrid")).toBe(false);
  });

  it("prefers scoped command over unscoped command even when registered earlier", () => {
    registry.register(
      makeCmd({
        id: "testctx.scopedBim",
        title: "Zzz Scoped",
        aliases: ["ctxpub"],
        docKinds: ["ambd"],
      }),
    );
    registry.register(
      makeCmd({
        id: "testctx.unscopedPlot",
        title: "Aaa Unscoped",
        aliases: ["ctxpub"],
      }),
    );

    registry.setActiveContext({ docKind: "amdr", mode: "drafting" });
    expect(registry.resolve("ctxpub")?.id).toBe("testctx.unscopedPlot");
    expect(registry.search("ctxpub")[0]?.id).toBe("testctx.unscopedPlot");

    registry.setActiveContext({ docKind: "ambd", mode: "bim" });
    expect(registry.resolve("ctxpub")?.id).toBe("testctx.scopedBim");
    expect(registry.search("ctxpub")[0]?.id).toBe("testctx.scopedBim");
  });

  it("cleans up aliases in unregisterPrefix without affecting other scoped owners", () => {
    registry.register(
      makeCmd({
        id: "testctx.one",
        title: "One",
        aliases: ["ctxshared"],
        docKinds: ["amdr"],
      }),
    );
    registry.register(
      makeCmd({
        id: "testctx.two.bim",
        title: "Two",
        aliases: ["ctxshared"],
        docKinds: ["ambd"],
      }),
    );

    registry.unregisterPrefix("testctx.two.");
    registry.setActiveContext({ docKind: "amdr", mode: "drafting" });
    expect(registry.resolve("ctxshared")?.id).toBe("testctx.one");
    registry.setActiveContext({ docKind: "ambd", mode: "bim" });
    expect(registry.resolve("ctxshared")).toBeUndefined();
  });
});
