import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PushDialog } from "./PushDialog";

afterEach(cleanup);

function setup() {
  const onPush = vi.fn();
  const onClose = vi.fn();
  const { container } = render(
    <PushDialog branchName="feature/x" onClose={onClose} onPush={onPush} />,
  );
  return { onPush, onClose, container };
}

describe("PushDialog", () => {
  it("asks about the branch and remote", () => {
    setup();
    expect(screen.getByText("Push Branch")).toBeTruthy();
    expect(screen.getByText("Push feature/x to origin?")).toBeTruthy();
  });

  it("pushes normally from the primary button", () => {
    const { onPush } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Push" }));
    expect(onPush).toHaveBeenCalledWith(false);
  });

  it("forces from the Force Push button", () => {
    const { onPush } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Force Push" }));
    expect(onPush).toHaveBeenCalledWith(true);
  });

  it("cancels without pushing", () => {
    const { onPush, onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
    expect(onPush).not.toHaveBeenCalled();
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
