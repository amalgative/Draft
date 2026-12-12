import { afterEach, describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine } from "../../engine/scene/entity";
import { CommandSession } from "../session";
import { allowQuit, handleWindowClose, resetQuitGuard, whyNotQuit } from "./quitGuard";
import { quitCommand } from "./quitCommand";
import { addDocument, documents, resetDocuments, type DraftDocument } from "../../state/documents";

/**
 * Closing the WINDOW with unsaved work.
 *
 * ⚠⚠ **The larger half of the same defect.** The tab's ✕ destroyed one drawing;
 * this gesture destroys every open one, and nothing intercepted it at all.
 *
 * ⚠ The registration with the window is the ONE thing not covered here — there
 * is no window to ask in this suite — which is why every decision it makes was
 * moved into `handleWindowClose`.
 */

const echoes: string[] = [];

function doc(id: string, name: string): DraftDocument {
  const drawing = new Drawing(id, name);
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  return { drawing, session };
}

const dirty = (d: Drawing) => d.add(makeLine("e1", { x: 0, y: 0 }, { x: 1, y: 1 }, d.activeLayer));

afterEach(() => {
  resetDocuments();
  resetQuitGuard();
  echoes.length = 0;
});

describe("the window-close decision", () => {
  it("lets a window with nothing unsaved go", () => {
    expect(whyNotQuit([new Drawing("a", "A"), new Drawing("b", "B")])).toBeNull();
  });

  it("⚠ NAMES the drawings rather than counting them", () => {
    // `updates.md` §5's rule: "you have unsaved changes" over six open tabs is
    // a warning a drafter cannot act on.
    const a = new Drawing("a", "Alpha");
    const b = new Drawing("b", "Beta");
    const c = new Drawing("c", "Gamma");
    dirty(a);
    dirty(c);

    const why = whyNotQuit([a, b, c])!;
    expect(why).toContain("Alpha");
    expect(why).toContain("Gamma");
    // ⚠ The clean one is NOT named, or the list stops meaning anything.
    expect(why, "it named a drawing with nothing to lose").not.toContain("Beta");
    expect(why, "the refusal does not name its own way out").toMatch(/QUIT/);
    expect(why).toMatch(/SAVE/);
  });

  it("consumes an authorised quit, once", () => {
    const a = new Drawing("a", "Alpha");
    dirty(a);
    allowQuit();
    expect(whyNotQuit([a])).toBeNull();
    expect(whyNotQuit([a]), "the authorisation outlived the quit it answered").not.toBeNull();
  });
});

describe("the handler the window calls", () => {
  it("PREVENTS the close and speaks, when there is work to lose", () => {
    const a = new Drawing("a", "Alpha");
    dirty(a);
    let prevented = 0;
    const said: string[] = [];

    expect(handleWindowClose([a], () => prevented++, (t) => said.push(t))).toBe(false);
    expect(prevented, "the window closed over unsaved work").toBe(1);
    expect(said).toHaveLength(1);
  });

  it("does NOT prevent, and says nothing, when there is not", () => {
    let prevented = 0;
    const said: string[] = [];

    expect(handleWindowClose([new Drawing("a", "Alpha")], () => prevented++, (t) => said.push(t))).toBe(
      true,
    );
    // ⚠ Both halves: a handler that prevented every close would make the app
    // impossible to shut, and one that spoke anyway would cry wolf.
    expect(prevented, "it blocked a window with nothing to lose").toBe(0);
    expect(said).toEqual([]);
  });
});

describe("QUIT, the way out", () => {
  it("keeps everything when the answer is not YES", async () => {
    const d = addDocument(doc("d1", "Drawing1"));
    dirty(d.drawing);

    const running = d.session.run(quitCommand);
    await new Promise((r) => setTimeout(r, 0));
    d.session.submitText("No");
    await running;

    expect(documents()).toHaveLength(1);
    expect(echoes.join(" | ")).toContain("Still open");
    // ⚠ And it did not quietly authorise on the way past.
    expect(whyNotQuit([d.drawing]), "a No left the quit authorised").not.toBeNull();
  });

  it("authorises the close on YES, so the refusal is not a trap", async () => {
    const d = addDocument(doc("d1", "Drawing1"));
    dirty(d.drawing);

    const running = d.session.run(quitCommand);
    await new Promise((r) => setTimeout(r, 0));
    d.session.submitText("Yes");
    await running;

    // ⚠ Headless, so the window itself cannot be closed — what matters is that
    // the guard would now let it, which is the half this command owns.
    expect(
      whyNotQuit([d.drawing]),
      "QUIT could not get past the guard — the window is unclosable",
    ).toBeNull();
  });

  it("⚠ says so when there is no window to close", async () => {
    const d = addDocument(doc("d1", "Drawing1"));
    await d.session.run(quitCommand);
    // Nothing unsaved, so no question — but there is also no Tauri here, and
    // silently doing nothing is how a command looks broken.
    expect(echoes.join(" | ")).toMatch(/needs the application window/);
  });
});
