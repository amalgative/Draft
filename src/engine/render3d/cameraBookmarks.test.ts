import { afterEach, describe, expect, it } from "vitest";
import {
  clearCameraBookmarks,
  getCameraBookmark,
  listCameraBookmarks,
  onCameraBookmarksChange,
  removeCameraBookmark,
  saveCameraBookmark,
} from "./cameraBookmarks";

describe("cameraBookmarks", () => {
  afterEach(() => clearCameraBookmarks());

  it("saves, retrieves case-insensitively, lists, removes, and notifies", () => {
    let ticks = 0;
    const off = onCameraBookmarksChange(() => {
      ticks++;
    });

    const saved = saveCameraBookmark("d1", {
      name: "Entry Hero",
      orbit: { azimuth: 0.7, elevation: 0.5, roll: 0, halfHeight: 42, target: { x: 1, y: 2, z: 3 } },
      projection: "perspective",
      fov: 50,
    });
    expect(saved.name).toBe("Entry Hero");
    expect(ticks).toBe(1);
    expect(getCameraBookmark("d1", "entry hero")?.fov).toBe(50);
    expect(listCameraBookmarks("d1")).toHaveLength(1);

    expect(removeCameraBookmark("d1", "ENTRY HERO")).toBe(true);
    expect(listCameraBookmarks("d1")).toHaveLength(0);
    expect(ticks).toBe(2);
    off();
  });
});
