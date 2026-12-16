import { describe, expect, it } from "vitest";
import { displayPath, fileMatchesPath } from "./filePaths";
import type { DiffFile } from "./types/git";

const modified: DiffFile = {
  oldPath: "src/a.ts",
  newPath: "src/a.ts",
  status: "modified",
  isBinary: false,
};

const renamed: DiffFile = {
  oldPath: "src/old.ts",
  newPath: "src/new.ts",
  status: "renamed",
  isBinary: false,
};

const deleted: DiffFile = {
  oldPath: "src/gone.ts",
  newPath: "",
  status: "deleted",
  isBinary: false,
};

describe("fileMatchesPath", () => {
  it("matches a plain file by its path", () => {
    expect(fileMatchesPath(modified, "src/a.ts")).toBe(true);
    expect(fileMatchesPath(modified, "src/b.ts")).toBe(false);
  });

  it("matches a renamed file by both its old and its new path", () => {
    expect(fileMatchesPath(renamed, "src/new.ts")).toBe(true);
    expect(fileMatchesPath(renamed, "src/old.ts")).toBe(true);
  });

  it("matches a deleted file by the path it had", () => {
    expect(fileMatchesPath(deleted, "src/gone.ts")).toBe(true);
  });
});

describe("displayPath", () => {
  it("prefers the new path and falls back to the old one", () => {
    expect(displayPath(renamed)).toBe("src/new.ts");
    expect(displayPath(deleted)).toBe("src/gone.ts");
  });
});
