import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../shared/bridge", () => ({
  bridge: { request: vi.fn(), onEvent: () => () => {} },
}));

const { usePanelStore } = await import("../../shared/store/panel-store");
const { CommitDetail } = await import("./CommitDetail");

const commit = (hash: string, subject: string) => ({
  hash,
  shortHash: hash.slice(0, 8),
  parents: [],
  authorName: "Me",
  authorEmail: "me@example.com",
  authorDate: "2026-01-01T12:00:00Z",
  subject,
  body: "",
  refs: [],
});

beforeEach(() => {
  usePanelStore.setState({
    commits: [commit("aaaa1111", "First commit"), commit("bbbb2222", "Second")],
    selectedCommitHashes: [],
  });
});

afterEach(cleanup);

describe("CommitDetail", () => {
  it("prompts to select a commit when nothing is selected", () => {
    render(<CommitDetail />);
    expect(screen.getByText("Select a commit to view details")).toBeTruthy();
  });

  it("shows the selected commit", () => {
    usePanelStore.setState({ selectedCommitHashes: ["aaaa1111"] });
    render(<CommitDetail />);
    expect(screen.getByText("First commit")).toBeTruthy();
  });

  it("shows every selected commit with a divider between them", () => {
    usePanelStore.setState({
      selectedCommitHashes: ["aaaa1111", "bbbb2222"],
    });
    const { container } = render(<CommitDetail />);
    expect(screen.getByText("First commit")).toBeTruthy();
    expect(screen.getByText("Second")).toBeTruthy();
    expect(container.querySelectorAll("hr")).toHaveLength(1);
  });

  it("ignores selected hashes that are no longer in the list", () => {
    usePanelStore.setState({ selectedCommitHashes: ["gone"] });
    render(<CommitDetail />);
    expect(screen.getByText("Select a commit to view details")).toBeTruthy();
  });
});
