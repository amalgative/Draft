import { describe, expect, it } from "vitest";
import "./registry";
import { registry } from "./registryCore";
import {
  COMMAND_EFFECTS,
  EFFECT_OVERRIDE_IDS,
  RESTRICTED_COMMAND_IDS,
  commandEffect,
  commandEffectOf,
  isAiProposableEffect,
  isCommandEffectClassified,
} from "./commandEffect";
import { listCommands } from "../bridge/discovery";
import type { CommandDef } from "./types";

describe("CommandEffect classification", () => {
  it("classifies every registered command with no unknown fallthrough", () => {
    const all = registry.all();
    expect(all.length).toBeGreaterThanOrEqual(511);

    const unclassified = all.filter((def) => !isCommandEffectClassified(def)).map((d) => d.id);
    expect(unclassified).toEqual([]);

    const counts: Record<string, number> = {
      read: 0,
      view: 0,
      drawing: 0,
      confirm: 0,
      restricted: 0,
    };
    for (const def of all) {
      const eff = commandEffect(def);
      expect(COMMAND_EFFECTS).toContain(eff);
      counts[eff] = (counts[eff] ?? 0) + 1;
    }

    expect(counts.restricted).toBe(6);
    expect(counts.read).toBe(27);
    expect(counts.view).toBe(55);
    expect(counts.drawing).toBe(288);
    expect(counts.confirm).toBe(142);
    expect(counts.read + counts.view + counts.drawing + counts.confirm).toBe(all.length - 6);
  });

  it("contains no stale or duplicate command IDs across override sets", () => {
    const seen = new Map<string, string>();
    for (const [effect, set] of Object.entries(EFFECT_OVERRIDE_IDS)) {
      for (const id of set) {
        expect(registry.get(id), `stale override id ${id} in ${effect}`).toBeDefined();
        expect(seen.has(id), `duplicate override id ${id} in ${effect} and ${seen.get(id)}`).toBe(
          false,
        );
        seen.set(id, effect);
      }
    }
  });

  it("enforces exact security boundaries as restricted", () => {
    const expected = [
      "settings.aikey",
      "settings.aiaccess",
      "settings.mcpbridge",
      "settings.plugins",
      "settings.assistant",
      "file.quit",
    ];
    expect([...RESTRICTED_COMMAND_IDS].sort()).toEqual([...expected].sort());
    for (const id of expected) {
      expect(commandEffectOf(id), id).toBe("restricted");
      expect(isAiProposableEffect(commandEffectOf(id)), id).toBe(false);
    }
  });

  it("classifies drawing-scoped settings commands as drawing", () => {
    for (const id of ["settings.units", "settings.elev", "settings.limits", "view.ucs"]) {
      expect(commandEffectOf(id), id).toBe("drawing");
    }
  });

  it("fails closed to restricted for unknown command IDs and respects explicit def.effect", () => {
    expect(commandEffectOf("no.such.command")).toBe("restricted");
    const fake: CommandDef = {
      id: "custom.unknown",
      title: "Fake",
      aliases: [],
      async run() {},
    };
    expect(commandEffect(fake)).toBe("restricted");
    expect(commandEffect({ ...fake, effect: "read" })).toBe("read");
  });

  it("exposes effect on MCP bridge listCommands() and survives JSON round-trip", () => {
    const list = listCommands();
    expect(list.length).toBe(registry.all().length);
    for (const item of list) {
      expect(COMMAND_EFFECTS).toContain(item.effect);
      expect(item.effect).toBe(commandEffectOf(item.id));
    }
    expect(JSON.parse(JSON.stringify(list))).toEqual(list);
  });
});
