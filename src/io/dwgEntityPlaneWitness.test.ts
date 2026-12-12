import { expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see dwgLayerInk.test.ts
import { existsSync, readFileSync } from "node:fs";
import { importDwg } from "./dwgImport";
import { importDxf } from "./dxfImport";
import type { EntityId } from "../engine/scene/entity";
import { corpusPath, realName, withPrivate } from "../testing/privateFixtures";

/**
 * ⛔⛔ **A TRIPWIRE, not coverage — §16.1's ENTITY PLANE is parsed by the DWG
 * reader and thrown away, and no drawing in this corpus can show it.**
 *
 * `extrusion` is read on ten DWG record types and `elevation` on six, and
 * `dwgImport` carries neither onto the entity. `dxfImport` carries both, through
 * `planeOf` and `elevationOf`. **So a drawing whose geometry sits on a rotated
 * UCS imports correctly from a DXF and FLAT from its DWG twin** — silently, with
 * every coordinate in the wrong plane and nothing about the result saying so.
 *
 * ⚠⚠ **THE FIELDS PARSE. That is measured, not assumed.** Across `basement.dwg`,
 * `6200-004 GUEST ROOM.dwg` and `Amalagtive_template.dwt` — AC1024 and AC1032 —
 * `extrusion` reads exactly `(0, 0, 1)` on **13,279** entities and `elevation`
 * exactly `0` on **3,717**, with no anomaly. *A misparse produces garbage, not
 * `(0, 0, 1)` thirteen thousand times.*
 *
 * ⛔ **And that is precisely why it is not wired.** Every entity in every file
 * here is flat, on BOTH sides — so wiring it would be provably inert on
 * everything we have, and the corpus **could show it does no harm and could not
 * show it does any good.** The one case the field exists for is the one case
 * nothing here exercises. *A change with no witness is how a plausible-and-wrong
 * reader gets written*, which is the same reasoning that keeps `on` hardcoded
 * and `dwgAttributeEntity` untouched.
 *
 * ## What this file is FOR
 *
 * It pins the ABSENCE. **The day a drawing with a non-world plane or a non-zero
 * elevation enters the corpus, this fails** — and the failure says that the
 * moment to wire the field has arrived and that the parse is already measured.
 *
 * ⚠ It asserts BOTH sides, and the DXF side is the load-bearing one: the DXF
 * reader already carries these fields, so **a rotated drawing shows up there
 * first**. A version asserting only the DWG side would stay green forever — the
 * DWG path cannot produce a normal at all, so its zero is a fact about the code
 * and not about the corpus. *Asserting the side that cannot fail is how a
 * tripwire becomes decoration.*
 */

const CORPUS = corpusPath();
const PAIRS = [
  ["basement", "basement.dwg", "basement_v1.dxf"],
  ["GUEST ROOM", realName("6200-004 GUEST ROOM.dwg"), realName("6200-004 GUEST ROOM.dxf")],
  ["template", "Amalagtive_template.dwt", "Amalagtive_template.dxf"],
] as const;
const has = (...f: string[]) => f.every((x) => existsSync(x));

let n = 0;
const id = () => `pw${++n}` as EntityId;

/** ⚠ Model space is not the drawing — blocks and layouts hold most of it. */
function everywhere(r: unknown): Record<string, unknown>[] {
  const x = r as {
    entities?: unknown[];
    blocks?: { entities?: unknown[] }[];
    layouts?: { entities?: unknown[] }[];
  } | null;
  return [
    ...(x?.entities ?? []),
    ...(x?.blocks ?? []).flatMap((b) => b.entities ?? []),
    ...(x?.layouts ?? []).flatMap((l) => l.entities ?? []),
  ] as Record<string, unknown>[];
}

it("⚠⚠ the corpus is a PAIR — half of it present is a rename, not an absence", () => {
  if (!existsSync(CORPUS)) return;
  for (const [, d, x] of PAIRS) expect(existsSync(CORPUS + d), d).toBe(existsSync(CORPUS + x));
});

withPrivate([CORPUS]).describe(
  "⛔⛔ §16.1's entity plane — the DWG reader drops it, and nothing here can tell",
  { timeout: 300_000 },
  () => {
    for (const [label, dwg, dxf] of PAIRS) {
      withPrivate([CORPUS + dwg, CORPUS + dxf]).describe(label, () => {
        const load = () => ({
          a: everywhere(importDwg(readFileSync(CORPUS + dwg) as Uint8Array, id)),
          b: everywhere(importDxf(readFileSync(CORPUS + dxf, "utf8") as string, id)),
        });

        /**
         * ⛔⛔ **A SECOND TRIPWIRE, FOR A GAP THE FIRST ONE CANNOT SEE.**
         *
         * `dwgLineEntity` drops each endpoint's Z and says so, justifying no
         * §13.2 channel with *"nothing in `basement.dwg` has a non-zero Z"*.
         * **That is a measured absence, and a measured absence decays silently**
         * — so it is re-measured here on every run instead of believed.
         *
         * ⛔ **A line's endpoint Z is neither `extrusion` nor `elevation`**, so
         * the tripwire below cannot see it: a LINE from (0,0,0) to (10,10,5)
         * sits on the world plane at zero elevation and still loses its Z. *The
         * one gap whose reasoning was impeccable was the one with nothing
         * watching it.*
         *
         * ⚠ Read from the DXF's GROUP CODES rather than through `importDxf`,
         * because that reader drops Z too — asking it would be asking the
         * question of something that cannot answer. Measured 2026-09-10:
         * **8,094 LINEs across three drawings, none raised.**
         */
        it("⛔ no LINE in the twin has a raised endpoint — the day one does, wire the Z", () => {
          const text = readFileSync(CORPUS + dxf, "utf8") as string;
          const rows = text.split("\n");
          let lines = 0;
          let raised = 0;
          let current: string | null = null;
          let z: Record<string, number> = {};
          for (let i = 0; i + 1 < rows.length; i += 2) {
            const code = rows[i]!.trim();
            const value = rows[i + 1]!.trim();
            if (code === "0") {
              if (current === "LINE") {
                lines++;
                if (Math.abs(z["30"] ?? 0) > 1e-9 || Math.abs(z["31"] ?? 0) > 1e-9) raised++;
              }
              current = value;
              z = {};
            } else if (current === "LINE" && (code === "30" || code === "31")) {
              const n = Number(value);
              if (Number.isFinite(n)) z[code] = n;
            }
          }
          // ⚠ The vacuity guard: a scan that found no LINE at all would report
          // zero raised ones and pass while measuring nothing.
          expect(lines, `${dxf} yielded no LINE — the group-code scan is broken`).toBeGreaterThan(100);
          expect(
            raised,
            "a drawing with a raised LINE has entered the corpus — `dwgLineEntity` drops the Z of " +
              "each endpoint and reports nothing, on the grounds that no drawing needed it. One does " +
              "now, and §13.2's `approximated` channel is where it goes.",
          ).toBe(0);
        });

        /**
         * ⛔⛔ **THE TRIPWIRE.** A non-world normal or a non-zero elevation on
         * the DXF side means the corpus has finally gained the witness this gap
         * needs — and that the DWG twin of that same drawing is importing flat.
         */
        it("⛔ the DXF twin still carries no plane — the day it does, wire the DWG path", () => {
          const { b } = load();
          const rotated = b.filter((e) => e.normal !== undefined);
          const raised = b.filter((e) => e.elevation !== undefined && e.elevation !== 0);
          expect(
            { rotated: rotated.length, raised: raised.length },
            "a drawing with a non-world plane has entered the corpus — `dwgImport` drops `extrusion` " +
              "and `elevation`, so its DWG twin is importing FLAT. The fields already parse: see the " +
              "note at `dwgEntityColour`'s call site for the measurement.",
          ).toEqual({ rotated: 0, raised: 0 });
        });

        /**
         * ⚠⚠ **THE CONTROL, and without it the case above passes on an importer
         * that stopped producing entities.** The counts are named so a reader
         * that silently reads nothing fails HERE rather than looking flat.
         */
        it("⚠⚠ and both sides really did produce a drawing", () => {
          const { a, b } = load();
          expect(a.length, "the DWG produced no entities").toBeGreaterThan(1000);
          expect(a.length, "the two readers disagree about how much is in the drawing").toBe(b.length);
        });
      });
    }

    /**
     * ⛔ **The DWG side is asserted separately and is NOT evidence about the
     * corpus.** `dwgImport` cannot produce a normal at all, so this zero is a
     * statement about the code — it is here so that WIRING the field turns this
     * case red and forces whoever does it to re-read the note above.
     */
    it("⚠ the DWG path produces no plane at all — a fact about the CODE, not the files", () => {
      if (!has(CORPUS + PAIRS[0][1], CORPUS + PAIRS[0][2])) return;
      const a = everywhere(importDwg(readFileSync(CORPUS + PAIRS[0][1]) as Uint8Array, id));
      expect(
        a.filter((e) => e.normal !== undefined || (e.elevation !== undefined && e.elevation !== 0)).length,
        "the DWG path now carries a plane — delete this case and re-read the gap note",
      ).toBe(0);
    });
  },
);
