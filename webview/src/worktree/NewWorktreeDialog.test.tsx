import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockRequest = vi.fn();
const addWorktree = vi.fn();

vi.mock("../shared/bridge", () => ({
  bridge: {
    request: (...args: unknown[]) => mockRequest(...args),
    onEvent: () => () => {},
  },
  reportActionError: (...args: unknown[]) => vi.fn(...args),
}));

vi.mock("../shared/store/worktree-store", () => ({
  useWorktreeStore: () => ({ addWorktree }),
}));

const { NewWorktreeDialog } = await import("./NewWorktreeDialog");

const ROOT = "/repo";

let storage: Map<string, string>;

beforeEach(() => {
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
  mockRequest.mockReset();
  addWorktree.mockReset();
  addWorktree.mockResolvedValue({ success: true, copied: 0 });
  mockRequest.mockImplementation((command: string) => {
    switch (command) {
      case "getBranches":
        return Promise.resolve([
          { name: "main", isRemote: false, isCurrent: true },
          { name: "feature/x", isRemote: false },
          { name: "other", isRemote: false },
          { name: "origin/main", isRemote: true },
          { name: "upstream/main", isRemote: true },
        ]);
      case "getTags":
        return Promise.resolve([{ name: "v1.0.0" }]);
      case "getWorkspaceRoot":
        return Promise.resolve({ root: ROOT });
      case "getWorktrees":
        return Promise.resolve({
          data: [
            { path: "/repo", branch: "main" },
            { path: "/repo-wt", branch: "feature/x" },
          ],
        });
      case "getWorktreeIncludeState":
        return Promise.resolve({ exists: true, patternCount: 2 });
      case "pickFile":
        return Promise.resolve({
          success: true,
          path: "/repo/scripts/setup.sh",
        });
      case "pickFolder":
        return Promise.resolve({ success: false });
      default:
        return Promise.resolve(undefined);
    }
  });
});

afterEach(cleanup);

function commands(name: string) {
  return mockRequest.mock.calls.filter((c) => c[0] === name);
}

async function open() {
  const onClose = vi.fn();
  render(<NewWorktreeDialog onClose={onClose} />);
  await waitFor(() => expect(screen.getByText("From branch:")).toBeTruthy());
  return { onClose };
}

function createButton() {
  return screen.getByText("Create and Open Worktree") as HTMLButtonElement;
}

function textInputs() {
  return Array.from(
    document.querySelectorAll(".worktree-dialog-field input[type=text]"),
  ) as HTMLInputElement[];
}

function newBranchInput() {
  return textInputs()[0];
}

function projectNameInput() {
  return textInputs()[1];
}

function branchDisplay() {
  return document.querySelector(".ss-select-display") as HTMLElement;
}

function chooseBranch(name: string) {
  fireEvent.click(branchDisplay());
  fireEvent.click(screen.getByText(name));
}

describe("NewWorktreeDialog", () => {
  it("asks Git Log to give up its space while open and restores it on unmount", async () => {
    await open();
    expect(commands("setPanelDialogOpen")[0]).toEqual([
      "setPanelDialogOpen",
      { open: true, hideViewId: "git-brains.gitLog" },
    ]);
    cleanup();
    expect(commands("setPanelDialogOpen")[1]).toEqual([
      "setPanelDialogOpen",
      { open: false },
    ]);
  });

  it("lists local branches, origin remotes and tags, but not other remotes", async () => {
    await open();
    fireEvent.click(branchDisplay());
    expect(screen.getByText("main")).toBeTruthy();
    expect(screen.getByText("feature/x")).toBeTruthy();
    expect(screen.getByText("origin/main")).toBeTruthy();
    expect(screen.getByText("v1.0.0")).toBeTruthy();
    expect(screen.queryByText("upstream/main")).toBeNull();
  });

  it("shows the owning worktree as a suffix on a branch already checked out", async () => {
    await open();
    fireEvent.click(branchDisplay());
    const suffixes = Array.from(
      document.querySelectorAll(".ss-select-item-suffix"),
    ).map((el) => el.textContent);
    expect(suffixes).toEqual(["repo", "repo-wt"]);
  });

  it("defaults the location to the workspace root", async () => {
    await open();
    const location = screen.getByDisplayValue(ROOT) as HTMLInputElement;
    expect(location).toBeTruthy();
  });

  it("remembers the location chosen last time", async () => {
    localStorage.setItem(`jgc.worktree.lastLocation.${ROOT}`, "/elsewhere");
    await open();
    expect(
      (screen.getByDisplayValue("/elsewhere") as HTMLInputElement).value,
    ).toBe("/elsewhere");
  });

  it("keeps Create disabled until a branch and project name are set", async () => {
    await open();
    expect(createButton().disabled).toBe(true);
    chooseBranch("main");
    expect(createButton().disabled).toBe(true);
    fireEvent.change(projectNameInput(), { target: { value: "wt" } });
    expect(createButton().disabled).toBe(false);
  });

  it("derives the project name from a new branch name", async () => {
    await open();
    fireEvent.change(newBranchInput(), { target: { value: "feat/new thing" } });
    expect(newBranchInput().value).toBe("feat/new-thing");
    // Slashes become dashes in the project name.
    expect(projectNameInput().value).toBe("feat-new-thing");
  });

  it("flags a new branch name that already exists and blocks Create", async () => {
    await open();
    chooseBranch("main");
    fireEvent.change(newBranchInput(), { target: { value: "main" } });
    expect(screen.getByText("Branch 'main' already exists")).toBeTruthy();
    expect(createButton().disabled).toBe(true);
  });

  it("warns when the selected branch is checked out elsewhere", async () => {
    await open();
    chooseBranch("feature/x");
    expect(
      screen.getByText(
        "Selected branch is already checked out in another worktree",
      ),
    ).toBeTruthy();
  });

  it("does not warn when the branch is checked out in no worktree", async () => {
    await open();
    chooseBranch("origin/main");
    expect(
      screen.queryByText(
        "Selected branch is already checked out in another worktree",
      ),
    ).toBeNull();
  });

  it("previews the worktree path", async () => {
    await open();
    chooseBranch("main");
    fireEvent.change(projectNameInput(), { target: { value: "wt" } });
    expect(screen.getByText("/repo/wt")).toBeTruthy();
  });

  it("keeps the setup section collapsed and does not touch .worktreeinclude", async () => {
    await open();
    expect(screen.getByText("Copy local project setup")).toBeTruthy();
    expect(screen.queryByText("Run setup script")).toBeNull();
    expect(commands("getWorktreeIncludeState")).toHaveLength(0);
  });

  it("shows how many of the two settings are on", async () => {
    await open();
    expect(screen.getByText("1 of 2 settings on")).toBeTruthy();
  });

  it("creates .worktreeinclude only when the section is expanded", async () => {
    await open();
    fireEvent.click(screen.getByText("Copy local project setup"));
    await waitFor(() =>
      expect(commands("getWorktreeIncludeState")[0]).toEqual([
        "getWorktreeIncludeState",
        { create: true },
      ]),
    );
    expect(
      screen.getByText("Copy files listed in .worktreeinclude"),
    ).toBeTruthy();
    expect(screen.getByText("2")).toBeTruthy();
  });

  it("edits .worktreeinclude and refreshes the pattern count", async () => {
    await open();
    fireEvent.click(screen.getByText("Copy local project setup"));
    await waitFor(() => expect(screen.getByText("Edit")).toBeTruthy());
    fireEvent.click(screen.getByText("Edit"));
    await waitFor(() =>
      expect(commands("openWorktreeIncludeFile")).toHaveLength(1),
    );
    expect(commands("getWorktreeIncludeState")).toHaveLength(2);
  });

  it("picks a setup script and ticks Run setup script", async () => {
    await open();
    fireEvent.click(screen.getByText("Copy local project setup"));
    await waitFor(() =>
      expect(screen.getByText("Run setup script")).toBeTruthy(),
    );
    fireEvent.click(screen.getByTitle("Select a script..."));
    await waitFor(() => expect(screen.getByText("setup.sh")).toBeTruthy());
    expect(screen.getByText("2 of 2 settings on")).toBeTruthy();
  });

  it("clearing the script also unticks Run setup script", async () => {
    await open();
    fireEvent.click(screen.getByText("Copy local project setup"));
    await waitFor(() =>
      expect(screen.getByText("Run setup script")).toBeTruthy(),
    );
    fireEvent.click(screen.getByTitle("Select a script..."));
    await waitFor(() => expect(screen.getByText("setup.sh")).toBeTruthy());
    fireEvent.click(screen.getByTitle("Clear"));
    expect(screen.queryByText("setup.sh")).toBeNull();
    expect(screen.getByText("1 of 2 settings on")).toBeTruthy();
  });

  it("remembers the setup choices per workspace", async () => {
    await open();
    fireEvent.click(screen.getByText("Copy local project setup"));
    await waitFor(() =>
      expect(screen.getByText("Run setup script")).toBeTruthy(),
    );
    const boxes = Array.from(
      document.querySelectorAll(".worktree-setup-option input[type=checkbox]"),
    ) as HTMLInputElement[];
    fireEvent.click(boxes[0]);
    const stored = JSON.parse(
      localStorage.getItem(`jgc.worktree.setup.${ROOT}`) ?? "{}",
    );
    expect(stored.copyIncludes).toBe(false);
  });

  it("restores remembered setup choices on reopen", async () => {
    localStorage.setItem(
      `jgc.worktree.setup.${ROOT}`,
      JSON.stringify({
        copyIncludes: false,
        runSetupScript: true,
        scriptPath: "/repo/scripts/setup.sh",
      }),
    );
    await open();
    expect(screen.getByText("1 of 2 settings on")).toBeTruthy();
  });

  it("passes the setup options to the store and opens the new worktree", async () => {
    await open();
    chooseBranch("other");
    fireEvent.change(projectNameInput(), { target: { value: "wt" } });
    fireEvent.click(screen.getByText("Copy local project setup"));
    await waitFor(() =>
      expect(screen.getByText("Run setup script")).toBeTruthy(),
    );
    fireEvent.click(screen.getByTitle("Select a script..."));
    await waitFor(() => expect(screen.getByText("setup.sh")).toBeTruthy());
    fireEvent.click(createButton());
    await waitFor(() => expect(addWorktree).toHaveBeenCalledTimes(1));
    expect(addWorktree).toHaveBeenCalledWith("/repo/wt", "other", undefined, {
      copyIncludes: true,
      setupScript: "/repo/scripts/setup.sh",
      force: false,
    });
    expect(commands("openWorktree")[0]).toEqual([
      "openWorktree",
      { path: "/repo/wt" },
    ]);
    expect(screen.getByText("Worktree created at /repo/wt")).toBeTruthy();
  });

  it("leaves the setup options off when the section was never expanded", async () => {
    await open();
    chooseBranch("other");
    fireEvent.change(projectNameInput(), { target: { value: "wt" } });
    fireEvent.click(createButton());
    await waitFor(() => expect(addWorktree).toHaveBeenCalledTimes(1));
    expect(addWorktree).toHaveBeenCalledWith("/repo/wt", "other", undefined, {
      copyIncludes: false,
      setupScript: undefined,
      force: false,
    });
  });

  it("forces when the branch is already checked out elsewhere", async () => {
    await open();
    chooseBranch("feature/x");
    fireEvent.change(projectNameInput(), { target: { value: "wt" } });
    fireEvent.click(createButton());
    await waitFor(() => expect(addWorktree).toHaveBeenCalledTimes(1));
    expect(addWorktree.mock.calls[0][3].force).toBe(true);
  });

  it("passes the new branch name when creating one", async () => {
    await open();
    chooseBranch("main");
    fireEvent.change(newBranchInput(), { target: { value: "feat/x" } });
    fireEvent.click(createButton());
    await waitFor(() => expect(addWorktree).toHaveBeenCalledTimes(1));
    expect(addWorktree.mock.calls[0][2]).toBe("feat/x");
  });

  it("reports how many local files were copied", async () => {
    addWorktree.mockResolvedValue({ success: true, copied: 3 });
    await open();
    chooseBranch("main");
    fireEvent.change(projectNameInput(), { target: { value: "wt" } });
    fireEvent.click(createButton());
    await waitFor(() =>
      expect(
        screen.getByText("Worktree created at /repo/wt (3 local files copied)"),
      ).toBeTruthy(),
    );
  });

  it("still opens the worktree when the setup script failed", async () => {
    addWorktree.mockResolvedValue({
      success: true,
      copied: 0,
      scriptError: "exit 1",
    });
    await open();
    chooseBranch("main");
    fireEvent.change(projectNameInput(), { target: { value: "wt" } });
    fireEvent.click(createButton());
    await waitFor(() =>
      expect(
        screen.getByText(
          "Worktree created, but the setup script failed: exit 1",
        ),
      ).toBeTruthy(),
    );
    expect(commands("openWorktree")).toHaveLength(1);
  });

  it("shows the git error when creation fails", async () => {
    addWorktree.mockResolvedValue({ success: false, error: "branch exists" });
    await open();
    chooseBranch("main");
    fireEvent.change(projectNameInput(), { target: { value: "wt" } });
    fireEvent.click(createButton());
    await waitFor(() => expect(screen.getByText("branch exists")).toBeTruthy());
    expect(commands("openWorktree")).toHaveLength(0);
  });

  it("closes from the header button", async () => {
    const { onClose } = await open();
    fireEvent.click(screen.getByLabelText("Close"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows the loading state before the data arrives", () => {
    mockRequest.mockImplementation(() => new Promise(() => {}));
    render(<NewWorktreeDialog onClose={vi.fn()} />);
    expect(screen.getByText("Loading...")).toBeTruthy();
  });

  it("falls back to the root when reading the remembered location throws", async () => {
    const originalGet = localStorage.getItem;
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
      removeItem: () => {},
      clear: () => {},
    });
    await open();
    expect(textInputs()[2].value).toBe(ROOT);
    vi.stubGlobal("localStorage", {
      getItem: originalGet,
      setItem: () => {
        throw new Error("denied");
      },
      removeItem: () => {},
      clear: () => {},
    });
  });

  it("picks a folder and remembers it, tolerating storage failures", async () => {
    mockRequest.mockImplementation((command: string) => {
      if (command === "getBranches") return Promise.resolve([]);
      if (command === "getTags") return Promise.resolve([]);
      if (command === "getWorkspaceRoot")
        return Promise.resolve({ root: ROOT });
      if (command === "getWorktrees") return Promise.resolve({ data: [] });
      if (command === "pickFolder")
        return Promise.resolve({ success: true, path: "/new/place" });
      return Promise.resolve(undefined);
    });
    await open();
    fireEvent.click(screen.getByTitle("Browse..."));
    await waitFor(() => expect(textInputs()[2].value).toBe("/new/place"));

    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => {
        throw new Error("denied");
      },
      removeItem: () => {},
      clear: () => {},
    });
    mockRequest.mockImplementation((command: string) => {
      if (command === "getBranches") return Promise.resolve([]);
      if (command === "getTags") return Promise.resolve([]);
      if (command === "getWorkspaceRoot")
        return Promise.resolve({ root: ROOT });
      if (command === "getWorktrees") return Promise.resolve({ data: [] });
      if (command === "pickFolder")
        return Promise.resolve({ success: true, path: "/new/place" });
      return Promise.resolve(undefined);
    });
    cleanup();
    await open();
    fireEvent.click(screen.getByTitle("Browse..."));
    await waitFor(() => expect(textInputs()[2].value).toBe("/new/place"));
  });

  it("toggles the setup section, script checkbox and tolerates include errors", async () => {
    mockRequest.mockImplementation((command: string) => {
      if (command === "getBranches") return Promise.resolve([]);
      if (command === "getTags") return Promise.resolve([]);
      if (command === "getWorkspaceRoot")
        return Promise.resolve({ root: ROOT });
      if (command === "getWorktrees") return Promise.resolve({ data: [] });
      if (command === "getWorktreeIncludeState")
        return Promise.reject(new Error("no include"));
      if (command === "openWorktreeIncludeFile")
        return Promise.reject(new Error("cannot edit"));
      return Promise.resolve(undefined);
    });
    await open();
    const header = screen.getByText(/Copy local project setup/);
    fireEvent.click(header);
    await waitFor(() =>
      expect(screen.getByText(/1 of 2 settings on/)).toBeTruthy(),
    );
    fireEvent.click(screen.getByText("Edit"));
    await waitFor(() => expect(screen.getByText("cannot edit")).toBeTruthy());

    const checkboxes = Array.from(
      document.querySelectorAll(".worktree-setup-option input"),
    ) as HTMLInputElement[];
    fireEvent.click(checkboxes[1]);
    expect(checkboxes[1].checked).toBe(true);
    fireEvent.click(checkboxes[1]);
    expect(checkboxes[1].checked).toBe(false);

    fireEvent.click(header);
    expect(screen.queryByText("Edit")).toBeNull();
  });

  it("updates the location text and the new branch toggle", async () => {
    await open();
    fireEvent.change(textInputs()[2], { target: { value: "/typed" } });
    expect(textInputs()[2].value).toBe("/typed");
    const checkboxes = Array.from(
      document.querySelectorAll(".worktree-dialog-checkbox-label input"),
    ) as HTMLInputElement[];
    fireEvent.click(checkboxes[0]);
    expect(checkboxes[0].checked).toBe(true);
  });

  it("ignores a create attempt when fields are missing", async () => {
    await open();
    fireEvent.click(createButton());
    expect(commands("createWorktree")).toHaveLength(0);
  });
});
