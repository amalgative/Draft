#!/usr/bin/env node
/**
 * Regenerate `src/engine/color/aciPalette.ts` from `ezdxf`.
 *
 * ⚠⚠ **The palette is GENERATED because a hand-typed one is untestable.** A
 * structural check — 256 entries, all `#rrggbb` — passes happily over a table
 * that is simply wrong, and a test written from the same typing as the table is
 * one instrument rather than two. `ezdxf` has caught real defects in this
 * repository before and is the oracle here too.
 *
 * ⚠ Python rather than JS because `ezdxf` is a Python library. This wrapper
 * exists so the command lives with the other tools and the comment in the
 * generated file names something that exists.
 *
 *     node tools/aciPalette.mjs          # rewrite the module
 *     node tools/aciPalette.mjs --check  # exit 1 if it would change
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const OUT = new URL("../src/engine/color/aciPalette.ts", import.meta.url);

const py = spawnSync(
  "python3",
  [
    "-c",
    `import ezdxf.colors as c, json
print(json.dumps([None if i == 0 else "#%02x%02x%02x" % (c.aci2rgb(i).r, c.aci2rgb(i).g, c.aci2rgb(i).b) for i in range(256)]))`,
  ],
  { encoding: "utf8" },
);
if (py.status !== 0) {
  // ⚠ LOUD. A generator that silently did nothing would leave a stale table
  // looking freshly regenerated.
  console.error("ezdxf not available — install it or run this where it is:\n" + (py.stderr ?? ""));
  process.exit(2);
}

const rows = JSON.parse(py.stdout);
const lines = [];
for (let i = 0; i < 256; i += 8) {
  lines.push("  " + rows.slice(i, i + 8).map((x) => (x === null ? "null" : `"${x}"`)).join(", ") + ",");
}
const table = lines.join("\n");

const existing = readFileSync(OUT, "utf8");
const rebuilt = existing.replace(
  /(export const ACI_PALETTE: readonly \(string \| null\)\[\] = \[\n)[\s\S]*?(\n\];)/,
  `$1${table}$2`,
);
if (rebuilt === existing) {
  console.log("aciPalette: in sync");
  process.exit(0);
}
if (process.argv.includes("--check")) {
  console.error("aciPalette: OUT OF DATE — run `node tools/aciPalette.mjs`");
  process.exit(1);
}
writeFileSync(OUT, rebuilt);
console.log("aciPalette: rewritten");
