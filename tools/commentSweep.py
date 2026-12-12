#!/usr/bin/env python3
"""Comment sweeps — the stale-claim filters, so they can be RE-RUN.

    python3 tools/commentSweep.py measure   # filter yields, against the control
    python3 tools/commentSweep.py A         # dead names  <- the one that works
    python3 tools/commentSweep.py B         # sole-authority claims
    python3 tools/commentSweep.py C         # a COUNT stated about code
    python3 tools/commentSweep.py D         # a count claim carrying NO DATE

⚠⚠ **WHY A SCRIPT AND NOT A GATE — and this repo already decided it once.**
`src/docsAgree.test.ts` tried the same idea on the DOCS side and deliberately
left it out: *"a file-reference sweep was tried FIRST and is deliberately not
here"*, because 22 of its misses were legitimate (porting tables naming the
UPSTREAM repo's files, family docs a directory up), and *"a sweep whose first run
is mostly false positives teaches everyone to skim its output"*. That is the same
finding this sweep reached from the code side, arrived at independently. What
`docsAgree` DOES gate is the exact half — a NUMBER the docs quote about the code
— which is filter C's shape, and it reads `spec.md` and `plan.md` only. ⚠ The
logs are out by an explicit decision (*"a running log records what was so at a
DATE; a specification records what is so"*), so `docs/internal/STATUS.md`, `docs/internal/TODO.md` and
`NEXT_SESSION_PROMPT.md` (removed 2026-10-27; in git history) are unguarded on purpose — which is exactly where three
numbers were found stale on 2026-08-14. Re-running THIS is what covers them.

Filter A cannot be a test for the same reason. Most of its hits are CORRECT
references to names in the other two repos
(`draftTagAt`, `draft.ts`, `schemaCompatible` are the Server's; `pdfThumbnail.ts`
and `compose.ts` are the Editor's), to external APIs (`drawLine` is pdf-lib's,
`updateStyle` is the canvas's), or to things stated as hypothetical ("a second
`fitPanelsVertically` would have been two places to drift"). A gate would need an
allowlist, and an allowlist is one more thing that rots. This is a tool you RUN
and READ, which is the honest shape for it.

---

## The two sweeps, and why the second needed a different filter

**2026-08-14, ABSENCE claims** — "X is not built", "needs Y first". Matching
everything that sounded like a limitation gave 2,436 hits that were almost all
DOMAIN facts ("an arc cannot…"), which is the false-positive shape that teaches
everyone to ignore a sweep. Narrowed to *a limit justified by the absence of
something ELSE in this codebase*: 282 hits over 174 files, SEVEN of them real.

**2026-08-14, PROSE DESCRIBING A MECHANISM** — the category that pass recorded as
not covered. Matching prose that asserts how something behaves gives **9,031**
blocks over 771 files. There is no reading that, and no phrase makes it smaller,
because of what this class actually is:

⚠⚠ **ITS ROT IS A DEAD NAME OVER A LIVE MECHANISM.** In every case found, the
sentence was still TRUE about how the code works — what had rotted was the
IDENTIFIER it pointed with. You cannot see that by reading prose, only by
RESOLVING it. Hence filter A, which contains no judgement at all: take every
backticked name, keep the ones shaped like this codebase, and look them up.

Six found (`filletCurved`, `fileMenuReach`, `describeJob`, `snapRotated`,
`selectedLayer`, and `plotDialogModel`'s whole host contract), plus two stale
COUNTS and one shape neither sweep had a box for: **a VENDORED file whose prose
names its home repo's modules**, unfixable here because the guard is a byte
comparison.

⚠ **A count is the most rot-prone sentence there is** — `types.ts` said 49 where
there were 58, `TooltipLayer.tsx` said 43 where there were 81, and a handoff said
13 where the array held 15, all in one day. Filter C exists to find them; prefer
deleting a count to updating one.

⚠⚠ **DO NOT AUTOMATE FILTER C'S VERDICT. It was tried and it was wrong 20 times
out of 24.** Counting call sites of the symbol declared after the comment
produced a table of confident MISMATCHes that were almost all the checker's own
fault, in two distinct ways this repo already has names for:

- **UNPAIRED POPULATIONS.** "Two callers" means two APPLICATION callers; counting
  `*.test.ts` too broke `applyAnnotationScale`, `extrusionFrom`, `tableGripPoints`
  and `editingElsewhere`, all of which are exactly right at 2.
- **THE WRONG SUBJECT.** The comment's subject is not always the next
  declaration. `sweepFrom` read as 11 callers because `chamferCurve.ts` and
  `filletCurve.ts` each define a PRIVATE helper of the same name; the exported
  one has exactly the two claimed. `appendShared`'s "five callers" is a sentence
  about `RestoreCommand`, not about `appendShared` at all.
- And a claim may count ROUTES rather than call sites: `resizeSheet` says "two
  callers … by two routes" and has three call sites in two modules. Correct.

**Of 24 machine-checked caller claims, ONE was really stale** — and it is the one
worth the whole exercise: `applyIncoming.ts` enumerated `RestoreCommand`'s callers
as five, and there were six. ⚠⚠ **That paragraph had ALREADY rotted once** (it
said three) and carried its own warning about having been "inferred from a comment
instead of checked". **An enumeration is a sole-authority claim wearing a list's
clothing**: it rots on the next caller, silently, and nothing fails. Put the grep
ABOVE the list.

---

## 2026-09-06, FILTER D — THE DATE IS NOT A VERDICT

⚠⚠ **The header above forbids automating filter C's verdict, and filter D is not
that.** Counting the symbol's call sites to decide whether "two callers" is still
true was wrong 20 times in 24. **Filter D checks no number at all.** It asks only
whether the sentence says WHEN, which needs no unpaired population and no guess
at the subject.

**658 of C's 837 count claims carry no date — 78%, over 399 files** (measured
2026-09-06; re-run `measure` rather than quoting these).

⚠⚠ **THE NATURAL EXPERIMENT THAT ARGUES FOR IT.** Registering one command on
2026-09-06 moved eight prose counts that gates caught, and three that nothing
reads:

    helpCommands.ts:39       "all 298 registered commands"       UNDATED -> rotted
    helpCommands.test.ts:21  "all 298 registered commands"       UNDATED -> rotted
    bridge/protocol.ts:20    "not Draft's 298 commands"          UNDATED -> rotted
    commandRegister.test.ts:417  "37 of 298 on 2026-09-04"       DATED   -> still correct

**Same file family, same fact, same morning, one variable.** The dated one did
not rot and cannot: it reports what was so on a day, and the day does not move.

⚠⚠ **AND THE REPAIR IS NOT "BUMP IT TO 299".** Two of those three record what a
sweep MEASURED — four unhandled rejections under four success messages. **Raising
298 to today's registry would claim a run nobody performed**, which is a worse
fault than the stale number: it manufactures evidence in the name of accuracy.
They were dated instead. The third was a live claim and lost its number entirely,
which is this file's own standing advice — **prefer deleting a count to updating
one.**

**So the two kinds, and no counter can tell them apart:**

- **A count recording a MEASUREMENT** — give it a DATE; it is then correct forever.
- **A count recording a LIVE PROPERTY** — re-derive it, or replace it with the
  query that produces it.

⚠ **Why this stays a script.** 78% is not a defect rate. Most undated counts are
fine today, and a gate over them would demand a date on every sentence mentioning
a number — including the domain prose this file has warned about twice. **What
filter D is for is the moment you EDIT a file: the counts in it that say when are
safe to leave, and the ones that do not are the ones to re-read.**

⚠ **What it cannot see:** a date attached to the wrong claim in a long block, a
count in prose it declines to match (see C's `THING` list), and `.md` files —
`docsAgree.test.ts` gates `spec.md` and `plan.md` only, so the logs stay covered
by RUNNING this rather than by any gate.

---

⚠ Filter B's 74 strongest were read as a subset, not exhaustively, and its claims
are mostly ARCHITECTURAL or UX intent ("the one place a drafter looks") rather
than countable facts. The countable ones sampled — `recentFiles` writing the
list, `arrayGrips` deciding an array's grips — HELD, and structurally so: a
single import is what enforces them. **The rest of B is UNSWEPT and is said so
here rather than left to look finished.**
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIRS = [("src", (".ts", ".tsx")), ("src-tauri/src", (".rs",))]


def source_files():
    for d, exts in DIRS:
        for dirpath, dirnames, filenames in os.walk(os.path.join(ROOT, d)):
            dirnames[:] = [x for x in dirnames if x not in ("node_modules", "target", "dist")]
            for f in filenames:
                if f.endswith(exts):
                    yield os.path.join(dirpath, f)


FILES = sorted(source_files())


def comment_blocks(path):
    """Every run of adjacent comment lines, as (startline, text)."""
    lines = open(path, encoding="utf-8", errors="replace").read().splitlines()
    out, buf, start, inblock = [], [], None, False
    for i, line in enumerate(lines, 1):
        s = line.strip()
        if inblock:
            buf.append(re.sub(r"^\*\s?", "", s))
            if "*/" in s:
                out.append((start, "\n".join(buf)))
                buf, inblock = [], False
            continue
        if s.startswith("/*"):
            if "*/" in s:
                out.append((i, s))
                continue
            inblock, start, buf = True, i, [re.sub(r"^/\*+\s?", "", s)]
            continue
        if s.startswith("//"):
            if buf and start is not None and i == start + len(buf):
                buf.append(s[2:].strip())
            else:
                if buf:
                    out.append((start, "\n".join(buf)))
                start, buf = i, [s[2:].strip()]
            continue
        if buf and not inblock:
            out.append((start, "\n".join(buf)))
            buf, start = [], None
    if buf:
        out.append((start, "\n".join(buf)))
    return out


ALL = [(p, ln, t) for p in FILES for ln, t in comment_blocks(p)]

SOURCE = {p: open(p, encoding="utf-8", errors="replace").read() for p in FILES}
# Comments stripped: a name that occurs ONLY in prose does not resolve.
CODE_ONLY = "\n".join(
    re.sub(r"/\*.*?\*/", "", re.sub(r"//.*", "", s), flags=re.S) for s in SOURCE.values()
)
REPO_FILENAMES = set()
for dirpath, dirnames, filenames in os.walk(ROOT):
    dirnames[:] = [x for x in dirnames if x not in ("node_modules", "target", "dist", ".git")]
    REPO_FILENAMES.update(filenames)

# The control: prose asserting how something behaves. Deliberately kept here to
# show what the filters are measured AGAINST -- a filter with no control is a
# filter nobody can judge.
NAIVE = re.compile(
    r"\b(is|are|goes|go|runs|run|calls|call|reads|read|writes|write|feeds|feed|"
    r"returns|return|carries|carry|drives|drive|routes|route|resolves|resolve|"
    r"passes|pass|flows|flow|maps|map|answers|answer|holds|hold)\b", re.I)
naive = [c for c in ALL if NAIVE.search(c[2])]

IDENT = re.compile(r"`([A-Za-z_][\w.]*(?:\(\))?)`")


def looks_like_ours(tok):
    """Backticks also wrap DXF codes, CUPS options, CSS classes and conventional
    CAD command names -- all real, none of them ours. Keep camelCase and filenames."""
    tok = tok.replace("()", "")
    if re.fullmatch(r"[\w-]+\.(ts|tsx|rs|css)", tok):
        return True
    if "." in tok:
        return False
    return bool(re.fullmatch(r"[a-z][a-z0-9]*[A-Z]\w*", tok))


STEMS = {f.split(".")[0] for f in REPO_FILENAMES}


def resolves(tok):
    tok = tok.replace("()", "")
    if re.fullmatch(r"[\w-]+\.(ts|tsx|rs|css)", tok):
        return tok in REPO_FILENAMES
    # ⚠ A bare name may be a MODULE rather than a symbol -- `plotActualSize`
    # and `docsAgree` are `*.test.ts` files. A filename is not in the code, so
    # without this the sweep flags eight guards that exist and reads as noise.
    if tok in STEMS:
        return True
    return re.search(r"\b" + re.escape(tok) + r"\b", CODE_ONLY) is not None


# FILTER A -- a name the prose points with that resolves NOWHERE in this repo.
filterA = []
for p, ln, t in naive:
    dead = sorted({m for m in IDENT.findall(t) if looks_like_ours(m) and not resolves(m)})
    if dead:
        filterA.append((p, ln, dead, t))

# FILTER B -- sole-authority claims, which rot the day a second path is added.
SOLE = re.compile(
    r"(the ONE place|the one place|the only place|the ONLY place|is the ONE |is the only |"
    r"the only caller|the only one that|nothing else (?:reads|writes|calls|answers|knows|touches)|"
    r"no other (?:caller|module|file|place|code))")
filterB = [(p, ln, t) for p, ln, t in naive if SOLE.search(t) and IDENT.search(t)]

# FILTER C -- a COUNT stated about code. The caller/usage ones are exactly
# countable with a grep, which makes them the subset worth reading first.
NUM = (r"(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|"
       r"fourteen|fifteen|sixteen|twenty|\d{1,3})")
THING = (r"(?:callers?|call sites?|callsites?|places?|usages?|use sites?|surfaces?|sinks?|"
         r"modules?|files?|fields?|entries|implementations?|copies|copy|paths?|routes?|"
         r"readers?|writers?|consumers?|producers?|tests?|guards?|rules?|commands?|handlers?)")
COUNT = re.compile(rf"\b(?:the\s+)?{NUM}\s+(?:\w+\s+){{0,2}}{THING}\b", re.I)


def countable(t):
    """The text with the things that LOOK like counts and are not removed.

    ⚠ A section reference is the big one: "§11.1 files" matched as "1 files",
    and §-numbers are dense in this repo's prose. Dates and epsilons go the same
    way. Measured 2026-09-06: stripping these three took filter C from 860 to
    837, and all 23 removals were noise rather than a count anybody wrote.
    """
    t = re.sub(r"§\s?[\d.]+", " ", t)
    t = re.sub(r"\b20\d\d-\d\d-\d\d\b", " ", t)
    t = re.sub(r"\b\d+(?:\.\d+)?e-?\d+\b", " ", t)
    return t


filterC = [(p, ln, t) for p, ln, t in naive if COUNT.search(countable(t)) and IDENT.search(t)]

# FILTER D -- a count claim that carries NO DATE, which is the only half of
# filter C anything should act on. See the header: the VERDICT must not be
# automated, but the DATE is not a verdict.
DATED = re.compile(r"\b20\d\d-\d\d-\d\d\b|\b[0-9a-f]{7,40}\b(?=\s|$)|\bas of\b|\bmeasured (?:on|at)\b", re.I)
filterD = [(p, ln, t) for p, ln, t in filterC if not DATED.search(t)]

rel = lambda p: os.path.relpath(p, ROOT)
mode = sys.argv[1] if len(sys.argv) > 1 else "measure"

if mode == "measure":
    print(f"files scanned              : {len(FILES)}")
    print(f"comment blocks             : {len(ALL)}")
    print(f"NAIVE mechanism match      : {len(naive)}   <- the control; unreadable, by design")
    print(f"FILTER A  dead name        : {len(filterA)} over {len({p for p, _, _, _ in filterA})} files")
    print(f"FILTER B  sole authority   : {len(filterB)} over {len({p for p, _, _ in filterB})} files")
    print(f"FILTER C  a stated COUNT   : {len(filterC)} over {len({p for p, _, _ in filterC})} files")
    print(f"FILTER D  ...and UNDATED   : {len(filterD)} over {len({p for p, _, _ in filterD})} files"
          f"   <- {100 * len(filterD) // max(1, len(filterC))}% of C")
    print("\n⚠ Expect most of A to be CORRECT: names in the Server or Editor")
    print("  (`draftTagAt`, `draft.ts`, `compose.ts`, `pdfThumbnail.ts`), external")
    print("  APIs (`drawLine` is pdf-lib's, `updateStyle` the canvas's), things")
    print("  named as hypothetical ('a second `fitPanelsVertically` would have…'),")
    print("  and DELIBERATE history — `unbuilt.ts` is a deleted file whose absence")
    print("  is the point. ⚠⚠ A fixed entry may KEEP flagging: the 2026-08-14 fixes")
    print("  quote the dead name they replaced ('used to say `snapRotated`'), which")
    print("  is how this repo records what rotted. READ THE CASE, never the count.")
elif mode == "A":
    for p, ln, dead, t in filterA:
        print(f"\n=== {rel(p)}:{ln}   DEAD: {dead}\n{t[:700]}")
elif mode == "B":
    for p, ln, t in filterB:
        print(f"\n=== {rel(p)}:{ln}\n{t[:700]}")
elif mode == "C":
    for p, ln, t in filterC:
        print(f"\n=== {rel(p)}:{ln}   COUNT: {COUNT.search(countable(t)).group(0).strip()!r}\n{t[:500]}")
elif mode == "D":
    for p, ln, t in filterD:
        print(f"\n=== {rel(p)}:{ln}   UNDATED COUNT: {COUNT.search(countable(t)).group(0).strip()!r}\n{t[:500]}")
else:
    print(__doc__)
