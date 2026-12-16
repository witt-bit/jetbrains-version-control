import { describe, expect, it } from "vitest";
import type { DiffFile } from "../types/git";
import { buildFileTree, collectVisibleFilePaths } from "./FileTree";

const file = (newPath: string, oldPath = newPath): DiffFile => ({
  newPath,
  oldPath,
  status: "modified",
  isBinary: false,
});

describe("buildFileTree", () => {
  it("groups files by directory and sorts directories before files", () => {
    const roots = buildFileTree([
      file("src/b.ts"),
      file("README.md"),
      file("src/a.ts"),
    ]);

    expect(roots.map((n) => n.name)).toEqual(["src", "README.md"]);
    expect(roots[0].children.map((n) => n.name)).toEqual(["a.ts", "b.ts"]);
    expect(roots[0].fileCount).toBe(2);
  });

  it("compacts a single-child directory chain into one row", () => {
    const roots = buildFileTree([file("src/deep/nested/a.ts")]);
    expect(roots).toHaveLength(1);
    expect(roots[0].name).toBe("src/deep/nested");
    expect(roots[0].children.map((n) => n.name)).toEqual(["a.ts"]);
  });

  it("does not compact a chain whose last child is a file", () => {
    const roots = buildFileTree([file("src/a.ts")]);
    expect(roots[0].name).toBe("src");
    expect(roots[0].children[0].name).toBe("a.ts");
  });

  it("uses the new path for a file, falling back to the old path", () => {
    const roots = buildFileTree([
      { newPath: "", oldPath: "gone/x.ts", status: "deleted", isBinary: false },
    ]);
    expect(roots[0].name).toBe("gone");
    expect(roots[0].children[0].name).toBe("x.ts");
  });

  it("counts files across nested directories", () => {
    const roots = buildFileTree([
      file("src/a.ts"),
      file("src/sub/b.ts"),
      file("docs/c.md"),
    ]);
    expect(roots.reduce((sum, n) => sum + n.fileCount, 0)).toBe(3);
  });
});

describe("collectVisibleFilePaths", () => {
  it("lists every leaf in render order when nothing is collapsed", () => {
    const tree = buildFileTree([file("src/b.ts"), file("src/a.ts")]);
    expect(collectVisibleFilePaths(tree, {})).toEqual(["src/a.ts", "src/b.ts"]);
  });

  it("skips the leaves of a collapsed directory", () => {
    const tree = buildFileTree([file("src/a.ts"), file("src/b.ts")]);
    expect(collectVisibleFilePaths(tree, { src: true })).toEqual([]);
  });

  it("keeps sibling directories visible when only one is collapsed", () => {
    const tree = buildFileTree([
      file("src/a.ts"),
      file("docs/readme.md"),
      file("docs/guide.md"),
    ]);
    expect(collectVisibleFilePaths(tree, { docs: true })).toEqual(["src/a.ts"]);
  });

  it("returns nothing for an empty file list", () => {
    expect(collectVisibleFilePaths([], {})).toEqual([]);
  });
});
