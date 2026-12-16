import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CheckoutConflictDialog } from "./CheckoutConflictDialog";

afterEach(cleanup);

function setup(onChoose = vi.fn(), onClose = vi.fn()) {
  const { container } = render(
    <CheckoutConflictDialog
      branchName="feature/x"
      onClose={onClose}
      onChoose={onChoose}
    />,
  );
  return { onChoose, onClose, container };
}

describe("CheckoutConflictDialog", () => {
  it("names the branch and explains both choices", () => {
    setup();
    expect(screen.getByText(/feature\/x/)).toBeTruthy();
    expect(screen.getByText(/stashes the changes/)).toBeTruthy();
    expect(screen.getByText(/discards the changes/)).toBeTruthy();
  });

  it("offers Smart Checkout as the primary action", () => {
    const { onChoose } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Smart Checkout" }));
    expect(onChoose).toHaveBeenCalledWith("smart");
  });

  it("offers Force Checkout", () => {
    const { onChoose } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Force Checkout" }));
    expect(onChoose).toHaveBeenCalledWith("force");
  });

  it("closes from Cancel without choosing", () => {
    const { onChoose, onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
    expect(onChoose).not.toHaveBeenCalled();
  });

  it("closes on Escape", () => {
    const { onClose } = setup();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("ignores other keys", () => {
    const { onClose } = setup();
    fireEvent.keyDown(document, { key: "Enter" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes when the backdrop is clicked, not the dialog body", () => {
    const { onClose, container } = setup();
    const backdrop = container.firstElementChild as Element;
    const dialog = backdrop.firstElementChild as Element;
    fireEvent.click(dialog);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalled();
  });
});
