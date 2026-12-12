import { describe, expect, test } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; `versionDrift.test.ts` argues the case
import { readFileSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig; the same reason as the line above
import { createHash } from "node:crypto";
import { siblingPathOrCanonical } from "../testing/siblingRepos";
import { HUB_REF, refProblem, showAtRef } from "../testing/hubAtRef";
import { inFlightProblem, today, type InFlight } from "../testing/inFlight";

/**
 * ⚠⚠ **`src-tauri/src/print/mod.rs` is VENDORED from `amalgative_editor`.**
 *
 * Decided 2026-08-12, asked with the alternatives beside it: vendor it
 * with a guard rather than write a second one or extract a shared crate. The
 * plan file's reason stands — *"a second implementation of CUPS argument order
 * would be two copies of which only one is tested"* — and the copy is only
 * honest while something says when it stops being a copy.
 *
 * ⚠⚠ **`print-scaling` IS THE 1:1 PROMISE, and it lives in that file.** CUPS
 * scales a job to the destination media by default, so a dimensionally exact
 * 36 × 24 sheet sent to a letter printer comes out shrunk — and the gate this
 * repo has owed since the plot work began is a RULER on a printed sheet
 * agreeing with the drawing's own scale bar. `plotActualSize.test.ts` measures
 * the file; that flag is what carries the promise the rest of the way. A drift
 * in this file is a drift in the one thing neither repo can test in software.
 *
 * ⚠ It SKIPS when the Editor is not checked out beside this repo. **A skip is
 * not a pass**, so the block name carries the path it looked for.
 *
 * ---
 *
 * ⚠⚠ **THIS TEST IS FAILING ON PURPOSE AS OF 2026-08-14, AND THAT WAS CHOSEN
 * WITH THE COST STATED.** Draft added §13.1a's PAPER SOURCE, which needs a
 * field in `SpoolOptions` — so the vendored file is no longer a copy, and
 * `PLOT_SESSION_PROMPT.md` (removed 2026-10-27; in git history)'s rule is that reddening Draft's suite until another
 * repo acts is the owner's call and never a test's. It was taken.
 *
 * **What the Editor has to take, and then this goes green again:**
 *
 * - `SpoolOptions.input_slot: Option<String>` with `#[serde(default)]`, so an
 *   older caller that sends no such key still deserialises.
 * - `lp_args` emitting `-o InputSlot=<value>`, and ONLY when one was chosen.
 * - `parse_input_slots` / `parse_default_input_slot`, pure, with the seven
 *   tests beside them.
 * - `printer_input_slots`, registered in `lib.rs`.
 * - ⚠ **`printer_default_input_slot`, registered in `lib.rs` (added 2026-09-06).**
 *   `parse_default_input_slot` had been ported in the list above and exposed by
 *   NOTHING — `cargo`'s `dead_code` found it, and the cost was on screen: the
 *   tray picker listed every slot and pre-selected none, so *"absent means the
 *   queue's default"* was true and invisible.
 *
 * ⚠⚠ **AND IT WAS GREEN BEFORE THAT LINE LANDED — the Editor had taken the
 * 2026-08-14 four.** So this is a FRESH divergence rather than an old one
 * widening, and it is Redline's `print/mod.rs` that must take the command.
 *
 * ⚠ I first read this file as `describe.skip` here, on the strength of there
 * being no `Amalgative Editor` directory. **The sibling it actually reads is
 * `Amalgative Redline`, and it is present** — so the comparison is live, it went
 * red on my change, and "invisible from this checkout" was exactly wrong.
 *
 * ⚠⚠ **The trap worth carrying across with it: it is `InputSlot`, not
 * `media-source`.** The IPP spelling is what a reader expects and what the
 * specification calls it; the PPD-based drivers on an actual desktop call it
 * `InputSlot`, and they ACCEPT the IPP name, log it as unknown and ignore it —
 * so the job prints from the wrong tray with no error anywhere. Same shape as
 * `print-scaling` above, and the reason both live in a tested pure function.
 *
 * ⚠ **Do not "fix" this by loosening the comparison.** The byte-identity is the
 * feature; a red gate that says which four things to port is doing its job, and
 * a green one that stopped comparing would be the worse outcome by far.
 */

/** ⚠ `decodeURIComponent` — these checkouts have a SPACE in the path. See `plotDrift`. */
const workspace = decodeURIComponent(new URL("../../../", import.meta.url).pathname);

/**
 * ⚠⚠ **THIS repo, resolved from HERE — never by naming its own folder.**
 *
 * These paths read `${workspace}Amalgative Draft/…`, which walks UP to `~/Dev`
 * and then back DOWN by a hardcoded name. That works until Draft's own folder is
 * renamed, and `siblingRepoNames.test.ts` **cannot catch it**: a sibling guard
 * skips its own repo by construction, so "the sibling gates are green" is
 * evidence about siblings and silent about self-reference.
 *
 * ⚠ Found 2026-08-26 by asking the Redline session whether they had the same
 * shape after their rename. They did not, and the reason is the fix: their gates
 * anchor on the test file's own location, so renaming the repo moves the anchor
 * with it. Draft is the only one of the three not yet renamed, which is the only
 * reason this was still latent.
 */
const ownRepo = decodeURIComponent(new URL("../../", import.meta.url).pathname);
/**
 * ⚠⚠ **Resolved through the SHARED list, not a hardcoded name.** This line read
 * `${workspace}Amalgative Redline/...` until 2026-09-19 and was DARK on every host that
 * spells its checkouts with underscores — the gate skipped, and a skip reads as green.
 * `siblingRepoNames.test.ts` had predicted this exact failure for this exact rename.
 * ▶ `testing/siblingRepos.ts` owns the spellings; do not inline one here again.
 */
const REDLINE_ROOT = siblingPathOrCanonical(workspace, "redline");
const THEIRS = `${REDLINE_ROOT}/src-tauri/src/print/mod.rs`;
const OURS = `${ownRepo}src-tauri/src/print/mod.rs`;

function read(path: string): string | null {
  try {
    return readFileSync(path, "utf8") as string;
  } catch {
    return null;
  }
}

/**
 * ⛔⛔ **Redline's copy at its `origin/main`, not its CHECKOUT (2026-10-18)** — the
 * reason is in `ui/common/plotDrift.test.ts`: the landing rule and the recorded
 * difference below are about what Redline has PUSHED, and a checkout is a peer's
 * branch. The gate fetches the ref first, on the host, and refuses when it cannot.
 */
const theirs = showAtRef(REDLINE_ROOT, HUB_REF, "src-tauri/src/print/mod.rs");

/** ⚠ A Redline that IS checked out must answer for its ref — or the skip below would lie. */
test("⚠⚠ Redline, when checked out, can answer for its origin/main", () => {
  expect(refProblem(REDLINE_ROOT, HUB_REF)).toBeNull();
});

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex") as string;

/** The record's key — the file's path in BOTH repos, which is the same path. */
const MOD_RS = "src-tauri/src/print/mod.rs";

/**
 * ⛔⛔ **IN FLIGHT — `print/mod.rs` as Draft has PUSHED it, awaiting Redline's port.**
 *
 * The same landing rule as the plot surface, judged by the same function
 * (`testing/inFlight.ts`; read its header for the four conditions). Until
 * 2026-10-06 this gate had no such record, so the only honest states were
 * "identical" and RED — which is why its header below still tells of a month
 * spent red on purpose. A pushed divergence now waits GREEN, with an expiry.
 *
 * ▶ **2026-10-06 — `printer_imageable_areas`** (requested: ask each printer for its
 * real printable area). ONE new command and its pure parts: `MediaArea`,
 * `parse_ppd_imageable_areas` (the PPD's `*ImageableArea` against its
 * `*PaperDimension`, a paper with no area LEFT OUT), `ppd_request_path` and
 * `http_body` (the PPD fetched from the CUPS scheduler, its socket then port
 * 631 — the file under /etc/cups/ppd is root:lp 0640 on this host),
 * `parse_windows_printable_areas` (`PageSettings.PrintableArea`), and seven
 * tests. Nothing that already existed changed. ⚠ Redline must also register
 * `print::printer_imageable_areas` in its `lib.rs`, or the command compiles and
 * answers "not found".
 */
export const IN_FLIGHT: Readonly<Record<string, InFlight>> = {};

/**
 * ⛔ **A RECORDED, PERMANENT DIFFERENCE — decided 2026-10-18.** The landing
 * above did not complete: Draft pushed `printer_imageable_areas` as 43ab9db5
 * and Redline had not ported it by the record's 2026-10-20 expiry. Asked that
 * day, the decision was to treat the two copies as DELIBERATELY different
 * rather than extend the wait. Redline may still port it later.
 *
 * ⚠ It is pinned, not waved through. BOTH hashes must match exactly, so a
 * further change on EITHER side fails here and has to be looked at. And if the
 * two files become identical again (Redline ported), this fails too, asking for
 * the record to be deleted so the byte comparison below is back in charge.
 */
const RECORDED_DIFFERENCE = {
  draft: "49a413d1a089410e6b4314f72b40646d22fc235d915ce395eb708d04cbdd2f0e",
  redline: "f2ff93b024c2af6b5baa1613463c73d938b7a9a8cb1f702de18e71c0834cb0ff",
  reason:
    "Draft has printer_imageable_areas (a queue's real printable area for Fit, 2026-10-06); " +
    "Redline does not, by decision 2026-10-18",
} as const;

describe("⛔ the IN-FLIGHT record for the vendored print module", () => {
  test("names only the vendored file", () => {
    expect(Object.keys(IN_FLIGHT).filter((f) => f !== MOD_RS)).toEqual([]);
  });

  test("⚠⚠ every entry holds today, with Draft's side and the clock — Redline's side when it is checked out", () => {
    const problems = Object.entries(IN_FLIGHT)
      .map(([file, entry]) =>
        inFlightProblem(file, entry, sha256(read(OURS) ?? ""), theirs === null ? null : sha256(theirs), today()),
      )
      .filter((p): p is string => p !== null);
    expect(problems).toEqual([]);
  });
});

const describeIf = theirs === null ? describe.skip : describe;
const BLOCK =
  theirs === null
    ? `the Editor's print module — NOT COMPARED, no checkout at ${THEIRS} (read at its ${HUB_REF})`
    : "the Editor's print module";

describeIf(BLOCK, () => {
  test("⚠⚠ `print/mod.rs` is BYTE-IDENTICAL to the Editor's", () => {
    // ⚠ IN FLIGHT is judged by its record above, not by bytes — and only while
    // that record holds; the record's own test is what fails.
    if (IN_FLIGHT[MOD_RS]) return;
    const ourHash = sha256(read(OURS) ?? "");
    const theirHash = sha256(theirs ?? "");
    if (ourHash === theirHash) {
      expect(
        null,
        "the two print modules are IDENTICAL again (Redline ported?): delete RECORDED_DIFFERENCE above",
      ).toBe(RECORDED_DIFFERENCE.reason);
      return;
    }
    if (ourHash === RECORDED_DIFFERENCE.draft && theirHash === RECORDED_DIFFERENCE.redline) return;
    expect(
      read(OURS),
      "the vendored print module has drifted from the Editor's — port the difference in " +
        "whichever direction it belongs, and remember `lp_args` decides whether a print is to scale. " +
        "⚠ AS OF 2026-08-14 THIS IS EXPECTED AND DELIBERATE (by decision): Draft added the " +
        "paper-source option — `input_slot` on SpoolOptions, `InputSlot=` in lp_args, " +
        "`parse_input_slots`/`parse_default_input_slot` and the `printer_input_slots` command. " +
        "It goes green when the Editor takes those. See this file's header before changing anything.",
    ).toEqual(theirs);
  });
});

/**
 * The half that needs no checkout, and the half that matters most.
 *
 * ⚠ **A vendored file can be present, identical and still wrong for us** if
 * Draft never registers its commands — the module would compile, its ten tests
 * would pass, and `invoke("print_spool")` would answer "command not found" at
 * the one moment a drafter is standing at a printer.
 */
describe("Draft's own wiring of the vendored module", () => {
  const lib = read(`${ownRepo}src-tauri/src/lib.rs`) ?? "";
  const ours = read(OURS) ?? "";

  test("the module is declared and both commands are registered", () => {
    expect(lib, "src-tauri/src/lib.rs was not readable").not.toBe("");
    expect(lib).toContain("mod print;");
    expect(lib).toContain("print::printers_list");
    expect(lib).toContain("print::print_spool");
    // ⚠ The printable-area query (2026-10-06): a command that compiles and is
    // not registered answers "not found", and the dialog says "unknown" forever.
    expect(lib).toContain("print::printer_imageable_areas");
  });

  test("⚠⚠ Draft's OWN side of the bridge never asks the driver to scale", () => {
    /**
     * ⚠⚠ **The Rust can be perfect and the promise still broken here.**
     * `print-scaling=none` is only sent because `printPlot.ts` asks for
     * `scaling: "none"`; one `"fit"` on this side and the driver rescales a
     * measured drawing with every byte of the PDF correct. Draft composes the
     * page AT the paper size already, so there is nothing left for a driver to
     * fit — a source scan is a blunt guard and this is a claim about one
     * literal in one call.
     */
    const printer = read(`${ownRepo}src/commands/layout/printPlot.ts`) ?? "";
    expect(printer, "printPlot.ts was not readable — this guard has gone blind").not.toBe("");
    expect(printer).toContain('scaling: "none"');
    // ⚠ The vacuity half: `"fit"` must not appear as a value anywhere in the
    // spool call, however it got there.
    expect(printer).not.toContain('scaling: "fit"');
  });

  test("⚠⚠ the 1:1 promise is in the file, spelled the way CUPS reads it", () => {
    // The vacuity guard on the byte comparison above: identical to a file that
    // had lost this would be identically wrong.
    expect(ours).toContain("print-scaling=");
    expect(ours).toContain('if o.scaling == "fit" { "fit" } else { "none" }');
  });
});
