// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { HelpDialog } from "../licensing/ui/HelpDialogs";
import { draftHost } from "../licensing/draftHost";
import { NOTICES, LICENSE_TEXTS } from "../generated/notices";
import { resetLanguageSource, setLanguageSource } from "../i18n/t";

/**
 * ⚠⚠ **A VENDORED NOTICE REACHES THE SCREEN, not only the generated file.**
 *
 * `vendored` entries in `tools/notices.config.json` are things in NEITHER
 * dependency tree that still carry terms. The first one is ezdxf (MIT, by
 * ruling 2026-10-07): `engine/color/aciPalette.ts` is GENERATED from
 * `ezdxf.colors.aci2rgb`, so Draft ships ezdxf's data and owes its notice.
 *
 * `tools/noticesSupply.test.ts` proves the MECHANISM turns a config row into an
 * entry. Nothing proved that entry is SHOWN: the Acknowledgements dialog is the
 * vendored licence module's (`licensing/ui/HelpDialogs.tsx`), written against
 * npm and cargo rows, and an entry the generator emits but the screen hides
 * discharges nothing. So this mounts the real dialog with the real host and the
 * real generated module, as Help ▸ Acknowledgements does, and opens the row.
 *
 * ⚠ jsdom has no layout, so this proves what the dialog SHOWS, not how it looks.
 */
let root: Root | null = null;
let container: HTMLDivElement | null = null;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  document.body.innerHTML = "";
  root = null;
  container = null;
  resetLanguageSource();
});

async function flush() {
  await act(async () => {
    for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 0));
  });
}

/** React ignores a plain `.value =`; the native setter is what it hears. */
function type(input: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    set.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function openAcknowledgements(): Promise<HTMLElement> {
  setLanguageSource(() => "en-US");
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(<HelpDialog kind="acknowledgements" host={draftHost} onClose={() => {}} />));
  // The notices module is a lazy import: wait for the list, not the "loading" line.
  for (let i = 0; i < 20 && !container.querySelector(".ack-row"); i++) await flush();
  return container;
}

/** Filter to `name` and return the text the dialog shows when its row is opened. */
function shownLicence(dialog: HTMLElement, name: string, version: string): string | null {
  type(dialog.querySelector<HTMLInputElement>("input.lic-filter")!, name);
  const row = [...dialog.querySelectorAll<HTMLElement>(".ack-row")].find(
    (r) =>
      r.querySelector(".ack-name")?.textContent === name && r.querySelector(".ack-ver")?.textContent === version,
  );
  if (!row) return null;
  const head = row.querySelector<HTMLButtonElement>("button.ack-head")!;
  // ⚠ A row with no text renders DISABLED and cannot open — a listed name with
  // no licence beside it is exactly the half-notice this exists to catch.
  expect(head.disabled).toBe(false);
  act(() => head.click());
  return row.querySelector(".ack-text")?.textContent ?? null;
}

describe("⚠⚠ a vendored notice is shown in Help ▸ Acknowledgements", () => {
  it("ezdxf is in the generated list as a vendored MIT notice with its own text", () => {
    const ezdxf = NOTICES.filter((n) => n.name === "ezdxf");
    expect(ezdxf).toHaveLength(1);
    expect(ezdxf[0]).toMatchObject({ version: "1.4.4", license: "MIT", source: "vendored" });
    expect(ezdxf[0]!.textIndex).not.toBeNull();
    // ⚠ Provenance travels with a supplied text; one without it cannot be checked.
    expect(ezdxf[0]!.supplied).toMatch(/aciPalette/);
    const text = LICENSE_TEXTS[ezdxf[0]!.textIndex!]!;
    expect(text).toContain("Copyright (c) 2020 Manfred Moitzi");
  });

  it("⛔ the dialog lists ezdxf and opens to its MIT notice", async () => {
    const dialog = await openAcknowledgements();
    const text = shownLicence(dialog, "ezdxf", "1.4.4");
    expect(text).not.toBeNull();
    // The two parts MIT requires be reproduced: the copyright line and the permission notice.
    expect(text).toContain("Copyright (c) 2020 Manfred Moitzi");
    expect(text).toContain("The above copyright notice and this permission notice shall be included");
  });

  it("⚠ EVERY vendored entry is listed and opens to its own text — not only ezdxf", async () => {
    const vendored = NOTICES.filter((n) => n.source === "vendored");
    // ⚠ The control: with no vendored entries the loop below would pass by looking at nothing.
    expect(vendored.length).toBeGreaterThan(0);
    const dialog = await openAcknowledgements();
    for (const n of vendored) {
      const text = shownLicence(dialog, n.name, n.version);
      expect(text, `${n.name}@${n.version}`).toBe(LICENSE_TEXTS[n.textIndex!]);
    }
  });
});
