import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockRequest = vi.fn();

vi.mock("../../shared/bridge", () => ({
  bridge: { request: (...args: unknown[]) => mockRequest(...args) },
}));

const { CreateBranchDialog } = await import("./CreateBranchDialog");

let storage: Map<string, string>;

beforeEach(() => {
  mockRequest.mockReset().mockResolvedValue({ success: true });
  storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value);
    },
    removeItem: (key: string) => {
      storage.delete(key);
    },
    clear: () => {
      storage.clear();
    },
  });
});

afterEach(cleanup);

function setup(
  overrides: Partial<Parameters<typeof CreateBranchDialog>[0]> = {},
) {
  const onConfirm = vi.fn().mockResolvedValue(undefined);
  const onClose = vi.fn();
  const { container } = render(
    <CreateBranchDialog
      title="Create Branch from main"
      onClose={onClose}
      onConfirm={onConfirm}
      {...overrides}
    />,
  );
  return { onConfirm, onClose, container };
}

function nameInput() {
  return document.getElementById("branch-name-input") as HTMLInputElement;
}

describe("CreateBranchDialog", () => {
  it("shows the title and the branch name field", () => {
    setup();
    expect(screen.getByText("Create Branch from main")).toBeTruthy();
    expect(nameInput().placeholder).toBe("branch-name");
  });

  it("disables Create while the name is empty", () => {
    setup();
    expect(
      (screen.getByRole("button", { name: "Create" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("submits the typed name with checkout on and force off", async () => {
    const { onConfirm } = setup();
    fireEvent.change(nameInput(), { target: { value: "login" } });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() =>
      expect(onConfirm).toHaveBeenCalledWith({
        branchName: "login",
        checkout: true,
        force: false,
      }),
    );
  });

  it("prepends the chosen prefix and previews the result", async () => {
    const { onConfirm } = setup();
    fireEvent.change(screen.getByLabelText("Branch prefix"), {
      target: { value: "feature/" },
    });
    fireEvent.change(nameInput(), { target: { value: "login" } });
    expect(screen.getByText("New branch: feature/login")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() =>
      expect(onConfirm).toHaveBeenCalledWith(
        expect.objectContaining({ branchName: "feature/login" }),
      ),
    );
  });

  it("treats a typed slash as the full name and skips the prefix", async () => {
    const { onConfirm } = setup();
    fireEvent.change(screen.getByLabelText("Branch prefix"), {
      target: { value: "feature/" },
    });
    fireEvent.change(nameInput(), { target: { value: "bugfix/x" } });
    expect(screen.queryByText(/New branch:/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() =>
      expect(onConfirm).toHaveBeenCalledWith(
        expect.objectContaining({ branchName: "bugfix/x" }),
      ),
    );
  });

  it("remembers the last used prefix", () => {
    setup();
    fireEvent.change(screen.getByLabelText("Branch prefix"), {
      target: { value: "hotfix/" },
    });
    cleanup();
    setup();
    expect(
      (screen.getByLabelText("Branch prefix") as HTMLSelectElement).value,
    ).toBe("hotfix/");
  });

  it("splits an existing branch name into prefix and rest", () => {
    setup({ defaultName: "release/1.2" });
    expect(nameInput().value).toBe("1.2");
    expect(
      (screen.getByLabelText("Branch prefix") as HTMLSelectElement).value,
    ).toBe("release/");
  });

  it("sends the checkout and force flags", async () => {
    const { onConfirm } = setup();
    fireEvent.change(nameInput(), { target: { value: "x" } });
    // The custom checkbox is the clickable span inside each label.
    fireEvent.click(screen.getByText("Checkout").firstElementChild as Element);
    fireEvent.click(screen.getByText("Overwrite").firstElementChild as Element);
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() =>
      expect(onConfirm).toHaveBeenCalledWith({
        branchName: "x",
        checkout: false,
        force: true,
      }),
    );
  });

  it("keeps the dialog open and shows the error returned by onConfirm", async () => {
    const { onConfirm } = setup();
    onConfirm.mockResolvedValue("Branch 'x' already exists");
    fireEvent.change(nameInput(), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(await screen.findByText("Branch 'x' already exists")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Create" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });

  it("shows a thrown error too", async () => {
    const { onConfirm } = setup();
    onConfirm.mockRejectedValue(new Error("boom"));
    fireEvent.change(nameInput(), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(await screen.findByText("boom")).toBeTruthy();
  });

  it("submits on Enter", async () => {
    const { onConfirm } = setup();
    fireEvent.change(nameInput(), { target: { value: "x" } });
    fireEvent.keyDown(document, { key: "Enter" });
    await waitFor(() => expect(onConfirm).toHaveBeenCalled());
  });

  it("closes on Escape and from the backdrop only", () => {
    const { onClose, container } = setup();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    const backdrop = container.firstElementChild as Element;
    fireEvent.click(backdrop.firstElementChild as Element);
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("borrows the Worktrees view while open and gives it back on close", () => {
    const { container } = setup();
    expect(mockRequest).toHaveBeenCalledWith("setPanelDialogOpen", {
      open: true,
      hideViewId: "git-brains.worktrees",
    });
    cleanup();
    expect(mockRequest).toHaveBeenCalledWith("setPanelDialogOpen", {
      open: false,
    });
    expect(container).toBeTruthy();
  });
});
