import { afterEach, describe, expect, it } from "vitest";
import {
  gridArrowTarget,
  readRepositoryLayout,
  repositoryFolderGroups,
  repositoryParentFolder,
  saveRepositoryLayout,
} from "@/features/repository/repository-folder-grid";

describe("folder grid", () => {
  afterEach(() => localStorage.removeItem("gitdesktop:repositories-layout-v1"));
  it("defaults to grid and stores the explicit layout and group folds", () => {
    expect(readRepositoryLayout()).toEqual({
      layout: "grid",
      collapsedFolders: [],
    });
    expect(
      saveRepositoryLayout({ layout: "list", collapsedFolders: ["/work/a"] }),
    ).toBe(true);
    expect(readRepositoryLayout()).toEqual({
      layout: "list",
      collapsedFolders: ["/work/a"],
    });
    localStorage.setItem("gitdesktop:repositories-layout-v1", "broken");
    expect(readRepositoryLayout().layout).toBe("grid");
  });
  it("groups by full parent path, Windows slash/case, and preserves separate clones", () => {
    const paths = [
      "/a/work/z",
      "/b/work/z",
      "/a/work/A",
      String.raw`C:\Work\foo`,
      "c:/work/bar",
      "D:/work/foo",
      String.raw`\\server\share\repo`,
    ];
    const groups = repositoryFolderGroups(
      paths.map((path) => ({
        path,
        name: path.split(/[/\\]/).at(-1)!,
        lastOpenedAt: "",
      })),
    );
    expect(groups.map((g) => g.key)).toEqual(
      expect.arrayContaining([
        "/a/work",
        "/b/work",
        "c:/work",
        "d:/work",
        "//server/share",
      ]),
    );
    expect(groups.find((g) => g.key === "c:/work")?.repos).toHaveLength(2);
    expect(
      groups.find((g) => g.key === "/a/work")?.repos.map((repo) => repo.name),
    ).toEqual(["A", "z"]);
    expect(repositoryParentFolder("/repo").path).toBe("/");
    expect(repositoryParentFolder(String.raw`C:\repo`).path).toBe("C:/");
  });
  it("navigates by actual rendered column and crosses uneven folder rows", () => {
    const r = (left: number, top: number) => ({
      left,
      top,
      width: 100,
      height: 50,
    });
    const rects = [
      r(0, 0),
      r(110, 0),
      r(220, 0),
      r(0, 60),
      r(110, 60),
      r(0, 180),
      r(110, 180),
      r(220, 180),
    ];
    expect(gridArrowTarget(rects, 1, "ArrowDown")).toBe(4);
    expect(gridArrowTarget(rects, 2, "ArrowDown")).toBe(4);
    expect(gridArrowTarget(rects, 4, "ArrowDown")).toBe(6);
    expect(gridArrowTarget(rects, 6, "ArrowUp")).toBe(4);
    expect(gridArrowTarget(rects, 4, "ArrowRight")).toBe(5);
    expect(gridArrowTarget(rects, 5, "ArrowLeft")).toBe(4);
    expect(gridArrowTarget(rects, 1, "ArrowLeft")).toBe(0);
    expect(gridArrowTarget(rects, 0, "ArrowUp")).toBe(0);
    expect(gridArrowTarget([], 0, "ArrowDown")).toBe(-1);
  });
});
