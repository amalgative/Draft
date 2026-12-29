/**
 * ## What a browser download IS, by extension (WEB_SCOPE W1)
 *
 * ⛔⛔ **Every binary download was labelled `application/pdf`** — a DWG, a 3DM
 * and a ZIP alike — because `writeFileBytes` was written for the plot and the
 * other writers arrived later behind the same fallback. Every text export was
 * `text/plain`. A browser that trusts the type offers to open a DWG in its PDF
 * viewer; a mail client attaches a STEP file as a text body.
 *
 * ⚠ **Registered types where IANA has one, and `application/octet-stream`
 * where it does not.** 3DM has no registration, and inventing
 * `model/vnd.3dm` would be a claim about a format that is not ours to make —
 * octet-stream is the honest "bytes; the name says what". `downloadMime.test.ts`
 * pins each row and names the one that is octet-stream on purpose.
 *
 * ⚠ **Every format Draft WRITES must have a row** — the test derives that list
 * from `SAVE_FORMATS` rather than trusting this one, so a writer added there
 * without a row here fails instead of quietly downloading as octet-stream.
 */
export const DOWNLOAD_MIME: Readonly<Record<string, string>> = {
  // ── drawing exchange ──
  dxf: "image/vnd.dxf",
  dwg: "image/vnd.dwg",
  // ── 3D ──
  step: "model/step",
  stp: "model/step",
  stl: "model/stl",
  obj: "model/obj",
  ply: "text/plain",
  sat: "text/plain",
  glb: "model/gltf-binary",
  usda: "text/plain",
  "3mf": "model/3mf",
  igs: "model/iges",
  /** ⚠ Unregistered — see the header. The one octet-stream row, on purpose. */
  "3dm": "application/octet-stream",
  // ── sheets and artwork ──
  pdf: "application/pdf",
  svg: "image/svg+xml",
  // ── data and documents ──
  csv: "text/csv",
  md: "text/markdown",
  json: "application/json",
  txt: "text/plain",
  zip: "application/zip",
  /** Draft's own drawing: SQLite, whose registration is `vnd.sqlite3`. */
  amdr: "application/vnd.sqlite3",
  amdt: "application/vnd.sqlite3",
  /** A `.amsys` system definition: the same container (*System Definition Spec* §2.1). */
  amsys: "application/vnd.sqlite3",
  /** A `.ambd` BIM building model: the same SQLite container. */
  ambd: "application/vnd.sqlite3",
};

/** Unknown extensions are bytes the NAME describes — never a guess. */
export const FALLBACK_MIME = "application/octet-stream";

/**
 * The MIME type for a download named `name`.
 *
 * ⚠ The extension is read off the LAST path segment, so a directory with a dot
 * in it (`v1.2/plan`) says nothing — the defect `pathExtension`'s note records
 * three hand-written copies making.
 */
export function mimeFor(name: string): string {
  const leaf = name.split(/[\\/]/).pop() ?? name;
  const dot = leaf.lastIndexOf(".");
  if (dot <= 0) return FALLBACK_MIME;
  return DOWNLOAD_MIME[leaf.slice(dot + 1).toLowerCase()] ?? FALLBACK_MIME;
}
