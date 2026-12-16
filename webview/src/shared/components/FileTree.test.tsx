import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DiffFile } from "../types/git";
import { buildFileTree, collectVisibleFilePaths, FileTree } from "./FileTree";

afterEach(cleanup);

function file(
  newPath: string,
  status: DiffFile["status"] = "modified",
  oldPath = newPath,
): DiffFile {
  return { newPath, oldPath, status, isBinary: false };
}

const FILES = [
  file("src/app.ts"),
  file("src/util.ts"),
  file("src/components/Button.tsx", "added"),
  file("README.md"),
];

describe("buildFileTree", () => {
  it("groups files under their directories and counts the files below", () => {
    const tree = buildFileTree(FILES);
    // Folders first, files after, each sorted by name.
    expect(tree.map((n) => n.name)).toEqual(["src", "README.md"]);
    const src = tree[0];
    expect(src.fileCount).toBe(3);
    expect(src.children.map((n) => n.name)).toEqual([
      "components",
      "app.ts",
      "util.ts",
    ]);
  });

  it("compacts a directory chain that has only one child directory", () => {
    const tree = buildFileTree([file("a/b/c/d.ts")]);
    expect(tree).toHaveLength(1);
    expect(tree[0].name).toBe("a/b/c");
    expect(tree[0].children[0].name).toBe("d.ts");
    // The compacted folder keeps the path of its deepest segment.
    expect(tree[0].fullPath).toBe("a/b/c");
  });

  it("does not compact a directory that also holds a file", () => {
    const tree = buildFileTree([file("a/b.ts"), file("a/c/d.ts")]);
    expect(tree[0].name).toBe("a");
    expect(tree[0].children.map((n) => n.name)).toEqual(["c", "b.ts"]);
  });

  it("returns an empty tree for no files", () => {
    expect(buildFileTree([])).toEqual([]);
  });

  it("handles a file at the repository root", () => {
    const tree = buildFileTree([file("Makefile")]);
    expect(tree).toHaveLength(1);
    expect(tree[0].name).toBe("Makefile");
    expect(tree[0].fullPath).toBe("Makefile");
    expect(tree[0].isLeaf).toBe(true);
    expect(tree[0].fileCount).toBe(1);
  });

  it("sorts directories before files case-insensitively", () => {
    const tree = buildFileTree([file("z.ts"), file("A.ts"), file("dir/x.ts")]);
    expect(tree.map((n) => n.name)).toEqual(["dir", "A.ts", "z.ts"]);
  });

  it("uses the new path for a renamed file", () => {
    const tree = buildFileTree([file("new/name.ts", "renamed", "old/name.ts")]);
    expect(tree[0].name).toBe("new");
    expect(tree[0].children[0].name).toBe("name.ts");
  });
});

describe("collectVisibleFilePaths", () => {
  it("returns every file in render order when nothing is collapsed", () => {
    const tree = buildFileTree(FILES);
    expect(collectVisibleFilePaths(tree, {})).toEqual([
      "src/components/Button.tsx",
      "src/app.ts",
      "src/util.ts",
      "README.md",
    ]);
  });

  it("skips the files below a collapsed directory", () => {
    const tree = buildFileTree(FILES);
    expect(collectVisibleFilePaths(tree, { src: true })).toEqual(["README.md"]);
  });

  it("skips a nested collapsed directory", () => {
    const tree = buildFileTree(FILES);
    expect(collectVisibleFilePaths(tree, { "src/components": true })).toEqual([
      "src/app.ts",
      "src/util.ts",
      "README.md",
    ]);
  });
});

function renderTree(
  props: Partial<React.ComponentProps<typeof FileTree>> = {},
) {
  const onFileClick = vi.fn();
  const onToggle = vi.fn();
  render(
    <FileTree
      files={FILES}
      viewMode="tree"
      selectedFiles={[]}
      onFileClick={onFileClick}
      onToggle={onToggle}
      {...props}
    />,
  );
  return { onFileClick, onToggle };
}

describe("FileTree tree view", () => {
  it("renders directory rows with a file count", () => {
    renderTree();
    expect(screen.getByText("src")).toBeTruthy();
    expect(screen.getByText("3 files")).toBeTruthy();
    expect(screen.getByText("1 file")).toBeTruthy();
  });

  it("renders the files below their directories", () => {
    renderTree();
    expect(screen.getByText("app.ts")).toBeTruthy();
    expect(screen.getByText("Button.tsx")).toBeTruthy();
    expect(screen.getByText("README.md")).toBeTruthy();
  });

  it("toggles a directory on click", () => {
    const { onToggle } = renderTree();
    fireEvent.click(screen.getByText("src"));
    expect(onToggle).toHaveBeenCalledWith("src");
  });

  it("hides the files below a collapsed directory", () => {
    renderTree({ collapsed: { src: true } });
    expect(screen.queryByText("app.ts")).toBeNull();
    expect(screen.getByText("README.md")).toBeTruthy();
  });

  it("passes the file to the click handler", () => {
    const { onFileClick } = renderTree();
    fireEvent.click(screen.getByText("app.ts"));
    expect(onFileClick).toHaveBeenCalledTimes(1);
    expect(onFileClick.mock.calls[0][1].newPath).toBe("src/app.ts");
  });

  it("marks selected files", () => {
    renderTree({ selectedFiles: ["src/app.ts"] });
    const selected = document.querySelectorAll(".selectable-row.selected");
    expect(selected).toHaveLength(1);
    expect(selected[0].textContent).toContain("app.ts");
  });

  it("opens the context menu for a file", () => {
    const onFileContextMenu = vi.fn();
    renderTree({ onFileContextMenu });
    fireEvent.contextMenu(screen.getByText("app.ts"));
    expect(onFileContextMenu).toHaveBeenCalledTimes(1);
  });

  it("does not open a context menu for a directory", () => {
    const onFileContextMenu = vi.fn();
    renderTree({ onFileContextMenu });
    fireEvent.contextMenu(screen.getByText("src"));
    expect(onFileContextMenu).not.toHaveBeenCalled();
  });

  it("colors a file by its status", () => {
    renderTree();
    const added = screen.getByText("Button.tsx").parentElement;
    expect(added?.style.color).toBe("rgb(106, 135, 89)");
    const modified = screen.getByText("app.ts").parentElement;
    expect(modified?.style.color).toBe("rgb(104, 151, 187)");
  });

  it("lets the caller override the status color", () => {
    renderTree({ statusColorOverride: () => "rgb(1, 2, 3)" });
    expect(screen.getByText("app.ts").parentElement?.style.color).toBe(
      "rgb(1, 2, 3)",
    );
  });

  it("renders extra columns per file", () => {
    renderTree({
      renderExtraColumns: (f: DiffFile) => (
        <span data-testid="extra">{f.status}</span>
      ),
    });
    expect(screen.getAllByTestId("extra")).toHaveLength(4);
  });

  it("renders the directory extra instead of the file count", () => {
    renderTree({
      renderDirExtra: () => <span data-testid="dir-extra">extra</span>,
    });
    expect(screen.getAllByTestId("dir-extra")).toHaveLength(2);
    expect(screen.queryByText("3 files")).toBeNull();
  });

  it("indents deeper rows further", () => {
    renderTree();
    const top = screen.getByText("app.ts").parentElement as HTMLElement;
    const nested = screen.getByText("Button.tsx").parentElement as HTMLElement;
    expect(top.style.paddingLeft).toBe("28px");
    expect(nested.style.paddingLeft).toBe("44px");
  });

  it("does not fire a click for a directory toggle without onToggle", () => {
    render(
      <FileTree
        files={FILES}
        viewMode="tree"
        selectedFiles={[]}
        onFileClick={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByText("src"));
    expect(screen.getByText("app.ts")).toBeTruthy();
  });
});

describe("FileTree flat view", () => {
  it("lists every file sorted by name with the directory as a hint", () => {
    renderTree({ viewMode: "flat" });
    const rows = Array.from(document.querySelectorAll(".selectable-row"));
    expect(rows.map((r) => r.textContent)).toEqual([
      "app.tssrc",
      "Button.tsxsrc/components",
      "README.md",
      "util.tssrc",
    ]);
  });

  it("still reports clicks and selection in flat view", () => {
    const { onFileClick } = renderTree({
      viewMode: "flat",
      selectedFiles: ["src/util.ts"],
    });
    fireEvent.click(screen.getByText("util.ts"));
    expect(onFileClick.mock.calls[0][1].newPath).toBe("src/util.ts");
    expect(document.querySelectorAll(".selectable-row.selected")).toHaveLength(
      1,
    );
  });
});
