#!/usr/bin/env python3
"""
Plant a mutation, run a test selection, restore the file — and RESTORE EVEN IF
KILLED.

⚠⚠ **The failure this exists to prevent is not a wrong result, it is a GREEN
one.** The geometry-kernel session stacked several mutation runs, two were
killed mid-run, and mutants were left applied in `src/` — where the next
`npm test` passed anyway, because the tests that kill those mutants had already
run. **A suite green for the wrong reason is the worst outcome available**, and
nothing about it looks wrong.

`atexit` alone does not close this: it runs on a normal exit and on SystemExit,
NOT on SIGTERM or SIGHUP. Every ad-hoc harness written in this repository today
used `atexit` only.

Three rules this repository already paid for, kept here so they are not
re-derived:

  1. ⚠ The anchor must be UNIQUE. A `sed` for `return true;` once hit every
     occurrence in a 2600-line file. Count on the way IN and refuse if it is
     not exactly 1.
  2. ⚠ Back the original up TO DISK before touching anything, and restore from
     that file rather than from memory.
  3. ⚠⚠ PREDICT the outcome before running. A mutant that survives when you
     expected it to die is a finding about the TESTS; one that dies when you
     expected it to survive is a finding about your model of the code. Neither
     is visible if you only read the summary.

Usage:
    python3 tools/mutate.py <file> <tests...> --json '<[{name,find,replace,expect}]>'

`expect` is "killed" or "survived"; a mismatch is reported loudly.
"""
import argparse, atexit, io, json, os, re, signal, subprocess, sys, tempfile

def failing_tests(out: str) -> list:
    """
    The test names vitest reported as failing, most specific part last.

    ⚠⚠ **A KILLED verdict that does not name its killer can be wrong quietly**,
    and it is the only KILLED-shaped verdict that can. A mutant killed by an
    UNRELATED failing test looks exactly like coverage it does not have — the
    geometry-kernel session hit that three times in a day, every one a stale
    prediction rather than a real gap, and without the split each would have read
    as a clean kill.

    That is the boundary on "KILLED is self-evidencing": it is self-evidencing
    only when it NAMES the evidence. So every kill prints its first failing test,
    and a mutant may declare `"by"` — a substring of the test it expects to die
    by — which turns the check from something a reader might notice into one the
    harness makes.
    """
    return re.findall(r"^\s*FAIL\s+(.+?)\s*$", out, re.M)


def comment_mask(src: str) -> list:
    """
    True at every index that is inside a `//` or `/* */` comment.

    ⚠⚠ **A `find` string that lands entirely in a COMMENT patches prose and the
    run reports SURVIVED** — a gap in the MUTANT wearing the costume of a gap in
    the tests, which is the most expensive way to be wrong here: it sends someone
    to write a test for a case that is already covered. The uniqueness check above
    cannot see it, because an anchor appearing once, in a comment, is unique.

    The risk is not hypothetical in this repository. Its mutants quote real source
    lines verbatim, and its explanations are long, heavily commented, and often
    quote the very line the mutant targets — so the two are genuinely adjacent.
    Found by the geometry-kernel session in its own harness, after I pointed out
    that its file-level `grep -L` could not tell a `case` label from a sentence
    mentioning one. Same confusion of a thing with prose about the thing.

    String literals are tracked only so a `//` inside one is not read as a comment
    opener. This is a lexer good enough for the question, not a parser: it does not
    handle regex literals, and a `/*` inside a template-literal expression would
    fool it. Both would make it OVER-report a comment, which fails loudly here
    rather than silently — the direction that costs a re-word rather than a wrong
    verdict.
    """
    mask = [False] * len(src)
    i, n = 0, len(src)
    quote = None
    while i < n:
        c = src[i]
        if quote:
            if c == "\\":
                i += 2
                continue
            if c == quote:
                quote = None
            i += 1
            continue
        if c in "\"'`":
            quote = c
            i += 1
            continue
        if c == "/" and i + 1 < n and src[i + 1] == "/":
            while i < n and src[i] != "\n":
                mask[i] = True
                i += 1
            continue
        if c == "/" and i + 1 < n and src[i + 1] == "*":
            j = src.find("*/", i + 2)
            j = n if j < 0 else j + 2
            for k in range(i, j):
                mask[k] = True
            i = j
            continue
        i += 1
    return mask


def tally(out: str):
    """
    (failed, passed, label) from a vitest summary, or None if there is none.

    ⚠⚠ **A mutant that kills EVERY test used to report SURVIVED.** The old regex
    required the word "passed", and vitest prints `Tests  4 failed (4)` with no
    "passed" at all when nothing survives. `re.search` returned None, and the
    verdict line read `killed if got and got.group(1) else "survived"` — so the
    most complete kill available produced the report of a total miss. Found on
    2026-09-04 proving the guard for §5.14's invisible region, where the mutant
    that restores the exact shipped defect failed all four tests and was printed
    as SURVIVED.

    ⚠ **Unreadable output is now its own verdict, never "survived".** That is the
    direction that matters: a harness which cannot tell "nothing happened" from
    "I could not read the result" reports a gap in the TESTS when the gap is in
    itself, and the reader goes looking in the wrong place. Same argument as the
    baseline check above — this file exists because a green result for the wrong
    reason is the worst outcome available.

    ⚠⚠ **The COUNT is what the caller must check, not just the verdict.** A
    mutant that makes a file unparseable does NOT stop the run: vitest fails to
    COLLECT that file and cheerfully runs everything else, so the summary is
    perfectly readable and says fewer tests. Probed here on 2026-09-04 — a `{{{`
    planted in `entityRenderer.ts`, with a test selection that did not all import
    it, reported **SURVIVED (Tests 11 passed)** against a baseline of 15. That is
    the verdict which sends someone off to write a test that already exists.

    ⚠ "If no tests ran, it is unreadable" would have caught NOTHING, because no
    tests ran never happens whenever the selection is broader than the files
    importing the mutant. The real signal is that the count COLLAPSED: a mutant
    cannot ADD tests, so any shortfall against the baseline means the suite did
    not fully run and the result is not evidence about the mutant. Found by the
    geometry-kernel session, which probed its own harness rather than reading it
    — its parser uses vitest's JSON reporter, so reading the code would have said
    it was fine.
    """
    m = re.search(r"Tests +(?:(\d+) failed)?(?: \| )?(?:(\d+) passed)?", out)
    if not m or (m.group(1) is None and m.group(2) is None):
        return None
    failed = int(m.group(1) or 0)
    passed = int(m.group(2) or 0)
    return failed, passed, m.group(0).strip()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("file")
    ap.add_argument("tests", nargs="+")
    ap.add_argument("--json", required=True)
    ap.add_argument("--no-verify", action="store_true",
                    help="skip re-running SURVIVED mutants against the full suite")
    args = ap.parse_args()

    path = args.file
    original = io.open(path, encoding="utf-8").read()
    backup = tempfile.NamedTemporaryFile("w", suffix=".bak", delete=False, encoding="utf-8")
    backup.write(original)
    backup.close()

    # ⚠⚠ **THE SENTINEL, because SIGKILL CANNOT BE CAUGHT.**
    #
    # The handlers below cover SIGTERM, SIGHUP and SIGINT and cannot cover the
    # one that actually happens: a full pass takes minutes, LOOKS LIKE A HANG,
    # and gets killed for exactly that reason. This repository has been bitten
    # twice already — once when a machine went down mid-run and `drawing.ts` sat
    # in the tree with a refusal guard deleted, and the next single-file vitest
    # passed because the tests that catch it live elsewhere.
    #
    # ⚠ Adding the full-suite re-run for survivors made every pass LONGER, so it
    # made this more likely, not less.
    #
    # This does NOT prevent the edit; nothing can. It makes the NEXT run say so,
    # instead of the tree lying quietly. Written before the first mutation and
    # removed on the way out; if it is still here at startup, refuse and name the
    # file that may still be mutated. Geok 01's design, after the same thing
    # happened to them mid-message.
    sentinel = os.path.join(os.path.dirname(backup.name), "amdr-mutate-in-flight.json")
    if os.path.exists(sentinel):
        try:
            prev = json.loads(io.open(sentinel, encoding="utf-8").read())
        except Exception:
            prev = {}
        print("  ⛔ A PREVIOUS RUN DID NOT FINISH, and the tree may still be mutated.")
        print(f"     file:   {prev.get('path', '?')}")
        print(f"     backup: {prev.get('backup', '?')}")
        print("     READ THE MUTATED REGION back before trusting any test result —")
        print("     `git status` cannot tell your edit from the mutant. Restore with")
        print(f"     `cp {prev.get('backup', '<backup>')} {prev.get('path', '<file>')}`,")
        print(f"     then delete {sentinel} and run again.")
        return 3
    io.open(sentinel, "w", encoding="utf-8").write(
        json.dumps({"path": os.path.abspath(path), "backup": backup.name})
    )

    restored = {"done": False}

    def restore(*_):
        if restored["done"]:
            return
        io.open(path, "w", encoding="utf-8").write(io.open(backup.name, encoding="utf-8").read())
        restored["done"] = True
        # ⚠ Cleared only AFTER the file is back. Clearing it first would leave a
        # window where the tree is mutated and nothing records it — the exact
        # state the sentinel exists to make impossible.
        try:
            os.remove(sentinel)
        except OSError:
            pass

    atexit.register(restore)
    # ⚠⚠ The half `atexit` does not cover. Without these a killed run leaves the
    # tree mutated and the next suite green for the wrong reason.
    for sig in (signal.SIGTERM, signal.SIGHUP, signal.SIGINT):
        signal.signal(sig, lambda *_: (restore(), sys.exit(130)))

    env = dict(os.environ)
    env.setdefault("TMPDIR", os.path.expanduser("~/.cache/vitest-tmp"))

    # ⚠⚠ **BASELINE FIRST, and without this the whole tool lies.**
    #
    # Every outcome below is "did a test fail?". If a test is ALREADY failing,
    # then every mutant is reported KILLED -- by a failure that has nothing to do
    # with it -- and the run comes back a perfect score. That is worse than a
    # suite green for the wrong reason, because **a green mutation report is the
    # thing that gets quoted afterwards**.
    #
    # Found by the geometry-kernel session, which had the identical hole: a full
    # pass of theirs was running against a working tree while Draft pushed a
    # change, and had a root count moved, the pass would have returned "52/52
    # killed" and meant nothing.
    base = subprocess.run(["npx", "vitest", "run", *args.tests],
                          capture_output=True, text=True, env=env)
    baseout = base.stdout + base.stderr
    got = tally(baseout)
    if got is None:
        print("  BASELINE   could not parse a result -- refusing to run")
        print(baseout[-600:])
        return 2
    if got[0]:
        print(f"  BASELINE   ALREADY FAILING ({got[2]}) -- refusing to run.")
        print("             Every mutant would be reported KILLED by that failure.")
        return 2
    total = got[0] + got[1]
    print(f"  baseline   clean ({got[2]})")

    mismatches = 0
    mask = comment_mask(original)

    for m in json.loads(args.json):
        n = original.count(m["find"])
        if n != 1:
            print(f"  SKIP      {m['name']}: anchor appears {n}x, not 1 — make it unique")
            mismatches += 1
            continue
        # ⚠⚠ See `comment_mask`. An anchor lying wholly inside a comment mutates
        # PROSE, and the run would report SURVIVED — the verdict that sends
        # someone to write a test which already exists. Declared prose mutants
        # are allowed through with `"prose": true`, so a deliberate one (checking
        # that a comment edit changes nothing) still works and says so.
        at = original.index(m["find"])
        if not m.get("prose") and not any(not c for c in mask[at : at + len(m["find"])]):
            print(f"  SKIP      {m['name']}: anchor is entirely inside a COMMENT — "
                  "it would patch prose and report SURVIVED. Aim it at code, "
                  'or pass "prose": true if that is deliberate.')
            mismatches += 1
            continue
        io.open(path, "w", encoding="utf-8").write(original.replace(m["find"], m["replace"], 1))
        r = subprocess.run(["npx", "vitest", "run", *args.tests],
                           capture_output=True, text=True, env=env)
        out = r.stdout + r.stderr
        got = tally(out)
        compiled = "error TS" not in out
        ran = (got[0] + got[1]) if got else 0
        if got is None:
            # ⚠⚠ NOT "survived". See `tally`.
            verdict = "no-result" if compiled else "compile-fail"
            detail = "unreadable"
        elif ran < total:
            # ⚠⚠ THE COLLAPSE CHECK. See below.
            verdict = "unreadable"
            detail = f"only {ran} of {total} tests ran — the mutant probably does not parse"
        elif got[0]:
            verdict = "killed"
            fails = failing_tests(out)
            want_by = m.get("by")
            # ⚠ Name the PREDICTED killer when it fired, not merely the first
            # failing test. A mutant that kills several tests would otherwise
            # report an arbitrary one, and the reader could not tell whether the
            # prediction held — which is the whole point of printing a name.
            hit = next((f for f in fails if want_by and want_by in f), None)
            shown = (hit or (fails[0] if fails else "?")).split(" > ")[-1][:60]
            detail = f"{got[0]} failing of {total}, by: {shown}"
            if want_by and not hit:
                verdict = "misdirected"
                detail = (f"{got[0]} failing of {total}, but NOT by \"{want_by}\" — "
                          f"killed by: {shown}")
        elif got[1]:
            verdict = "survived"
            detail = f"0 failing of {total}"
        else:
            verdict = "no-result"
            detail = "unreadable"
        want = m.get("expect")
        flag = "" if want is None or want == verdict else f"   ⚠⚠ EXPECTED {want.upper()}"
        print(f"  {verdict.upper():9} {m['name']}  ({detail}){flag}")
        if flag:
            mismatches += 1
        # ⚠⚠ **A SURVIVED verdict is only as good as the TEST SELECTION**, and the
        # selection is usually built by grep — which is an instrument nobody
        # checked. On 2026-09-04 three constants in `MM_PER_UNIT` reported
        # SURVIVED against a selection grepped for `unitScaleFactor|BaseUnit`;
        # all three were killed the moment `dxfImport.test.ts` was added, because
        # the tests that cover them never mention either name. A false SURVIVED
        # from a narrow selection is indistinguishable from a real coverage gap,
        # and it is the verdict people ACT on — so only survivors are re-run, and
        # they are re-run against everything.
        if verdict == "survived" and not args.no_verify:
            full = subprocess.run(["npx", "vitest", "run"],
                                  capture_output=True, text=True, env=env)
            fg = tally(full.stdout + full.stderr)
            if fg and fg[0]:
                print(f"             ⚠⚠ but KILLED by the FULL suite ({fg[0]} failing) — "
                      "your test selection was too narrow, not your coverage")
                mismatches += 1
            elif fg:
                print(f"             confirmed against the full suite ({fg[1]} passed)")
            else:
                print("             ⚠ the full-suite check was unreadable")
                mismatches += 1
        restore()
        restored["done"] = False
        io.open(path, "w", encoding="utf-8").write(original)

    restore()
    same = io.open(path, encoding="utf-8").read() == original
    print(f"restored: {'YES' if same else '⛔ NO — CHECK THE TREE'}")
    if not same:
        return 2
    return 1 if mismatches else 0

if __name__ == "__main__":
    sys.exit(main())
