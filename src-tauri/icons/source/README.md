# Icon sources

Draft's two brand marks, the input to `node tools/generate-icons.mjs`.

| file | sha256 |
|---|---|
| `amalgative-draft.svg` | `fe8cb3bcef1e627cad3ac04090af02277db34233b1e656d4c116d72373acd041` |
| `amalgative-draft-small.svg` | `26f590ecffb1b00b20ff1776beb8d3fa1c2d7be50a02f940f3d4fbb5913c55e4` |

**Copied 2026-09-23 from `amalgative-support` `brand/` at `8d1951a`**, the
repository the published brand assets come from (`amalgative.com/brand/`).
Byte-identical to that commit at the time of copying.

⚠ **These are a COPY, and a copy can fall behind.** If the brand changes in
`amalgative-support`, nothing here will notice — re-copy, update the hashes
above, and re-run the generator. Kept in this repository anyway so that
regenerating Draft's icons does not depend on a sibling checkout being present.

⚠ The full mark is used at EVERY size (decided 2026-10-01: the icon should
always be the AD). The small mark is kept as the brand's source, but nothing generated
from it ships. Until 2026-10-01 it was used at 32 px and below; the header of
`tools/generate-icons.mjs` keeps that history.
