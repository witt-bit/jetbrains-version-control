import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../shared/bridge", () => ({
  bridge: { request: vi.fn(), onEvent: () => () => {} },
}));

const { usePanelStore } = await import("../../shared/store/panel-store");
const { CommitRow } = await import("./CommitRow");

type Commit = Parameters<typeof CommitRow>[0]["commit"];

function commit(refs: Commit["refs"] = [], overrides: Partial<Commit> = {}) {
  return {
    hash: "abcdef1234567890",
    shortHash: "abcdef12",
    parents: [],
    authorName: "Me",
    authorEmail: "me@example.com",
    authorDate: "2026-01-01T12:00:00Z",
    subject: "Fix the thing",
    body: "",
    refs,
    ...overrides,
  } as Commit;
}

const columnWidths = { author: 80, date: 90, hash: 60 };
const visibleColumns = { author: true, date: true, hash: true };

afterEach(() => {
  cleanup();
  usePanelStore.setState({ selectedCommitHashes: [], hoveredColumn: null });
});

function setup(
  c: Commit,
  props: Partial<Parameters<typeof CommitRow>[0]> = {},
) {
  const onCommitClick = vi.fn();
  const onContextMenu = vi.fn();
  render(
    <CommitRow
      commit={c}
      lane={{ column: 0, color: 0, lines: [] }}
      rowMaxColumn={0}
      columnWidths={columnWidths}
      visibleColumns={visibleColumns}
      onCommitClick={onCommitClick}
      onContextMenu={onContextMenu}
      {...props}
    />,
  );
  return { onCommitClick, onContextMenu };
}

function refText() {
  return (
    document.querySelector(".selectable-row [title]") as HTMLElement | null
  )?.getAttribute("title");
}

describe("CommitRow", () => {
  it("shows the subject, author, date and short hash", () => {
    setup(commit());
    expect(screen.getByText("Fix the thing")).toBeTruthy();
    expect(screen.getByText("Me")).toBeTruthy();
    expect(screen.getByText("abcdef12")).toBeTruthy();
  });

  it("hides the columns that are turned off", () => {
    setup(commit(), {
      visibleColumns: { author: false, date: false, hash: true },
    });
    expect(screen.queryByText("Me")).toBeNull();
    expect(screen.getByText("abcdef12")).toBeTruthy();
  });

  it("selects the commit on click", () => {
    const { onCommitClick } = setup(commit());
    fireEvent.click(screen.getByText("Fix the thing"));
    expect(onCommitClick).toHaveBeenCalledWith(
      expect.anything(),
      "abcdef1234567890",
    );
  });

  it("opens the context menu with the commit", () => {
    const c = commit();
    const { onContextMenu } = setup(c);
    fireEvent.contextMenu(screen.getByText("Fix the thing"));
    expect(onContextMenu).toHaveBeenCalledWith(expect.anything(), c);
  });

  it("marks the row selected and reports hovered column", () => {
    usePanelStore.setState({ selectedCommitHashes: ["abcdef1234567890"] });
    setup(commit());
    const row = document.querySelector(".selectable-row") as HTMLElement;
    expect(row.className).toContain("row-selected");
    fireEvent.mouseEnter(row);
    expect(usePanelStore.getState().hoveredColumn).toBe(0);
    fireEvent.mouseLeave(row);
    expect(usePanelStore.getState().hoveredColumn).toBeNull();
  });

  it("shows no ref badge for a commit without refs", () => {
    setup(commit());
    expect(refText()).toBeUndefined();
  });

  it("shows a local branch ref", () => {
    setup(commit([{ type: "branch", name: "feature/x" }]));
    expect(refText()).toBe("feature/x");
  });

  it("shows a remote branch ref", () => {
    setup(commit([{ type: "remote-branch", name: "origin/main" }]));
    expect(refText()).toBe("origin/main");
  });

  it("merges a local branch with its matching remote", () => {
    setup(
      commit([
        { type: "branch", name: "main" },
        { type: "remote-branch", name: "origin/main" },
      ]),
    );
    expect(refText()).toBe("origin & main");
  });

  it("keeps a remote branch whose name has no local twin", () => {
    setup(
      commit([
        { type: "branch", name: "main" },
        { type: "remote-branch", name: "origin/other" },
      ]),
    );
    expect(refText()).toBe("main & origin/other");
  });

  it("ignores origin/HEAD pointers", () => {
    setup(commit([{ type: "remote-branch", name: "origin/HEAD" }]));
    expect(refText()).toBeUndefined();
  });

  it("lists tags after branches", () => {
    setup(
      commit([
        { type: "tag", name: "v1.0.0" },
        { type: "branch", name: "main" },
      ]),
    );
    expect(refText()).toBe("main & v1.0.0");
  });

  it("shows the HEAD badge without a text label", () => {
    setup(
      commit([
        { type: "HEAD", name: "HEAD" },
        { type: "branch", name: "main" },
      ]),
    );
    expect(refText()).toBe("main");
    expect(document.querySelectorAll("svg")).toHaveLength(1);
  });

  it("compacts the label to the leaf name when asked", () => {
    setup(commit([{ type: "branch", name: "feature/login" }]), {
      compactRefs: true,
    });
    const spans = Array.from(document.querySelectorAll("span")).map(
      (el) => el.textContent,
    );
    expect(spans).toContain("login");
    expect(spans).not.toContain("feature/login");
  });

  it("pins the graph gutter and the right-hand columns", () => {
    setup(commit());
    const gutter = document.querySelector(
      ".selectable-row [aria-hidden='true']",
    ) as HTMLElement;
    expect(gutter.style.position).toBe("sticky");
    expect(gutter.style.left).toBe("0px");
    expect(gutter.style.width).toBe("30px");
    const pinned = Array.from(
      document.querySelectorAll<HTMLElement>(
        ".selectable-row [style*='position: sticky']",
      ),
    ).filter((el) => !el.hasAttribute("aria-hidden"));
    expect(pinned).toHaveLength(3);
    const [author, date, hash] = pinned;
    expect(author.style.right).toBe("150px"); // hash 60 + date 90
    expect(date.style.right).toBe("60px");
    expect(hash.style.right).toBe("0px");
    expect(author.style.background).toContain("var(--commit-row-bg");
  });

  it("stacks the pinned columns when hash is hidden", () => {
    setup(commit(), {
      visibleColumns: { author: true, date: true, hash: false },
    });
    const pinned = Array.from(
      document.querySelectorAll<HTMLElement>(
        ".selectable-row [style*='position: sticky']",
      ),
    ).filter((el) => !el.hasAttribute("aria-hidden"));
    expect(pinned[0].style.right).toBe("90px"); // date only
    expect(pinned[1].style.right).toBe("0px");
  });

  it("uses the compact date for today and yesterday", () => {
    const now = new Date();
    const today = now.toISOString();
    const yesterday = new Date(now.getTime() - 86_400_000).toISOString();
    setup(commit([], { authorDate: today }));
    expect(screen.getByText(/^Today \d\d:\d\d$/)).toBeTruthy();
    cleanup();
    setup(commit([], { authorDate: yesterday }));
    expect(screen.getByText(/^Yesterday \d\d:\d\d$/)).toBeTruthy();
  });
});
