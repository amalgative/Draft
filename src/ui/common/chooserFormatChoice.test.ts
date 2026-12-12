import { describe, expect, test } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see plotDrift.test.ts
import { readFileSync } from "node:fs";
import { formatChosenFrom, noteFormatChosen } from "./fileDialogChoice";

/**
 * ⚠⚠ **WHICH ROW A SAVE WAS ACCEPTED UNDER** — `fileDialogChoice.ts`.
 *
 * EXPORT offers a DXF row and a laser-profiles row, and both write `.dxf`. The
 * path alone cannot say which the drafter picked, so the chooser notes the row
 * against the caller's own `formats` array and EXPORT reads it back.
 *
 * ## ⚠ Half of this is a test about SOURCE TEXT, for `chooserFolderMode`'s reason
 *
 * `FileChooser` has no DOM in this suite, so nothing here can press Save and read
 * what was noted. What the scan CAN catch is the note being removed, keyed by the
 * wrong array (the dialog's own copy, which has All files appended and which no
 * caller holds), or moved after the answer goes back. It is NOT evidence that the
 * behaviour is right; `profileOutCommand.test.ts` drives EXPORT with the note made
 * the way this file pins it.
 */

describe("the side table", () => {
  test("a row noted against one array is read back from that array only", () => {
    const offered = [
      { label: "DXF", extensions: ["dxf"] },
      { label: "Laser profiles", extensions: ["dxf"] },
    ];
    expect(formatChosenFrom(offered), "nothing noted yet").toBeUndefined();
    noteFormatChosen(offered, offered[1]);
    expect(formatChosenFrom(offered)).toBe(offered[1]);
    // ⚠ By IDENTITY: an equal list built by someone else is not this request.
    expect(formatChosenFrom([...offered])).toBeUndefined();
  });
});

const SOURCE = decodeURIComponent(new URL("./FileChooser.tsx", import.meta.url).pathname);

/** `finish`'s body — the one place every answer leaves the chooser. */
function finishBody(): string {
  const tsx = readFileSync(SOURCE, "utf8") as string;
  const from = tsx.indexOf("const finish = ");
  expect(from).toBeGreaterThan(-1);
  const to = tsx.indexOf("const chooseFile", from);
  expect(to).toBeGreaterThan(from);
  return tsx.slice(from, to);
}

describe("FileChooser notes the row", () => {
  test("⚠⚠ against the CALLER's array, in save mode, before the answer goes back", () => {
    const body = finishBody();
    const note = body.indexOf("noteFormatChosen(req.formats, req.formats[formatIndex])");
    const answer = body.indexOf("resolveRef.current?.(paths)");
    expect(note, "the row is no longer noted — EXPORT's laser row is unreachable").toBeGreaterThan(-1);
    expect(answer).toBeGreaterThan(-1);
    expect(note, "noted after the caller already resumed").toBeLessThan(answer);
    // The All-files row is the dialog's, not the caller's, and a cancel is no row.
    expect(body).toMatch(/if \(paths && isSave && formatIndex < req\.formats\.length\)/);
  });
});
