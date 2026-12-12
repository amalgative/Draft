import { describe, expect, it } from "vitest";
import { joinIn, leafOf, typedTarget } from "./fileDialogTyped";

/**
 * ⛔ **`typedTarget` knew only `/`, and Draft ships on Windows.** Found by
 * Sequence porting the typed-name fix, 2026-10-03: on the folder `C:\Users\me`
 * a typed `x` became `/C:\Users\me/x`, and `D:\jobs` typed in the location bar
 * was joined onto the folder on screen as a NAME.
 *
 * ⚠ `String.raw` (`r`) so a backslash is one backslash — except a path that
 * ENDS in one (`C:\`), which a raw template cannot hold, written `"C:\\"`.
 */
const r = String.raw;
const at = (dir: string, text: string) => typedTarget(dir, text)?.path;

describe("POSIX folders — unchanged", () => {
  it("a bare name, a relative path and an absolute one", () => {
    expect(typedTarget("/work", "doors.dxf")).toEqual({ path: "/work/doors.dxf", typed: "doors.dxf", bare: true });
    expect(at("/work", "/other/far.dxf")).toBe("/other/far.dxf");
    expect(at("/work", "sub/inner.dxf")).toBe("/work/sub/inner.dxf");
    expect(at("/work/", "sub/inner.dxf")).toBe("/work/sub/inner.dxf");
    expect(typedTarget("/work", "sub/inner.dxf")?.bare).toBe(false);
  });
  it("folds . and .., never above /", () => {
    expect(at("/work/sub", "../../other/./far.dxf")).toBe("/other/far.dxf");
    expect(at("/", "..")).toBe("/");
    expect(at("/work", ".")).toBe("/work");
    expect(at("/work", "//other")).toBe("/other");
  });
  it("⚠ a backslash is a CHARACTER in a Linux name, not a separator", () => {
    expect(typedTarget("/work", r`a\b.dxf`)).toEqual({ path: r`/work/a\b.dxf`, typed: r`a\b.dxf`, bare: true });
    // …and so is a colon after one letter, when nothing separates after it.
    expect(at("/work", "a:b.dxf")).toBe("/work/a:b.dxf");
  });
  it("nothing typed asks nothing", () => {
    expect(typedTarget("/work", "   ")).toBeNull();
  });
});

describe("⛔ Windows drive folders", () => {
  it("a bare name and a relative path join in the FOLDER'S separator style", () => {
    expect(typedTarget(r`C:\Users\me`, "x.dxf")).toEqual({ path: r`C:\Users\me\x.dxf`, typed: "x.dxf", bare: true });
    expect(at(r`C:\Users\me`, r`jobs\a.dxf`)).toBe(r`C:\Users\me\jobs\a.dxf`);
    expect(at("C:\\Users\\me\\", "x.dxf"), "a trailing separator on the folder").toBe(r`C:\Users\me\x.dxf`);
    expect(at("C:/Users/me", "x.dxf"), "a forward-slashed folder keeps its style").toBe("C:/Users/me/x.dxf");
  });
  it("MIXED separators in typed text come out in one style", () => {
    expect(at(r`C:\Users\me`, r`jobs/2026\a.dxf`)).toBe(r`C:\Users\me\jobs\2026\a.dxf`);
    expect(at("C:/Users/me", r`jobs\a.dxf`)).toBe("C:/Users/me/jobs/a.dxf");
    expect(at(r`C:\Users\me`, r`D:\jobs/x\y.dxf`), "an absolute path in its own first style").toBe(r`D:\jobs\x\y.dxf`);
    expect(typedTarget(r`C:\Users\me`, "jobs/a.dxf")?.bare).toBe(false);
    expect(typedTarget(r`C:\Users\me`, r`jobs\a.dxf`)?.bare).toBe(false);
  });
  it("a DRIVE path stands as typed, with either separator, or alone", () => {
    expect(typedTarget(r`C:\Users\me`, r`D:\jobs`)).toEqual({ path: r`D:\jobs`, typed: r`D:\jobs`, bare: false });
    expect(at(r`C:\Users\me`, "D:/jobs")).toBe("D:/jobs");
    expect(at(r`C:\Users\me`, "D:"), "a drive alone is its root").toBe("D:\\");
    expect(typedTarget(r`C:\Users\me`, "D:")?.bare).toBe(false);
    expect(at(r`C:\Users\me`, "d:jobs"), "drive-relative, read from the drive's root").toBe(r`d:\jobs`);
  });
  it("⚠ . and .. fold with backslashes, and NEVER above the drive root", () => {
    expect(at(r`C:\Users\me`, r`..\you\.\x.dxf`)).toBe(r`C:\Users\you\x.dxf`);
    expect(at(r`C:\Users`, r`..\..\..\x.dxf`)).toBe(r`C:\x.dxf`);
    expect(at("C:\\", "..")).toBe("C:\\");
    expect(at(r`C:\Users`, r`D:\..\..`)).toBe("D:\\");
  });
  it("one leading separator is the root of the folder's OWN drive", () => {
    expect(at(r`C:\Users\me`, r`\jobs\a.dxf`)).toBe(r`C:\jobs\a.dxf`);
    expect(at(r`C:\Users\me`, "/jobs")).toBe(r`C:\jobs`);
  });
  it("a POSIX folder still reads a typed DRIVE path as one", () => {
    expect(at("/work", r`D:\jobs`)).toBe(r`D:\jobs`);
    expect(at("/work", "D:")).toBe("D:\\");
  });
});

describe("⛔ UNC", () => {
  it("a UNC path stands as typed", () => {
    expect(typedTarget(r`C:\Users\me`, r`\\server\share\jobs\a.dxf`)).toEqual({
      path: r`\\server\share\jobs\a.dxf`,
      typed: r`\\server\share\jobs\a.dxf`,
      bare: false,
    });
    expect(at("/work", r`\\server\share\jobs`), "two backslashes are UNC wherever they are typed").toBe(r`\\server\share\jobs`);
    expect(at(r`C:\Users`, "//server/share/jobs"), "forward-slashed, on a Windows folder").toBe("//server/share/jobs");
  });
  it("a UNC FOLDER takes relative text in its style, and .. stops at the share", () => {
    expect(at(r`\\server\share\jobs`, "a.dxf")).toBe(r`\\server\share\jobs\a.dxf`);
    expect(at(r`\\server\share\jobs`, r`..\..\..\x.dxf`)).toBe(r`\\server\share\x.dxf`);
    expect(at(r`\\server\share`, "..")).toBe(r`\\server\share`);
    expect(at(r`\\server\share\jobs`, r`\top`), "one separator is the share's root").toBe(r`\\server\share\top`);
  });
});

describe("joinIn — a NAME inside a folder, in the folder's style", () => {
  it("POSIX folders join with / as joinPath did", () => {
    expect(joinIn("/work", "plan.dxf")).toBe("/work/plan.dxf");
    expect(joinIn("/work/", "plan.dxf")).toBe("/work/plan.dxf");
    expect(joinIn("/", "plan.dxf")).toBe("/plan.dxf");
    expect(joinIn("/work", r`a\b.dxf`), "a backslash is a name character on POSIX").toBe(r`/work/a\b.dxf`);
  });
  it("Windows folders join in their own separator; a mixed name comes out in one", () => {
    expect(joinIn(r`C:\Users\me`, "plan.dxf")).toBe(r`C:\Users\me\plan.dxf`);
    expect(joinIn("C:\\", "plan.dxf"), "no doubled separator after a drive root").toBe(r`C:\plan.dxf`);
    expect(joinIn("C:/Users/me", "plan.dxf")).toBe("C:/Users/me/plan.dxf");
    expect(joinIn(r`C:\Users\me`, "sub/plan.dxf")).toBe(r`C:\Users\me\sub\plan.dxf`);
    expect(joinIn(r`\\server\share`, "plan.dxf")).toBe(r`\\server\share\plan.dxf`);
  });
});

describe("leafOf — the name the chooser SHOWS", () => {
  it("the last name, in either style", () => {
    expect(leafOf("/work/doors.dxf")).toBe("doors.dxf");
    expect(leafOf(r`C:\Users\me\doors.dxf`)).toBe("doors.dxf");
    expect(leafOf("C:/Users/me/doors.dxf")).toBe("doors.dxf");
    expect(leafOf(r`C:\Users\me/doors.dxf`), "mixed").toBe("doors.dxf");
    expect(leafOf(r`\\server\share\jobs`)).toBe("jobs");
    expect(leafOf("C:\\Users\\me\\"), "a trailing separator").toBe("me");
  });
  it("a ROOT has no name", () => {
    expect(leafOf("/")).toBe("");
    expect(leafOf("C:\\")).toBe("");
    expect(leafOf(r`\\server\share`)).toBe("");
  });
  it("a POSIX name keeps its backslash; a relative path still has a leaf", () => {
    expect(leafOf(r`/work/a\b.dxf`)).toBe(r`a\b.dxf`);
    expect(leafOf("plan.dxf")).toBe("plan.dxf");
    expect(leafOf("sub/plan.dxf")).toBe("plan.dxf");
  });
});
