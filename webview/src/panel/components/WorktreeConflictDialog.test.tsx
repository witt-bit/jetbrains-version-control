import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorktreeConflictDialog } from "./WorktreeConflictDialog";

afterEach(cleanup);

function setup() {
  const onOpenWorktree = vi.fn();
  const onClose = vi.fn();
  const { container } = render(
    <WorktreeConflictDialog
      branchName="feature/x"
      worktreePath="/repo-x"
      onClose={onClose}
      onOpenWorktree={onOpenWorktree}
    />,
  );
  return { onOpenWorktree, onClose, container };
}

describe("WorktreeConflictDialog", () => {
  it("names the branch and the worktree holding it", () => {
    setup();
    expect(screen.getByText(/feature\/x/)).toBeTruthy();
    expect(screen.getByText(/Another worktree already/)).toBeTruthy();
    expect(screen.getByText("/repo-x")).toBeTruthy();
  });

  it("opens the other worktree", () => {
    const { onOpenWorktree } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Open Worktree" }));
    expect(onOpenWorktree).toHaveBeenCalledWith("/repo-x");
  });

  it("cancels without opening", () => {
    const { onOpenWorktree, onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
    expect(onOpenWorktree).not.toHaveBeenCalled();
  });

  it("closes on Escape", () => {
    const { onClose } = setup();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("closes from the backdrop only", () => {
    const { onClose, container } = setup();
    const backdrop = container.firstElementChild as Element;
    fireEvent.click(backdrop.firstElementChild as Element);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalled();
  });
});
