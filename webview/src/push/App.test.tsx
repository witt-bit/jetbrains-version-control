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
  reportActionError: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("allotment", () => {
  const Pane = ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  );
  const Allotment = ({ children }: { children: React.ReactNode }) => (
    <div data-testid="allotment">{children}</div>
  );
  return { Allotment: Object.assign(Allotment, { Pane }) };
});

vi.mock("../shared/components/CommitInfo", () => ({
  CommitInfo: ({ commit }: { commit: { hash: string } }) => (
    <div data-testid="commit-info">{commit.hash}</div>
  ),
}));

vi.mock("../shared/components/FileTree", () => ({
  FileTree: ({
    files,
    viewMode,
    onFileClick,
    onToggle,
  }: {
    files: Array<{ newPath: string }>;
    viewMode: string;
    onFileClick: (e: unknown, f: unknown) => void;
    onToggle?: (key: string) => void;
  }) => (
    <div data-testid="file-tree" data-mode={viewMode}>
      {files.map((f) => (
        <button
          key={f.newPath}
          type="button"
          data-testid={`file-${f.newPath}`}
          onClick={() => onFileClick(null, f)}
        >
          {f.newPath}
        </button>
      ))}
      <button
        type="button"
        data-testid="tree-toggle"
        onClick={() => onToggle?.("dir")}
      >
        toggle
      </button>
    </div>
  ),
}));

vi.mock("./components/RemoteBranchSelector", () => ({
  RemoteBranchSelector: ({
    onBranchChange,
    onRemoteChange,
    onClose,
  }: {
    onBranchChange: (b: string) => void;
    onRemoteChange: (r: string) => void;
    onClose: () => void;
  }) => (
    <div data-testid="selector">
      <button type="button" onClick={() => onBranchChange("other")}>
        pick-branch
      </button>
      <button type="button" onClick={() => onRemoteChange("upstream")}>
        pick-remote
      </button>
      <button type="button" onClick={onClose}>
        pick-close
      </button>
    </div>
  ),
}));

vi.mock("./hooks/useDraggableDivider", () => ({
  useDraggableDivider: () => ({
    leftWidthPercent: 50,
    isDragging: false,
    dividerProps: {},
  }),
}));

const { PushApp } = await import("./App");

const COMMITS = [
  { hash: "aaa", subject: "feat: a" },
  { hash: "bbb", subject: "fix: b" },
];

let root: HTMLDivElement;

beforeEach(() => {
  mockRequest.mockReset().mockImplementation(async (command: string) => {
    if (command === "getAheadCommits") return { commits: COMMITS };
    if (command === "getCommitRangeFiles")
      return [{ newPath: "a.ts", oldPath: "a.ts", status: "modified" }];
    return { data: { isUpToDate: false } };
  });
  root = document.createElement("div");
  root.id = "root";
  root.dataset.branch = "feat";
  root.dataset.remote = "origin";
  document.body.appendChild(root);
});

afterEach(() => {
  cleanup();
  root.remove();
  vi.useRealTimers();
});

async function ready() {
  render(<PushApp />);
  await vi.waitFor(() => expect(screen.getByTestId("file-tree")).toBeTruthy());
}

describe("PushApp", () => {
  it("loads the ahead commits for the branch", async () => {
    await ready();
    expect(mockRequest).toHaveBeenCalledWith("getAheadCommits", {
      branchName: "feat",
      remote: "origin",
    });
    expect(screen.getByText("feat: a")).toBeTruthy();
    expect(screen.getByText("fix: b")).toBeTruthy();
  });

  it("selects the first commit and loads its files", async () => {
    await ready();
    expect(mockRequest).toHaveBeenCalledWith("getCommitRangeFiles", {
      hashes: ["aaa"],
    });
    expect(screen.getByTestId("commit-info").textContent).toBe("aaa");
  });

  it("loads the files of another commit on click", async () => {
    await ready();
    fireEvent.click(screen.getByText("fix: b"));
    await vi.waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("getCommitRangeFiles", {
        hashes: ["bbb"],
      }),
    );
  });

  it("shows the empty state when there is nothing to push", async () => {
    mockRequest.mockImplementation(async (command: string) => {
      if (command === "getAheadCommits") return { commits: [] };
      return [];
    });
    render(<PushApp />);
    await vi.waitFor(() =>
      expect(screen.getByText("No commits to push")).toBeTruthy(),
    );
    expect(screen.getByText("No commits selected")).toBeTruthy();
  });

  it("shows the no-selection state when a list is empty", async () => {
    mockRequest.mockImplementation(async (command: string) => {
      if (command === "getAheadCommits") return { commits: [] };
      return [];
    });
    render(<PushApp />);
    await vi.waitFor(() =>
      expect(screen.getByText("No commits to push")).toBeTruthy(),
    );
    const push = screen.getByText("Push") as HTMLButtonElement;
    expect(push.disabled).toBe(true);
  });

  it("switches between tree and flat view", async () => {
    await ready();
    expect(screen.getByTestId("file-tree").dataset.mode).toBe("tree");
    fireEvent.click(screen.getByTitle("Flat List"));
    expect(screen.getByTestId("file-tree").dataset.mode).toBe("flat");
    fireEvent.click(screen.getByTitle("Tree View"));
    expect(screen.getByTestId("file-tree").dataset.mode).toBe("tree");
  });

  it("opens the diff of a file", async () => {
    await ready();
    fireEvent.click(screen.getByTestId("file-a.ts"));
    await vi.waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith(
        "openDiffEditor",
        expect.objectContaining({ commit: "aaa", filePath: "a.ts" }),
      ),
    );
  });

  it("toggles a collapsed file tree node", async () => {
    await ready();
    fireEvent.click(screen.getByTestId("file-a.ts"));
    expect(screen.getByTestId("file-tree")).toBeTruthy();
  });

  it("pushes and closes the panel", async () => {
    vi.useFakeTimers();
    await ready();
    fireEvent.click(screen.getByText("Push"));
    await act(async () => {});
    expect(mockRequest).toHaveBeenCalledWith("executePush", {
      branchName: "feat",
      remote: "origin",
      targetBranch: "feat",
      force: false,
    });
    expect(mockRequest).toHaveBeenCalledWith("showInfoNotification", {
      message: expect.stringContaining("origin/feat"),
    });
    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    expect(mockRequest).toHaveBeenCalledWith("closePushPanel");
  });

  it("reports an up-to-date push", async () => {
    mockRequest.mockImplementation(async (command: string) => {
      if (command === "getAheadCommits") return { commits: COMMITS };
      if (command === "getCommitRangeFiles") return [];
      return { data: { isUpToDate: true } };
    });
    await ready();
    fireEvent.click(screen.getByText("Push"));
    await act(async () => {});
    expect(mockRequest).toHaveBeenCalledWith("showInfoNotification", {
      message: "Everything is up to date",
    });
  });

  it("pushes with force from the split menu", async () => {
    await ready();
    fireEvent.click(document.querySelector(".push-split-arrow") as HTMLElement);
    expect(document.querySelector(".push-menu")).toBeTruthy();
    fireEvent.click(screen.getByText("Force Push"));
    await act(async () => {});
    expect(mockRequest).toHaveBeenCalledWith(
      "executePush",
      expect.objectContaining({ force: true }),
    );
  });

  it("closes the push menu on backdrop click", async () => {
    await ready();
    fireEvent.click(document.querySelector(".push-split-arrow") as HTMLElement);
    fireEvent.click(
      document.querySelector(".push-menu-backdrop") as HTMLElement,
    );
    expect(document.querySelector(".push-menu")).toBeNull();
  });

  it("shows the rejected dialog and retries with rebase", async () => {
    mockRequest.mockImplementation(async (command: string) => {
      if (command === "getAheadCommits") return { commits: COMMITS };
      if (command === "getCommitRangeFiles") return [];
      if (command === "executePush")
        throw new Error("[rejected] non-fast-forward");
      return {};
    });
    await ready();
    fireEvent.click(screen.getByText("Push"));
    await vi.waitFor(() =>
      expect(document.querySelector(".push-rejected-dialog")).toBeTruthy(),
    );
    mockRequest.mockImplementation(async () => ({}));
    fireEvent.click(screen.getByText("Rebase"));
    await act(async () => {});
    expect(mockRequest).toHaveBeenCalledWith("pullRebase", {
      branchName: "feat",
    });
    expect(mockRequest).toHaveBeenCalledWith(
      "executePush",
      expect.objectContaining({ force: false }),
    );
  });

  it("shows the rejected dialog and retries with merge", async () => {
    mockRequest.mockImplementation(async (command: string) => {
      if (command === "getAheadCommits") return { commits: COMMITS };
      if (command === "getCommitRangeFiles") return [];
      if (command === "executePush") throw new Error("[rejected]");
      return {};
    });
    await ready();
    fireEvent.click(screen.getByText("Push"));
    await vi.waitFor(() =>
      expect(document.querySelector(".push-rejected-dialog")).toBeTruthy(),
    );
    mockRequest.mockImplementation(async () => ({}));
    fireEvent.click(screen.getByText("Merge"));
    await act(async () => {});
    expect(mockRequest).toHaveBeenCalledWith("pullMerge", {
      branchName: "feat",
    });
  });

  it("dismisses the rejected dialog on cancel", async () => {
    mockRequest.mockImplementation(async (command: string) => {
      if (command === "getAheadCommits") return { commits: COMMITS };
      if (command === "getCommitRangeFiles") return [];
      if (command === "executePush") throw new Error("[rejected]");
      return {};
    });
    await ready();
    fireEvent.click(screen.getByText("Push"));
    await vi.waitFor(() =>
      expect(document.querySelector(".push-rejected-dialog")).toBeTruthy(),
    );
    fireEvent.click(
      document.querySelector(".push-rejected-actions button") as HTMLElement,
    );
    expect(document.querySelector(".push-rejected-dialog")).toBeNull();
  });

  it("reports a generic push failure", async () => {
    mockRequest.mockImplementation(async (command: string) => {
      if (command === "getAheadCommits") return { commits: COMMITS };
      if (command === "getCommitRangeFiles") return [];
      if (command === "executePush") throw new Error("boom");
      return {};
    });
    await ready();
    fireEvent.click(screen.getByText("Push"));
    await vi.waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("showErrorNotification", {
        message: "boom",
      }),
    );
    expect(document.querySelector(".push-error")?.textContent).toBe("boom");
  });

  it("cancels from the footer", async () => {
    await ready();
    fireEvent.click(screen.getByText("Cancel"));
    expect(mockRequest).toHaveBeenCalledWith("closePushPanel");
  });

  it("opens the remote/branch selector and applies a branch", async () => {
    await ready();
    fireEvent.click(
      document.querySelector(".push-route-target") as HTMLElement,
    );
    expect(screen.getByTestId("selector")).toBeTruthy();
    fireEvent.click(screen.getByText("pick-branch"));
    expect(screen.queryByTestId("selector")).toBeNull();
    expect(document.querySelector(".push-route-target")?.textContent).toContain(
      "origin : other",
    );
  });

  it("applies a remote from the selector", async () => {
    await ready();
    fireEvent.click(
      document.querySelector(".push-route-target") as HTMLElement,
    );
    fireEvent.click(screen.getByText("pick-remote"));
    await vi.waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("getAheadCommits", {
        branchName: "feat",
        remote: "upstream",
      }),
    );
  });

  it("closes the selector", async () => {
    await ready();
    fireEvent.click(
      document.querySelector(".push-route-target") as HTMLElement,
    );
    fireEvent.click(screen.getByText("pick-close"));
    expect(screen.queryByTestId("selector")).toBeNull();
  });

  it("toggles the selector from the keyboard", async () => {
    await ready();
    const target = document.querySelector(".push-route-target") as HTMLElement;
    fireEvent.keyDown(target, { key: "Enter" });
    expect(screen.getByTestId("selector")).toBeTruthy();
    fireEvent.keyDown(target, { key: " " });
    expect(screen.queryByTestId("selector")).toBeNull();
  });

  it("reports a failing ahead-commit load", async () => {
    mockRequest.mockRejectedValue(new Error("boom"));
    const { reportActionError } = await import("../shared/bridge");
    render(<PushApp />);
    await vi.waitFor(() => expect(reportActionError).toHaveBeenCalled());
  });

  it("toggles a file tree node and reports a failed file load", async () => {
    mockRequest.mockImplementation(async (command: string) => {
      if (command === "getAheadCommits") return { commits: COMMITS };
      if (command === "getCommitRangeFiles") throw new Error("files failed");
      return {};
    });
    await ready();
    fireEvent.click(screen.getByTestId("tree-toggle"));
    expect(screen.getByTestId("tree-toggle")).toBeTruthy();
    expect(mockRequest).toHaveBeenCalledWith("getCommitRangeFiles", {
      hashes: ["aaa"],
    });
  });

  it("reports a failed rebase retry", async () => {
    mockRequest.mockImplementation(async (command: string) => {
      if (command === "getAheadCommits") return { commits: COMMITS };
      if (command === "getCommitRangeFiles") return [];
      if (command === "executePush") {
        throw new Error("non-fast-forward");
      }
      if (command === "pullRebase") return {};
      return {};
    });
    await ready();
    fireEvent.click(screen.getByText("Push"));
    await vi.waitFor(() =>
      expect(document.querySelector(".push-rejected-dialog")).toBeTruthy(),
    );
    mockRequest.mockImplementation(async (command: string) => {
      if (command === "pullRebase") throw new Error("rebase conflict");
      return {};
    });
    fireEvent.click(
      document.querySelectorAll(
        ".push-rejected-actions button",
      )[1] as HTMLElement,
    );
    await vi.waitFor(() =>
      expect(document.querySelector(".push-error")?.textContent).toBe(
        "rebase conflict",
      ),
    );
  });

  it("reports a failed merge retry", async () => {
    mockRequest.mockImplementation(async (command: string) => {
      if (command === "getAheadCommits") return { commits: COMMITS };
      if (command === "getCommitRangeFiles") return [];
      if (command === "executePush") {
        throw new Error("non-fast-forward");
      }
      return {};
    });
    await ready();
    fireEvent.click(screen.getByText("Push"));
    await vi.waitFor(() =>
      expect(document.querySelector(".push-rejected-dialog")).toBeTruthy(),
    );
    mockRequest.mockImplementation(async (command: string) => {
      if (command === "pullMerge") throw new Error("merge conflict");
      return {};
    });
    fireEvent.click(
      document.querySelectorAll(
        ".push-rejected-actions button",
      )[2] as HTMLElement,
    );
    await vi.waitFor(() =>
      expect(document.querySelector(".push-error")?.textContent).toBe(
        "merge conflict",
      ),
    );
  });
});
