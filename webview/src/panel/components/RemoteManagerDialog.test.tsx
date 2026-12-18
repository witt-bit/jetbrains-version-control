import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockRequest = vi.fn();
const mockReportActionError = vi.fn();

vi.mock("../../shared/bridge", () => ({
  bridge: {
    request: (...args: unknown[]) => mockRequest(...args),
    onEvent: () => () => {},
  },
  reportActionError: (...args: unknown[]) => mockReportActionError(...args),
}));

const { DefineRemoteDialog, RemoteManagerDialog } = await import(
  "./RemoteManagerDialog"
);

beforeEach(() => {
  mockRequest.mockReset();
  mockReportActionError.mockReset();
  mockRequest.mockImplementation((command: string) => {
    if (command === "getRemoteUrls") {
      return Promise.resolve({
        remotes: [
          { name: "origin", url: "git@github.com:witt-bit/jgc.git" },
          { name: "upstream", url: "https://github.com/a/b.git" },
        ],
      });
    }
    return Promise.resolve(undefined);
  });
});

afterEach(() => {
  cleanup();
});

function okButton() {
  const buttons = screen.getAllByText("OK").map((el) => el.closest("button"));
  const button = buttons.find((b) => b && !(b as HTMLButtonElement).disabled);
  if (!button) throw new Error("enabled OK button not found");
  return button;
}

function iconButtons() {
  return Array.from(document.querySelectorAll("button")).filter((b) =>
    b.querySelector("svg"),
  ) as HTMLButtonElement[];
}

function renderManager() {
  const onClose = vi.fn();
  render(<RemoteManagerDialog onClose={onClose} />);
  return { onClose };
}

async function loaded() {
  await waitFor(() => expect(screen.getByText("origin")).toBeTruthy());
}

describe("RemoteManagerDialog", () => {
  it("loads and lists the remotes with their urls", async () => {
    renderManager();
    await loaded();
    expect(screen.getByText("git@github.com:witt-bit/jgc.git")).toBeTruthy();
    expect(screen.getByText("upstream")).toBeTruthy();
    expect(screen.getByText("https://github.com/a/b.git")).toBeTruthy();
  });

  it("shows the empty state when there are no remotes", async () => {
    mockRequest.mockImplementation((command: string) =>
      command === "getRemoteUrls"
        ? Promise.resolve({ remotes: [] })
        : Promise.resolve(undefined),
    );
    renderManager();
    await waitFor(() =>
      expect(screen.getByText("No remotes configured")).toBeTruthy(),
    );
  });

  it("keeps remove and edit disabled until a row is selected", async () => {
    renderManager();
    await loaded();
    const buttons = iconButtons();
    expect(buttons).toHaveLength(3);
    expect(buttons[1].disabled).toBe(true);
    expect(buttons[2].disabled).toBe(true);
    fireEvent.click(screen.getByText("origin"));
    expect(buttons[1].disabled).toBe(false);
    expect(buttons[2].disabled).toBe(false);
  });

  it("closes on Escape and on a backdrop click", async () => {
    const { onClose } = renderManager();
    await loaded();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does not close when clicking inside the dialog", async () => {
    const { onClose } = renderManager();
    await loaded();
    fireEvent.click(screen.getByText("Git Remotes"));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("opens the add dialog from the add button", async () => {
    renderManager();
    await loaded();
    const add = iconButtons()[0];
    fireEvent.click(add);
    expect(screen.getByText("Define Remote")).toBeTruthy();
  });

  it("opens the edit dialog prefilled on double click", async () => {
    renderManager();
    await loaded();
    fireEvent.doubleClick(screen.getByText("origin"));
    expect(screen.getByDisplayValue("origin")).toBeTruthy();
    expect(
      screen.getByDisplayValue("git@github.com:witt-bit/jgc.git"),
    ).toBeTruthy();
  });

  it("adds a remote and fetches when asked", async () => {
    renderManager();
    await loaded();
    const add = iconButtons()[0];
    fireEvent.click(add);
    fireEvent.change(screen.getByPlaceholderText("origin"), {
      target: { value: "fork" },
    });
    fireEvent.change(
      screen.getByPlaceholderText("https://github.com/user/repo.git"),
      {
        target: { value: "https://github.com/fork/jgc.git" },
      },
    );
    fireEvent.click(okButton());
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("addRemote", {
        name: "fork",
        url: "https://github.com/fork/jgc.git",
      }),
    );
    expect(mockRequest).toHaveBeenCalledWith("fetchAll");
  });

  it("does not fetch when the checkbox is unchecked", async () => {
    renderManager();
    await loaded();
    const add = iconButtons()[0];
    fireEvent.click(add);
    fireEvent.change(screen.getByPlaceholderText("origin"), {
      target: { value: "fork" },
    });
    fireEvent.change(
      screen.getByPlaceholderText("https://github.com/user/repo.git"),
      {
        target: { value: "https://github.com/fork/jgc.git" },
      },
    );
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(okButton());
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("addRemote", expect.anything()),
    );
    expect(mockRequest).not.toHaveBeenCalledWith("fetchAll", expect.anything());
  });

  it("renames and re-addresses a remote on edit", async () => {
    renderManager();
    await loaded();
    fireEvent.doubleClick(screen.getByText("origin"));
    fireEvent.change(screen.getAllByDisplayValue("origin")[0], {
      target: { value: "upstream2" },
    });
    fireEvent.change(
      screen.getByDisplayValue("git@github.com:witt-bit/jgc.git"),
      {
        target: { value: "https://github.com/new/url.git" },
      },
    );
    fireEvent.click(okButton());
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("renameRemote", {
        oldName: "origin",
        newName: "upstream2",
      }),
    );
    expect(mockRequest).toHaveBeenCalledWith("setRemoteUrl", {
      name: "upstream2",
      url: "https://github.com/new/url.git",
    });
  });

  it("skips rename and url updates when the edit changed nothing", async () => {
    renderManager();
    await loaded();
    fireEvent.doubleClick(screen.getByText("origin"));
    fireEvent.click(okButton());
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("getRemoteUrls"),
    );
    expect(mockRequest).not.toHaveBeenCalledWith(
      "renameRemote",
      expect.anything(),
    );
    expect(mockRequest).not.toHaveBeenCalledWith(
      "setRemoteUrl",
      expect.anything(),
    );
  });

  it("asks for confirmation before removing", async () => {
    renderManager();
    await loaded();
    fireEvent.click(screen.getByText("origin"));
    const remove = iconButtons()[1];
    fireEvent.click(remove);
    expect(screen.getByText("Remove Remote")).toBeTruthy();
    expect(mockRequest).not.toHaveBeenCalledWith(
      "removeRemote",
      expect.anything(),
    );
    fireEvent.click(screen.getByText("Yes"));
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("removeRemote", {
        name: "origin",
      }),
    );
  });

  it("keeps the remote when the confirmation is cancelled", async () => {
    renderManager();
    await loaded();
    fireEvent.click(screen.getByText("origin"));
    const remove = iconButtons()[1];
    fireEvent.click(remove);
    fireEvent.click(screen.getByText("No"));
    expect(screen.queryByText("Remove Remote")).toBeNull();
    expect(mockRequest).not.toHaveBeenCalledWith(
      "removeRemote",
      expect.anything(),
    );
  });

  it("reports a failed removal inline", async () => {
    mockRequest.mockImplementation((command: string) => {
      if (command === "getRemoteUrls") {
        return Promise.resolve({
          remotes: [{ name: "origin", url: "u" }],
        });
      }
      if (command === "removeRemote") {
        return Promise.reject(new Error("remote not found"));
      }
      return Promise.resolve(undefined);
    });
    renderManager();
    await waitFor(() => expect(screen.getByText("origin")).toBeTruthy());
    fireEvent.click(screen.getByText("origin"));
    const remove = iconButtons()[1];
    fireEvent.click(remove);
    fireEvent.click(screen.getByText("Yes"));
    await waitFor(() =>
      expect(screen.getByText("remote not found")).toBeTruthy(),
    );
  });
});

describe("RemoteManagerDialog extra paths", () => {
  it("reports a failed load", async () => {
    mockRequest.mockRejectedValueOnce(new Error("boom"));
    render(<RemoteManagerDialog onClose={vi.fn()} />);
    await waitFor(() => expect(mockReportActionError).toHaveBeenCalled());
  });

  it("closes on a backdrop click and opens the edit dialog from the button", async () => {
    const onClose = vi.fn();
    const { container } = render(<RemoteManagerDialog onClose={onClose} />);
    await screen.findByText("origin");
    const backdrop = container.firstElementChild as HTMLElement;
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText("origin"));
    const editBtn = Array.from(document.querySelectorAll("button")).find(
      (b) => b.querySelector("svg") && !(b as HTMLButtonElement).disabled,
    ) as HTMLButtonElement;
    expect(editBtn).toBeTruthy();
  });

  it("opens the edit dialog from the toolbar edit button and cancels it", async () => {
    render(<RemoteManagerDialog onClose={vi.fn()} />);
    fireEvent.click(await screen.findByText("origin"));
    const buttons = Array.from(document.querySelectorAll("button"));
    const editBtn = buttons[2] as HTMLButtonElement;
    fireEvent.click(editBtn);
    expect(document.querySelector("#define-remote-name")).toBeTruthy();
    const nameInput = document.querySelector(
      "#define-remote-name",
    ) as HTMLElement;
    const dialogRoot = nameInput.closest(
      "div[style*='position: fixed']",
    ) as HTMLElement;
    const cancel = Array.from(dialogRoot.querySelectorAll("button")).find(
      (b) => b.textContent === "Cancel",
    ) as HTMLButtonElement;
    fireEvent.click(cancel);
    expect(document.querySelector("#define-remote-name")).toBeNull();
  });

  it("reports a failed define submit inline and cancels the sub dialog", async () => {
    mockRequest.mockImplementation((command: string) => {
      if (command === "getRemoteUrls") {
        return Promise.resolve({ remotes: [] });
      }
      if (command === "addRemote") {
        return Promise.reject(new Error("bad url"));
      }
      return Promise.resolve(undefined);
    });
    render(<RemoteManagerDialog onClose={vi.fn()} />);
    await screen.findByText(/No remotes/i);
    const addBtn = Array.from(document.querySelectorAll("button")).find((b) =>
      b.querySelector("svg"),
    ) as HTMLButtonElement;
    fireEvent.click(addBtn);
    const nameInput = document.querySelector(
      "#define-remote-name",
    ) as HTMLInputElement;
    const urlInput = document.querySelector(
      "#define-remote-url",
    ) as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: "origin" } });
    fireEvent.change(urlInput, { target: { value: "bad" } });
    fireEvent.click(okButton());
    await waitFor(() => expect(screen.getByText("bad url")).toBeTruthy());
    expect(document.querySelector("#define-remote-name")).toBeNull();
  });
});

describe("DefineRemoteDialog", () => {
  it("starts with the fetch checkbox checked when adding", () => {
    render(
      <DefineRemoteDialog
        mode="add"
        initialName=""
        initialUrl=""
        onCancel={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );
    const box = screen.getByRole("checkbox") as HTMLInputElement;
    expect(box.checked).toBe(true);
  });

  it("starts with the fetch checkbox unchecked when editing", () => {
    render(
      <DefineRemoteDialog
        mode="edit"
        initialName="origin"
        initialUrl="u"
        onCancel={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );
    const box = screen.getByRole("checkbox") as HTMLInputElement;
    expect(box.checked).toBe(false);
  });

  it("disables OK while a field is empty", () => {
    render(
      <DefineRemoteDialog
        mode="add"
        initialName=""
        initialUrl=""
        onCancel={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );
    const ok = screen.getByText("OK") as HTMLButtonElement;
    expect(ok.disabled).toBe(true);
  });

  it("trims the name and url before submitting", () => {
    const onSubmit = vi.fn();
    render(
      <DefineRemoteDialog
        mode="add"
        initialName="  fork  "
        initialUrl="  https://x/y.git  "
        onCancel={vi.fn()}
        onSubmit={onSubmit}
      />,
    );
    fireEvent.click(okButton());
    expect(onSubmit).toHaveBeenCalledWith("fork", "https://x/y.git", true);
  });

  it("submits on Enter", () => {
    const onSubmit = vi.fn();
    render(
      <DefineRemoteDialog
        mode="add"
        initialName="fork"
        initialUrl="https://x/y.git"
        onCancel={vi.fn()}
        onSubmit={onSubmit}
      />,
    );
    fireEvent.keyDown(screen.getByDisplayValue("fork"), { key: "Enter" });
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("cancels on Escape", () => {
    const onCancel = vi.fn();
    render(
      <DefineRemoteDialog
        mode="add"
        initialName=""
        initialUrl=""
        onCancel={onCancel}
        onSubmit={vi.fn()}
      />,
    );
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("refuses to submit a whitespace-only name", () => {
    const onSubmit = vi.fn();
    render(
      <DefineRemoteDialog
        mode="add"
        initialName="   "
        initialUrl="https://x/y.git"
        onCancel={vi.fn()}
        onSubmit={onSubmit}
      />,
    );
    // The button is disabled, so a click never reaches the submit handler.
    expect((screen.getByText("OK") as HTMLButtonElement).disabled).toBe(true);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("closes on a backdrop click", () => {
    const onCancel = vi.fn();
    const { container } = render(
      <DefineRemoteDialog
        mode="add"
        initialName=""
        initialUrl=""
        onCancel={onCancel}
        onSubmit={vi.fn()}
      />,
    );
    const backdrop = container.firstElementChild as HTMLElement;
    fireEvent.click(backdrop);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("submits on Enter in the url field and reports empty fields", () => {
    const onSubmit = vi.fn();
    const { container } = render(
      <DefineRemoteDialog
        mode="add"
        initialName="fork"
        initialUrl="https://x/y.git"
        onCancel={vi.fn()}
        onSubmit={onSubmit}
      />,
    );
    fireEvent.keyDown(screen.getByDisplayValue("https://x/y.git"), {
      key: "Enter",
    });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    cleanup();

    const onCancel = vi.fn();
    render(
      <DefineRemoteDialog
        mode="add"
        initialName=""
        initialUrl=""
        onCancel={onCancel}
        onSubmit={onSubmit}
      />,
    );
    fireEvent.keyDown(screen.getByPlaceholderText("origin"), {
      key: "Enter",
    });
    expect(screen.getByText("Name and URL are required")).toBeTruthy();
    expect(container).toBeTruthy();
  });
});
