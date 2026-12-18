import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockRequest = vi.fn();
const storage = new Map<string, string>();

vi.mock("../../shared/bridge", () => ({
  bridge: {
    request: (...args: unknown[]) => mockRequest(...args),
    onEvent: () => () => {},
  },
}));

const { CommitMessageArea } = await import("./CommitMessageArea");
const { useCommitStore } = await import("../../shared/store/commit-store");

const storeActions = {
  setCommitMessage: vi.fn(),
  setAmend: vi.fn(),
  commit: vi.fn().mockResolvedValue(true),
  generateCommitMessage: vi.fn().mockResolvedValue(undefined),
  cancelCommitMessage: vi.fn().mockResolvedValue(undefined),
  chooseAiModel: vi.fn().mockResolvedValue(undefined),
};

beforeEach(() => {
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
    clear: () => storage.clear(),
  });
  storage.clear();
  mockRequest.mockReset().mockResolvedValue([]);
  for (const fn of Object.values(storeActions)) fn.mockClear();
  useCommitStore.setState({
    commitMessage: "",
    amend: false,
    loading: false,
    selectedFiles: new Set<string>(),
    aiGenerating: false,
    ...storeActions,
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function textarea() {
  return screen.getByPlaceholderText("Commit message") as HTMLTextAreaElement;
}

function commitButton() {
  return screen.getByText("Commit") as HTMLButtonElement;
}

describe("CommitMessageArea", () => {
  it("renders the stored message", () => {
    useCommitStore.setState({ commitMessage: "feat: x" });
    render(<CommitMessageArea />);
    expect(textarea().value).toBe("feat: x");
  });

  it("forwards typing to the store", () => {
    render(<CommitMessageArea />);
    fireEvent.change(textarea(), { target: { value: "fix" } });
    expect(storeActions.setCommitMessage).toHaveBeenCalledWith("fix");
  });

  it("disables Commit without a message or without selected files", () => {
    render(<CommitMessageArea />);
    expect(commitButton().disabled).toBe(true);
    useCommitStore.setState({ commitMessage: "msg" });
    cleanup();
    render(<CommitMessageArea />);
    expect(commitButton().disabled).toBe(true);
    useCommitStore.setState({ selectedFiles: new Set(["a.ts"]) });
    cleanup();
    render(<CommitMessageArea />);
    expect(commitButton().disabled).toBe(false);
  });

  it("disables Commit while loading or generating", () => {
    useCommitStore.setState({
      commitMessage: "msg",
      selectedFiles: new Set(["a.ts"]),
      loading: true,
    });
    render(<CommitMessageArea />);
    expect(commitButton().disabled).toBe(true);
  });

  it("commits on click", () => {
    useCommitStore.setState({
      commitMessage: "msg",
      selectedFiles: new Set(["a.ts"]),
    });
    render(<CommitMessageArea />);
    fireEvent.click(commitButton());
    expect(storeActions.commit).toHaveBeenCalledTimes(1);
  });

  it("commits on Ctrl+Enter", () => {
    useCommitStore.setState({
      commitMessage: "msg",
      selectedFiles: new Set(["a.ts"]),
    });
    render(<CommitMessageArea />);
    fireEvent.keyDown(textarea(), { key: "Enter", ctrlKey: true });
    expect(storeActions.commit).toHaveBeenCalledTimes(1);
  });

  it("commits on Cmd+Enter", () => {
    useCommitStore.setState({
      commitMessage: "msg",
      selectedFiles: new Set(["a.ts"]),
    });
    render(<CommitMessageArea />);
    fireEvent.keyDown(textarea(), { key: "Enter", metaKey: true });
    expect(storeActions.commit).toHaveBeenCalledTimes(1);
  });

  it("does not commit on a plain Enter", () => {
    useCommitStore.setState({
      commitMessage: "msg",
      selectedFiles: new Set(["a.ts"]),
    });
    render(<CommitMessageArea />);
    fireEvent.keyDown(textarea(), { key: "Enter" });
    expect(storeActions.commit).toHaveBeenCalledTimes(0);
  });

  it("commits and opens the push panel from the split button", async () => {
    useCommitStore.setState({
      commitMessage: "msg",
      selectedFiles: new Set(["a.ts"]),
    });
    render(<CommitMessageArea />);
    fireEvent.click(screen.getByText("Commit & Push..."));
    await vi.waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("openPushPanel"),
    );
    expect(storeActions.commit).toHaveBeenCalledTimes(1);
  });

  it("does not open push when the commit fails", async () => {
    storeActions.commit.mockResolvedValueOnce(false);
    useCommitStore.setState({
      commitMessage: "msg",
      selectedFiles: new Set(["a.ts"]),
    });
    render(<CommitMessageArea />);
    fireEvent.click(screen.getByText("Commit & Push..."));
    await vi.waitFor(() =>
      expect(storeActions.commit).toHaveBeenCalledTimes(1),
    );
    expect(mockRequest).not.toHaveBeenCalledWith("openPushPanel");
  });

  it("toggles the amend checkbox", () => {
    render(<CommitMessageArea />);
    fireEvent.click(screen.getByLabelText("Amend"));
    expect(storeActions.setAmend).toHaveBeenCalledWith(true);
  });

  it("opens the commit dropdown menu", () => {
    useCommitStore.setState({
      commitMessage: "msg",
      selectedFiles: new Set(["a.ts"]),
    });
    render(<CommitMessageArea />);
    const arrow = document.querySelector(".commit-split-arrow") as HTMLElement;
    fireEvent.click(arrow);
    expect(document.querySelector(".commit-dropdown-menu")).toBeTruthy();
    fireEvent.click(screen.getByText("Cancel"));
    expect(document.querySelector(".commit-dropdown-menu")).toBeNull();
  });

  it("starts AI generation from the sparkle button", () => {
    useCommitStore.setState({ selectedFiles: new Set(["a.ts"]) });
    render(<CommitMessageArea />);
    fireEvent.click(document.querySelector(".commit-ai-btn") as HTMLElement);
    expect(storeActions.generateCommitMessage).toHaveBeenCalledTimes(1);
  });

  it("disables AI generation without selected files", () => {
    render(<CommitMessageArea />);
    const btn = document.querySelector(".commit-ai-btn") as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
  });

  it("cancels AI generation while it is running", () => {
    useCommitStore.setState({
      selectedFiles: new Set(["a.ts"]),
      aiGenerating: true,
    });
    render(<CommitMessageArea />);
    fireEvent.click(document.querySelector(".commit-ai-btn") as HTMLElement);
    expect(storeActions.cancelCommitMessage).toHaveBeenCalledTimes(1);
    expect(storeActions.generateCommitMessage).toHaveBeenCalledTimes(0);
  });

  it("chooses the AI model from the settings menu", () => {
    render(<CommitMessageArea />);
    fireEvent.click(
      document.querySelector(".commit-settings-btn") as HTMLElement,
    );
    fireEvent.click(screen.getByText("Choose AI model..."));
    expect(storeActions.chooseAiModel).toHaveBeenCalledTimes(1);
  });

  it("loads the recent messages and applies the picked one", async () => {
    mockRequest.mockResolvedValueOnce(["feat: a", "fix: b"]);
    render(<CommitMessageArea />);
    const history = document.querySelector(
      "[style*='cursor: pointer']",
    ) as HTMLElement;
    fireEvent.click(history);
    await vi.waitFor(() => expect(screen.getByText("feat: a")).toBeTruthy());
    expect(mockRequest).toHaveBeenCalledWith("getRecentCommitMessages");
    fireEvent.click(screen.getByText("fix: b"));
    expect(storeActions.setCommitMessage).toHaveBeenCalledWith("fix: b");
    expect(screen.queryByText("feat: a")).toBeNull();
  });

  it("shows the empty state when there are no recent messages", async () => {
    render(<CommitMessageArea />);
    fireEvent.click(
      document.querySelector("[style*='cursor: pointer']") as HTMLElement,
    );
    await vi.waitFor(() =>
      expect(screen.getByText("No recent messages")).toBeTruthy(),
    );
  });

  it("closes the recent messages on Escape", async () => {
    mockRequest.mockResolvedValueOnce(["feat: a"]);
    render(<CommitMessageArea />);
    fireEvent.click(
      document.querySelector("[style*='cursor: pointer']") as HTMLElement,
    );
    await vi.waitFor(() => expect(screen.getByText("feat: a")).toBeTruthy());
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByText("feat: a")).toBeNull();
  });

  it("survives a failing recent-messages request", async () => {
    mockRequest.mockRejectedValueOnce(new Error("nope"));
    render(<CommitMessageArea />);
    fireEvent.click(
      document.querySelector("[style*='cursor: pointer']") as HTMLElement,
    );
    await vi.waitFor(() =>
      expect(screen.getByText("No recent messages")).toBeTruthy(),
    );
  });

  it("resets the area height on double click of the resizer", () => {
    storage.set("jgc.commitMessageAreaHeight", "400");
    render(<CommitMessageArea />);
    const area = document.querySelector(".commit-message-area") as HTMLElement;
    expect(area.style.height).toBe("400px");
    fireEvent.doubleClick(
      document.querySelector(".commit-message-resizer") as HTMLElement,
    );
    expect(area.style.height).not.toBe("400px");
    expect(storage.has("jgc.commitMessageAreaHeight")).toBe(false);
  });

  it("ignores the commit shortcut when nothing can be committed", () => {
    render(<CommitMessageArea />);
    fireEvent.keyDown(textarea(), { key: "Enter", ctrlKey: true });
    expect(storeActions.commit).not.toHaveBeenCalled();
  });

  it("closes the history dropdown on a second click on the history button", async () => {
    mockRequest.mockResolvedValueOnce(["feat: a"]);
    render(<CommitMessageArea />);
    const history = document.querySelector(
      "[style*='cursor: pointer']",
    ) as HTMLElement;
    fireEvent.click(history);
    await vi.waitFor(() => expect(screen.getByText("feat: a")).toBeTruthy());
    fireEvent.click(history);
    expect(screen.queryByText("feat: a")).toBeNull();
  });

  it("closes the history dropdown when clicking outside", async () => {
    mockRequest.mockResolvedValueOnce(["feat: a"]);
    render(<CommitMessageArea />);
    fireEvent.click(
      document.querySelector("[style*='cursor: pointer']") as HTMLElement,
    );
    await vi.waitFor(() => expect(screen.getByText("feat: a")).toBeTruthy());
    await new Promise((r) => setTimeout(r, 10));
    fireEvent.mouseDown(document.body);
    expect(screen.queryByText("feat: a")).toBeNull();
  });

  it("keeps the history dropdown open when clicking inside it", async () => {
    mockRequest.mockResolvedValueOnce(["feat: a"]);
    render(<CommitMessageArea />);
    const history = document.querySelector(
      "[style*='cursor: pointer']",
    ) as HTMLElement;
    fireEvent.click(history);
    await vi.waitFor(() => expect(screen.getByText("feat: a")).toBeTruthy());
    await new Promise((r) => setTimeout(r, 10));
    fireEvent.mouseDown(history);
    fireEvent.mouseDown(screen.getByText("feat: a"));
    expect(screen.getByText("feat: a")).toBeTruthy();
  });

  it("highlights the history button and its entries on hover", async () => {
    mockRequest.mockResolvedValueOnce(["feat: a"]);
    render(<CommitMessageArea />);
    const history = document.querySelector(
      "[style*='cursor: pointer']",
    ) as HTMLElement;
    fireEvent.mouseEnter(history);
    expect(history.style.opacity).toBe("1");
    fireEvent.mouseLeave(history);
    expect(history.style.opacity).toBe("0.6");
    fireEvent.mouseDown(history);
    expect(history.style.background).toContain("toolbar-activeBackground");
    fireEvent.mouseUp(history);
    expect(history.style.background).toBe("transparent");

    fireEvent.click(history);
    await vi.waitFor(() => expect(screen.getByText("feat: a")).toBeTruthy());
    const entry = screen.getByText("feat: a");
    fireEvent.mouseEnter(entry);
    expect(entry.style.background).toContain("list-hoverBackground");
    fireEvent.mouseLeave(entry);
    expect(entry.style.background).toBe("transparent");
  });

  it("ignores a pointer up on the resizer without a drag", () => {
    render(<CommitMessageArea />);
    fireEvent.pointerUp(
      document.querySelector(".commit-message-resizer") as HTMLElement,
    );
    expect(storage.has("jgc.commitMessageAreaHeight")).toBe(false);
  });
});
