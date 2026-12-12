import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see ipcSeam.test.ts
import { readFileSync } from "node:fs";

/**
 * ⛔⛔ **The launch door is wiring across the IPC seam, and no compiler sees it.**
 * Open With opened an empty window (2026-10-19) because nothing connected the
 * file the desktop handed over to anything that opens files. The pieces are
 * each tested where they live — argv parsing and the second-instance queue in
 * `launch.rs`, the routing in `launchFiles.test.ts` — and THIS holds the
 * connections: Rust reads argv into the queue and registers the take, the page
 * listens for the event Rust emits and takes, and what it takes goes to the
 * commands. Remove any one and a launched file is silently ignored again, with
 * every piece still green.
 *
 * ⚠ Comments are stripped before matching, so a line that merely MENTIONS a
 * call (as this repository's comments often do) cannot stand in for it.
 */
const read = (p: string) => readFileSync(p, "utf8") as string;
const code = (text: string) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((l) => l.replace(/(^|[^:"'])\/\/.*$/, "$1"))
    .join("\n");

const lib = code(read("src-tauri/src/lib.rs"));
const launch = code(read("src-tauri/src/launch.rs"));
const app = code(read("src/ui/App.tsx"));

describe("⛔ a launched file reaches the page", () => {
  it("⛔ Rust reads THIS process's argv into the queue the page takes from", () => {
    expect(lib).toMatch(/let launched = launch::from_this_process\(\);/);
    expect(lib).toMatch(/\.manage\(launch::Pending::new\(launched\)\)/);
    expect(launch).toMatch(/fn from_this_process\(\)[\s\S]*?std::env::args_os\(\)\.skip\(1\)/);
  });

  it("⛔ a second launch is handed over, and the plugin is registered FIRST", () => {
    expect(lib).toMatch(/\.plugin\(tauri_plugin_single_instance::init\(launch::second_instance\)\)/);
    const plugins = [...lib.matchAll(/\.plugin\(([a-z_:]+)/g)].map((m) => m[1]);
    expect(plugins[0], `plugins in order: ${plugins.join(", ")}`).toBe("tauri_plugin_single_instance::init");
  });

  it("⚠ macOS's Finder files join the same queue", () => {
    expect(lib).toMatch(/RunEvent::Opened \{ urls \}[\s\S]{0,120}launch::hand_over\(app, launch::paths_of_urls\(urls\)\)/);
  });

  it("⛔ the take is registered, and the event the page listens for is the one Rust emits", () => {
    expect(lib).toMatch(/launch::launch_files_take,/);
    const event = /pub const LAUNCH_EVENT: &str = "([^"]+)";/.exec(launch)?.[1];
    expect(event, "LAUNCH_EVENT is gone from launch.rs").toBe("draft://launch-files");
    expect(launch).toMatch(/app\.emit\(LAUNCH_EVENT, \(\)\)/);
    expect(app).toContain(`listen("${event}", take)`);
  });

  it("⛔ the page takes once listening, and hands what it took to the commands", () => {
    expect(app).toMatch(/takeLaunchFiles\(\)\.then\(\(paths\)/);
    expect(app).toMatch(/stop = off;\s*take\(\);/);
    expect(app).toMatch(/queueLaunched\(\s*paths,/);
    for (const id of ["file.open", "file.import", "file.template"]) expect(app).toContain(`registry.get("${id}")`);
  });
});
