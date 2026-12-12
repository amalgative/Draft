// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { StartScreen } from "./StartScreen";
import { useUpdaterStore } from "../state/updaterStore";
import { IDLE, indicatorLabel } from "../updater/core/policy";
import { updaterText } from "../updater/updaterText";
import { bus } from "../ipc/bus";

/**
 * The start screen's update button (decided 2026-10-01: *the update offer should
 * be a blue button next to New and Open on the start-up screen whenever there is
 * a new version*).
 *
 * ⛔ **The WHOLE start screen is rendered, not the button alone**, so these
 * tests see where it sits: after New and Open, in the same column.
 *
 * ⚠ **What jsdom cannot see:** whether the button is painted, on top, and
 * reachable by a pointer. That was measured once in WebKitGTK when it was built
 * (2026-10-01, `elementFromPoint` at its centre returned the button). It is not a
 * standing check.
 */

let root: Root;
let host: HTMLDivElement;

const mount = () => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(<StartScreen />));
};

const offer = (patch: Partial<ReturnType<typeof useUpdaterStore.getState>>) =>
  act(() => useUpdaterStore.setState({ ...IDLE, ...patch }));

const updateButton = () => host.querySelector<HTMLButtonElement>("button.start-update");

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  useUpdaterStore.setState({ ...IDLE });
});

describe("⛔ the start screen offers an update as a button", () => {
  it("⛔ no offer, no button", () => {
    mount();
    offer({ stage: "idle" });
    expect(updateButton()).toBeNull();
  });

  it("⚠ a check in flight and a failed check are silent too, as in the status bar", () => {
    mount();
    offer({ stage: "checking" });
    expect(updateButton()).toBeNull();
    offer({ stage: "error", error: "offline" });
    expect(updateButton()).toBeNull();
  });

  it("⛔⛔ an offer shows \"Update to {version}\", directly after New and Open", () => {
    mount();
    offer({ stage: "available", version: "0.6.6" });
    const b = updateButton();
    expect(b?.textContent).toBe("Update to 0.6.6");
    const labels = [...host.querySelectorAll("button")].map((x) => x.textContent);
    expect(labels.slice(0, 3)).toEqual(["New drawing", "Open a drawing", "Update to 0.6.6"]);
  });

  it("⛔ it is the ACCENT colour, never danger: nothing has failed", () => {
    mount();
    offer({ stage: "available", version: "0.6.6" });
    const style = updateButton()!.getAttribute("style") ?? "";
    expect(style).toContain("var(--accent");
    expect(style).toContain("var(--accent-fg");
    expect(style).not.toContain("--danger");
  });

  it("⛔⛔ a click opens the update flow the status bar's notice opens", () => {
    mount();
    offer({ stage: "available", version: "0.6.6" });
    let opened = 0;
    const off = bus.on("updater:open", () => opened++);
    act(() => updateButton()!.click());
    off();
    expect(opened).toBe(1);
  });

  /**
   * ⛔ The WORDING shared with Redline and Sequence (decided 2026-10-01: both the
   * version and the percentage done, on all three). Exact strings, so a drift is a failure.
   */
  it("⛔⛔ the download shows the version AND the percent, then \"Restart to update\"", () => {
    mount();
    offer({ stage: "downloading", version: "0.6.6", bytesTotal: 100, bytesDone: 40 });
    expect(updateButton()?.textContent).toBe("Downloading 0.6.6… 40%");
    offer({ stage: "ready", version: "0.6.6" });
    expect(updateButton()?.textContent).toBe("Restart to update");
  });

  it("⚠ no size known yet: no percentage at all, never NaN%", () => {
    mount();
    offer({ stage: "downloading", version: "0.6.6", bytesTotal: null, bytesDone: 0 });
    expect(updateButton()?.textContent).toBe("Downloading 0.6.6…");
    offer({ stage: "downloading", version: "0.6.6", bytesTotal: 0, bytesDone: 0 });
    expect(updateButton()?.textContent).toBe("Downloading 0.6.6…");
  });

  it("⚠ the percent is rounded as the status bar rounds it, so the two agree", () => {
    mount();
    const st = { stage: "downloading" as const, version: "0.6.6", bytesTotal: 3, bytesDone: 2 };
    offer(st);
    const bar = indicatorLabel({ ...useUpdaterStore.getState(), ...st }, updaterText());
    expect(updateButton()?.textContent).toBe("Downloading 0.6.6… 67%");
    expect(bar).toContain("67");
  });

  it("⚠ an offer without a version still says something true", () => {
    mount();
    offer({ stage: "available", version: null });
    expect(updateButton()?.textContent).toBe("Update available");
    offer({ stage: "downloading", version: null, bytesTotal: 10, bytesDone: 4 });
    expect(updateButton()?.textContent).toBe("Downloading update… 40%");
  });
});
