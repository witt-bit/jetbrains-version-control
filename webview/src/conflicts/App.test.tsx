import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockRequest = vi.fn();

vi.mock("../shared/bridge", () => ({
  bridge: {
    request: (...args: unknown[]) => mockRequest(...args),
    onEvent: () => () => {},
  },
}));

vi.mock("../shared/components/FileTree", () => ({
  buildFileTree: (files: Array<{ newPath: string }>) => files,
  collectVisibleFilePaths: (files: Array<{ newPath: string }>) =>
    files.map((f) => f.newPath),
  STATUS_COLORS: { conflicts: "red" },
  FileTree: ({
    files,
    viewMode,
    selectedFiles,
    onFileClick,
    onFileDoubleClick,
    onToggle,
    renderExtraColumns,
    statusColorOverride,
  }: {
    files: Array<{ newPath: string; oldPath: string }>;
    viewMode: string;
    selectedFiles: string[];
    onFileClick: (e: React.MouseEvent, f: unknown) => void;
    onFileDoubleClick?: (f: unknown) => void;
    onToggle?: (key: string) => void;
    renderExtraColumns?: (f: unknown) => React.ReactNode;
    statusColorOverride?: (f: unknown) => string;
  }) => (
    <div data-testid="tree" data-mode={viewMode}>
      <button
        type="button"
        data-testid="toggle"
        onClick={() => onToggle?.("src")}
      >
        toggle
      </button>
      <span data-testid="color">
        {statusColorOverride?.(files[0] ?? { newPath: "" })}
      </span>
      {files.map((f) => (
        <button
          key={f.newPath}
          type="button"
          data-testid={`f-${f.newPath}`}
          data-selected={selectedFiles.includes(f.newPath)}
          onClick={(e) => onFileClick(e, f)}
          onDoubleClick={() => onFileDoubleClick?.(f)}
        >
          {f.newPath}
          {renderExtraColumns?.(f)}
        </button>
      ))}
    </div>
  ),
}));

const { ConflictsApp } = await import("./App");

const FILES = ["src/a.ts", "src/b.ts", "c.ts"];

beforeEach(() => {
  mockRequest.mockReset().mockImplementation(async (command: string) => {
    if (command === "getMergeState")
      return {
        isMerging: true,
        mergeMsg: "Merge branch 'feature' into main",
      };
    if (command === "getConflictFiles") return [...FILES];
    return undefined;
  });
});

afterEach(() => {
  cleanup();
});

async function ready() {
  render(<ConflictsApp />);
  await vi.waitFor(() => expect(screen.getByTestId("tree")).toBeTruthy());
}

function selected() {
  return Array.from(document.querySelectorAll("[data-selected='true']")).map(
    (el) => el.getAttribute("data-testid"),
  );
}

describe("ConflictsApp", () => {
  it("shows the loading state first", () => {
    mockRequest.mockReturnValue(new Promise(() => {}));
    render(<ConflictsApp />);
    expect(screen.getByText("Loading...")).toBeTruthy();
  });

  it("renders the merge branch line and the file count", async () => {
    await ready();
    expect(screen.getByText("Merging branch feature into main")).toBeTruthy();
    expect(screen.getByText("3 files with conflicts")).toBeTruthy();
  });

  it("falls back to the generic merge state without a message", async () => {
    mockRequest.mockImplementation(async (command: string) => {
      if (command === "getMergeState") return { isMerging: true };
      return [];
    });
    render(<ConflictsApp />);
    await vi.waitFor(() =>
      expect(screen.getByText("Merge in progress")).toBeTruthy(),
    );
  });

  it("says no merge is in progress when there is none", async () => {
    mockRequest.mockImplementation(async (command: string) => {
      if (command === "getMergeState") return { isMerging: false };
      return [];
    });
    render(<ConflictsApp />);
    await vi.waitFor(() =>
      expect(screen.getByText("No merge in progress")).toBeTruthy(),
    );
    expect(screen.getByText("All conflicts resolved")).toBeTruthy();
  });

  it("renders the three column headers", async () => {
    await ready();
    expect(screen.getByText("Name")).toBeTruthy();
    expect(screen.getByText("Yours")).toBeTruthy();
    expect(screen.getByText("Theirs")).toBeTruthy();
  });

  it("selects a single file on click", async () => {
    await ready();
    fireEvent.click(screen.getByTestId("f-c.ts"));
    expect(selected()).toEqual(["f-c.ts"]);
  });

  it("toggles a file with the modifier key", async () => {
    await ready();
    fireEvent.click(screen.getByTestId("f-c.ts"));
    fireEvent.click(screen.getByTestId("f-src/b.ts"), { ctrlKey: true });
    expect(selected()).toEqual(["f-src/b.ts", "f-c.ts"]);
    fireEvent.click(screen.getByTestId("f-c.ts"), { metaKey: true });
    expect(selected()).toEqual(["f-src/b.ts"]);
  });

  it("extends the selection with Shift+click", async () => {
    await ready();
    fireEvent.click(screen.getByTestId("f-c.ts"));
    fireEvent.click(screen.getByTestId("f-src/b.ts"), { shiftKey: true });
    expect(selected()).toHaveLength(2);
  });

  it("disables the action buttons without a selection", async () => {
    await ready();
    for (const label of ["Accept Yours", "Accept Theirs", "Merge..."]) {
      expect((screen.getByText(label) as HTMLButtonElement).disabled).toBe(
        true,
      );
    }
    fireEvent.click(screen.getByTestId("f-c.ts"));
    expect(
      (screen.getByText("Accept Yours") as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it("accepts yours for the selected files", async () => {
    await ready();
    fireEvent.click(screen.getByTestId("f-c.ts"));
    fireEvent.click(screen.getByTestId("f-src/b.ts"), { ctrlKey: true });
    fireEvent.click(screen.getByText("Accept Yours"));
    await act(async () => {});
    expect(mockRequest).toHaveBeenCalledWith("acceptOurs", {
      filePath: "c.ts",
    });
    expect(mockRequest).toHaveBeenCalledWith("acceptOurs", {
      filePath: "src/b.ts",
    });
    expect(screen.queryByTestId("f-c.ts")).toBeNull();
    expect(screen.getByTestId("f-src/a.ts")).toBeTruthy();
  });

  it("accepts theirs for the selected files", async () => {
    await ready();
    fireEvent.click(screen.getByTestId("f-c.ts"));
    fireEvent.click(screen.getByText("Accept Theirs"));
    await act(async () => {});
    expect(mockRequest).toHaveBeenCalledWith("acceptTheirs", {
      filePath: "c.ts",
    });
    expect(screen.queryByTestId("f-c.ts")).toBeNull();
  });

  it("opens the merge editor for the first selected file", async () => {
    await ready();
    fireEvent.click(screen.getByTestId("f-c.ts"));
    fireEvent.click(screen.getByText("Merge..."));
    await act(async () => {});
    expect(mockRequest).toHaveBeenCalledWith("openMergeEditor", {
      file: "c.ts",
    });
  });

  it("opens the merge editor on double click", async () => {
    await ready();
    fireEvent.doubleClick(screen.getByTestId("f-c.ts"));
    await act(async () => {});
    expect(mockRequest).toHaveBeenCalledWith("openMergeEditor", {
      file: "c.ts",
    });
  });

  it("switches to a flat list when directory grouping is unchecked", async () => {
    await ready();
    expect(screen.getByTestId("tree").dataset.mode).toBe("tree");
    fireEvent.click(screen.getByLabelText("Group files by directory"));
    expect(screen.getByTestId("tree").dataset.mode).toBe("flat");
  });

  it("shows the all-resolved state after the last file is accepted", async () => {
    mockRequest.mockImplementation(async (command: string) => {
      if (command === "getMergeState") return { isMerging: true };
      if (command === "getConflictFiles") return ["c.ts"];
      return undefined;
    });
    render(<ConflictsApp />);
    await vi.waitFor(() => expect(screen.getByTestId("tree")).toBeTruthy());
    fireEvent.click(screen.getByTestId("f-c.ts"));
    fireEvent.click(screen.getByText("Accept Yours"));
    await act(async () => {});
    expect(screen.getByText("All conflicts resolved")).toBeTruthy();
  });

  it("falls back to the generic state for an unrecognised merge message", async () => {
    mockRequest.mockImplementation(async (command: string) => {
      if (command === "getMergeState")
        return { isMerging: true, mergeMsg: "custom message" };
      if (command === "getConflictFiles") return [...FILES];
      return undefined;
    });
    await ready();
    expect(screen.getByText("Merge in progress")).toBeTruthy();
  });

  it("selects a single file when Shift+clicking without an anchor", async () => {
    await ready();
    fireEvent.click(screen.getByTestId("f-c.ts"), { shiftKey: true });
    expect(selected()).toEqual(["f-c.ts"]);
  });

  it("falls back to a single selection when the anchor is gone", async () => {
    await ready();
    fireEvent.click(screen.getByTestId("f-c.ts"));
    fireEvent.click(screen.getByText("Accept Yours"));
    await act(async () => {});
    fireEvent.click(screen.getByTestId("f-src/a.ts"), { shiftKey: true });
    expect(selected()).toEqual(["f-src/a.ts"]);
  });

  it("toggles a tree node and renders the extra columns", async () => {
    await ready();
    fireEvent.click(screen.getByTestId("toggle"));
    expect(screen.getByTestId("color").textContent).toBe("red");
    expect(screen.getAllByText("Conflicts").length).toBeGreaterThan(0);
  });
});
