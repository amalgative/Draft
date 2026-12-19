// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../../commands/session";
import { CoordinationPanel } from "./CoordinationPanel";
import { MillworkPanel } from "./MillworkPanel";
import { SitePanel } from "./SitePanel";
import { MepPanel } from "./MepPanel";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function mount(node: React.ReactNode): HTMLElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
}

function makeDoc() {
  const drawing = new Drawing("pw-doc", "PluginWorkspaces");
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  return { drawing, session };
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
  root = null;
  host = null;
});

describe("Phase D plug-in workspace UI panels", () => {
  it("renders all 4 workspace panels with zero native <select> elements", () => {
    const { drawing, session } = makeDoc();

    const coord = mount(<CoordinationPanel drawing={drawing} session={session} />);
    expect(coord.querySelector('[data-testid="coordination-workspace-panel"]')).not.toBeNull();
    expect(coord.querySelectorAll("select")).toHaveLength(0);
    act(() => root?.unmount());
    host?.remove();

    const mill = mount(<MillworkPanel drawing={drawing} session={session} />);
    expect(mill.querySelector('[data-testid="millwork-workspace-panel"]')).not.toBeNull();
    expect(mill.querySelectorAll("select")).toHaveLength(0);
    act(() => root?.unmount());
    host?.remove();

    const site = mount(<SitePanel drawing={drawing} session={session} />);
    expect(site.querySelector('[data-testid="site-workspace-panel"]')).not.toBeNull();
    expect(site.querySelectorAll("select")).toHaveLength(0);
    act(() => root?.unmount());
    host?.remove();

    const mep = mount(<MepPanel drawing={drawing} session={session} />);
    expect(mep.querySelector('[data-testid="mep-workspace-panel"]')).not.toBeNull();
    expect(mep.querySelectorAll("select")).toHaveLength(0);
  });
});
