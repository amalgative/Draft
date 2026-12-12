# ACIS models cut from the library model — where they came from

**One solid, three encodings, each cut from a file the format owner's own CAD
program wrote** (called *the reference application* below). The solid is the
first `3DSOLID` of the library model (handle `30D58`, layer `Galvanized
Steel`: a rotated box on the building's site). Its author saved the model from
the reference application on 2026-09-24 in several formats for exactly this work
and allowed the library files as fixtures (relayed by the PM the same day); the
source files live outside the repository, under the private root's `library/`.

| file | sha256 | bytes | cut from | how |
|---|---|---|---|---|
| `library-30D58-v21500.sat` | `a2aa398108d1bced162281d765b200e46a46085e8f3580231ff717ca60154c84` | 11,158 | `2010_Library_final_model.dxf` (AC1024) | the entity's group 1/3 lines, joined and DECODED BY EZDXF 1.4.4 (`Body.sat`), one line per group-1 value — so the decoding is not Draft's |
| `library-30D58-v400.sat` | `d55127b5d32a5fe6a2b193ae17b57c1df2a3c1ca07ebe78b1a5c99895c415526` | 9,333 | `2000_Library_final_model.dwg` (AC1015) | the 3DSOLID's SAT blocks — found at bit offset 2 of the file, three blocks of 4096, 4096 and 1141 bytes each preceded by its bit-long size, ended by a size of 0 — each byte mapped `159 − c` over 33–126 |
| `library-30D58.sab` | `b9bdf43da4818aa1fdfc970aafa51f39220eaae67860ef2861a1fb90e383510d` | 11,384 | `2018_Library_final_model.dxf` (AC1032) | the `ACDSDATA` record for handle `30D58`, read by EZDXF 1.4.4 (`Body.sab`) |

What they settled (see `src/io/acisSat.ts`):

- **the reference application writes no end marker** in either SAT: the text
  stops after the last record, and the header's record count (173 and 172) is
  what says it is whole;
- **version 400 has no entity id, no pattern pointer, no edge parameters and no
  `@` before a string**; version 21500 has all four;
- **a `vertex` carries an int after its edge at 21500 and not at 400**; a
  `coedge` carries no int in either, where the SAB does;
- **the three state the same STEP, character for character** (`acisSat.test.ts`).
