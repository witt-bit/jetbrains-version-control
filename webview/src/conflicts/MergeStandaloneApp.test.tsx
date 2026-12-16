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

vi.mock("./components/MergeContainer", () => ({
  MergeContainer: ({
    activeBlockId,
    onClearActive,
  }: {
    activeBlockId?: string;
    onClearActive: () => void;
  }) => (
    <div data-testid="merge-container">
      <span data-testid="active">{activeBlockId ?? "none"}</span>
      <button type="button" onClick={onClearActive}>
        clear
      </button>
    </div>
  ),
}));

vi.mock("./utils/merge-logic", () => ({
  parseMergeBlocks: () => [
    {
      id: "b1",
      state: "conflict",
      baseLines: [],
      leftLines: ["l"],
      rightLines: ["r"],
      resultLines: ["l"],
      isResolved: false,
      leftAccepted: false,
      rightAccepted: false,
      leftSkipped: false,
      rightSkipped: false,
    },
    {
      id: "b2",
      state: "conflict",
      baseLines: [],
      leftLines: ["l2"],
      rightLines: ["r2"],
      resultLines: ["l2"],
      isResolved: false,
      leftAccepted: false,
      rightAccepted: false,
      leftSkipped: false,
      rightSkipped: false,
    },
    {
      id: "b3",
      state: "equal",
      baseLines: [],
      leftLines: ["same"],
      rightLines: ["same"],
      resultLines: ["same"],
      isResolved: false,
      leftAccepted: false,
      rightAccepted: false,
      leftSkipped: false,
      rightSkipped: false,
    },
  ],
}));

const { MergeStandaloneApp } = await import("./MergeStandaloneApp");
const { useMergeStore } = await import("../shared/store/merge-store");

let root: HTMLDivElement;

beforeEach(() => {
  mockRequest.mockReset().mockImplementation(async (command: string) => {
    if (command === "getFileVersions")
      return { base: "", ours: "", theirs: "", language: "typescript" };
    if (command === "confirmCancelMerge") return { confirmed: true };
    return undefined;
  });
  useMergeStore.setState({
    blocks: [],
    isDirty: false,
    language: "typescript",
    error: null,
  });
  root = document.createElement("div");
  root.id = "root";
  root.dataset.file = "src/a.ts";
  document.body.appendChild(root);
});

afterEach(() => {
  cleanup();
  root.remove();
});

async function ready() {
  render(<MergeStandaloneApp />);
  await vi.waitFor(() =>
    expect(screen.getByTestId("merge-container")).toBeTruthy(),
  );
}

describe("MergeStandaloneApp", () => {
  it("shows the loading state first", () => {
    mockRequest.mockReturnValue(new Promise(() => {}));
    render(<MergeStandaloneApp />);
    expect(screen.getByText("Loading merge editor...")).toBeTruthy();
  });

  it("loads the file versions and shows the path", async () => {
    await ready();
    expect(mockRequest).toHaveBeenCalledWith("getFileVersions", {
      filePath: "src/a.ts",
    });
    expect(screen.getByText("src/a.ts")).toBeTruthy();
  });

  it("reports a missing file path", async () => {
    root.dataset.file = "";
    render(<MergeStandaloneApp />);
    await vi.waitFor(() =>
      expect(screen.getByText("Missing merge file path.")).toBeTruthy(),
    );
  });

  it("shows a load failure", async () => {
    mockRequest.mockRejectedValue(new Error("boom"));
    render(<MergeStandaloneApp />);
    await vi.waitFor(() => expect(screen.getByText("boom")).toBeTruthy());
  });

  it("shows the change and conflict stats", async () => {
    await ready();
    expect(screen.getByText("2 changes · 2 conflicts")).toBeTruthy();
  });

  it("cycles through conflicts with next and previous", async () => {
    await ready();
    const [prev, next] = Array.from(
      document.querySelectorAll("button"),
    ) as HTMLButtonElement[];
    fireEvent.click(next);
    expect(screen.getByTestId("active").textContent).toBe("b1");
    fireEvent.click(next);
    expect(screen.getByTestId("active").textContent).toBe("b2");
    fireEvent.click(next);
    expect(screen.getByTestId("active").textContent).toBe("b1");
    fireEvent.click(prev);
    expect(screen.getByTestId("active").textContent).toBe("b2");
  });

  it("clears the active conflict", async () => {
    await ready();
    const [, next] = Array.from(
      document.querySelectorAll("button"),
    ) as HTMLButtonElement[];
    fireEvent.click(next);
    fireEvent.click(screen.getByText("clear"));
    expect(screen.getByTestId("active").textContent).toBe("none");
  });

  it("disables apply until every conflict is resolved", async () => {
    await ready();
    expect((screen.getByText("Apply") as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("applies the merged content and closes", async () => {
    await ready();
    useMergeStore.setState({
      blocks: useMergeStore
        .getState()
        .blocks.map((b) => ({ ...b, isResolved: true })),
    });
    await act(async () => {});
    fireEvent.click(screen.getByText("Apply"));
    await act(async () => {});
    expect(mockRequest).toHaveBeenCalledWith("saveMergedContent", {
      filePath: "src/a.ts",
      content: expect.any(String),
    });
    expect(mockRequest).toHaveBeenCalledWith("stageFile", {
      filePath: "src/a.ts",
    });
    expect(mockRequest).toHaveBeenCalledWith("openFile", {
      filePath: "src/a.ts",
    });
    expect(mockRequest).toHaveBeenCalledWith("closeMergeEditor", {
      filePath: "src/a.ts",
    });
  });

  it("reports a failing apply", async () => {
    await ready();
    useMergeStore.setState({
      blocks: useMergeStore
        .getState()
        .blocks.map((b) => ({ ...b, isResolved: true })),
    });
    mockRequest.mockImplementation(async (command: string) => {
      if (command === "saveMergedContent") throw new Error("disk full");
      return undefined;
    });
    await act(async () => {});
    fireEvent.click(screen.getByText("Apply"));
    await act(async () => {});
    expect(screen.getByText("Apply failed: disk full")).toBeTruthy();
  });

  it("closes without confirming when the file is clean", async () => {
    await ready();
    fireEvent.click(screen.getByText("Cancel"));
    await act(async () => {});
    expect(mockRequest).not.toHaveBeenCalledWith("confirmCancelMerge", {
      filePath: "src/a.ts",
      hasChanges: true,
    });
    expect(mockRequest).toHaveBeenCalledWith("closeMergeEditor", {
      filePath: "src/a.ts",
    });
  });

  it("asks before discarding a dirty file", async () => {
    await ready();
    await act(async () => {
      useMergeStore.setState({ isDirty: true });
    });
    fireEvent.click(screen.getByText("Cancel"));
    await act(async () => {});
    expect(mockRequest).toHaveBeenCalledWith("confirmCancelMerge", {
      filePath: "src/a.ts",
      hasChanges: true,
    });
    expect(mockRequest).toHaveBeenCalledWith("closeMergeEditor", {
      filePath: "src/a.ts",
    });
  });

  it("keeps the editor open when the discard is declined", async () => {
    await ready();
    await act(async () => {
      useMergeStore.setState({ isDirty: true });
    });
    mockRequest.mockImplementation(async (command: string) => {
      if (command === "confirmCancelMerge") return { confirmed: false };
      return undefined;
    });
    fireEvent.click(screen.getByText("Cancel"));
    await act(async () => {});
    expect(mockRequest).not.toHaveBeenCalledWith("closeMergeEditor", {
      filePath: "src/a.ts",
    });
  });

  it("accepts all left and right", async () => {
    await ready();
    const before = useMergeStore.getState().blocks;
    fireEvent.click(screen.getByText("Accept Left"));
    expect(useMergeStore.getState().blocks).not.toBe(before);
    fireEvent.click(screen.getByText("Accept Right"));
    expect(useMergeStore.getState().blocks.length).toBe(before.length);
  });
});
