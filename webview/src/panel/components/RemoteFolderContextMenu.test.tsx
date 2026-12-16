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
  runMenuAction: async (
    onClose: () => void,
    _what: string,
    fn: () => Promise<unknown>,
  ) => {
    onClose();
    await fn();
  },
}));

const { RemoteFolderContextMenu } = await import("./RemoteFolderContextMenu");

beforeEach(() => {
  mockRequest.mockReset().mockResolvedValue({
    remotes: [
      { name: "origin", url: "git@github.com:me/repo.git" },
      { name: "upstream", url: "git@github.com:org/repo.git" },
    ],
  });
});

afterEach(cleanup);

function setup(remoteName = "origin") {
  const onClose = vi.fn();
  const onEdit = vi.fn();
  const onRemove = vi.fn();
  render(
    <RemoteFolderContextMenu
      x={10}
      y={10}
      remoteName={remoteName}
      onClose={onClose}
      onEdit={onEdit}
      onRemove={onRemove}
    />,
  );
  return { onClose, onEdit, onRemove };
}

describe("RemoteFolderContextMenu", () => {
  it("offers Edit and Remove, with a separator between them", () => {
    setup();
    const labels = Array.from(
      document.querySelectorAll(".jgc-context-menu-item"),
    ).map((el) => el.textContent);
    expect(labels).toEqual(["Edit Remote", "Remove Remote"]);
    expect(
      document.querySelectorAll(".jgc-context-menu-separator"),
    ).toHaveLength(1);
  });

  it("hands the remote url to the Edit dialog", async () => {
    const { onEdit } = setup();
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("getRemoteUrls"),
    );
    fireEvent.click(screen.getByText("Edit Remote"));
    expect(onEdit).toHaveBeenCalledWith("origin", "git@github.com:me/repo.git");
  });

  it("hands the remote url to the Remove dialog and closes first", async () => {
    const { onRemove, onClose } = setup("upstream");
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("getRemoteUrls"),
    );
    fireEvent.click(screen.getByText("Remove Remote"));
    expect(onClose).toHaveBeenCalled();
    expect(onRemove).toHaveBeenCalledWith(
      "upstream",
      "git@github.com:org/repo.git",
    );
  });

  it("still works when the remote list cannot be read", async () => {
    mockRequest.mockRejectedValue(new Error("no remotes"));
    const { onEdit } = setup();
    fireEvent.click(screen.getByText("Edit Remote"));
    expect(onEdit).toHaveBeenCalledWith("origin", "");
  });

  it("passes an empty url when the remote is not in the list", async () => {
    const { onEdit } = setup("missing");
    await waitFor(() =>
      expect(mockRequest).toHaveBeenCalledWith("getRemoteUrls"),
    );
    fireEvent.click(screen.getByText("Edit Remote"));
    expect(onEdit).toHaveBeenCalledWith("missing", "");
  });
});
