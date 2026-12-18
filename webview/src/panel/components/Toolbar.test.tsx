import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePanelStore } from "../../shared/store/panel-store";

vi.mock("../../shared/bridge", () => ({
  bridge: { request: vi.fn().mockResolvedValue({}), onEvent: () => () => {} },
  bridgeWithProgress: vi.fn().mockResolvedValue({}),
}));

const { Toolbar } = await import("./Toolbar");

beforeEach(() => {
  vi.useFakeTimers();
  usePanelStore.setState({
    filter: {
      searchQuery: "",
      branch: "",
      author: "",
      dateRange: "",
      file: "",
    },
    commits: [
      { hash: "a", authorName: "Zoe", message: "m", date: "", parents: [] },
      { hash: "b", authorName: "adam", message: "m", date: "", parents: [] },
    ] as never,
    branches: [{ name: "main" }, { name: "dev" }] as never,
    currentBranch: "main",
    visibleColumns: { author: true, date: true, hash: true },
    fetchInitialData: vi.fn().mockResolvedValue(undefined),
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function searchInput() {
  return screen.getByPlaceholderText("Text or hash") as HTMLInputElement;
}

describe("Toolbar", () => {
  it("debounces the search query into the store", () => {
    render(<Toolbar />);
    fireEvent.change(searchInput(), { target: { value: "fix" } });
    expect(usePanelStore.getState().filter.searchQuery).toBe("");
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(usePanelStore.getState().filter.searchQuery).toBe("fix");
  });

  it("collapses rapid typing into one filter update", () => {
    render(<Toolbar />);
    fireEvent.change(searchInput(), { target: { value: "f" } });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    fireEvent.change(searchInput(), { target: { value: "fi" } });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(usePanelStore.getState().filter.searchQuery).toBe("fi");
  });

  it("clears the search box and the filter", () => {
    render(<Toolbar />);
    fireEvent.change(searchInput(), { target: { value: "fix" } });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    const clear = searchInput().parentElement?.querySelector("div");
    expect(clear).toBeTruthy();
    fireEvent.click(clear as HTMLElement);
    expect(searchInput().value).toBe("");
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(usePanelStore.getState().filter.searchQuery).toBe("");
  });

  it("offers the authors sorted case-insensitively", () => {
    render(<Toolbar />);
    fireEvent.click(screen.getByText("User"));
    expect(screen.getByText("adam")).toBeTruthy();
    expect(screen.getByText("Zoe")).toBeTruthy();
    expect(
      screen.getByText("adam").compareDocumentPosition(screen.getByText("Zoe")),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("filters by the picked author and toggles it off", () => {
    render(<Toolbar />);
    fireEvent.click(screen.getByText("User"));
    fireEvent.click(screen.getByText("Zoe"));
    expect(usePanelStore.getState().filter.author).toBe("Zoe");
    fireEvent.click(screen.getByText("User: Zoe"));
    fireEvent.click(screen.getByText("Zoe"));
    expect(usePanelStore.getState().filter.author).toBe("");
  });

  it("clears the author with the clear button", () => {
    usePanelStore.setState({
      filter: {
        searchQuery: "",
        branch: "",
        author: "Zoe",
        dateRange: "",
        file: "",
      },
    });
    render(<Toolbar />);
    const clear = screen.getByText("User: Zoe").parentElement
      ?.lastElementChild as HTMLElement;
    fireEvent.click(clear);
    expect(usePanelStore.getState().filter.author).toBe("");
  });

  it("lists the local branches in the branch filter", () => {
    render(<Toolbar />);
    fireEvent.click(screen.getByText("Branch"));
    expect(screen.getByText("main")).toBeTruthy();
    expect(screen.getByText("dev")).toBeTruthy();
    // "All branches" only appears once a branch filter is active.
    expect(screen.queryByText("All branches")).toBeNull();
  });

  it("selects a branch and shows it on the button", () => {
    render(<Toolbar />);
    fireEvent.click(screen.getByText("Branch"));
    fireEvent.click(screen.getByText("dev"));
    expect(usePanelStore.getState().filter.branch).toBe("dev");
    expect(screen.getByText("Branch: dev")).toBeTruthy();
  });

  it("clears the branch filter with All branches", () => {
    usePanelStore.setState({
      filter: {
        searchQuery: "",
        branch: "dev",
        author: "",
        dateRange: "",
        file: "",
      },
    });
    render(<Toolbar />);
    fireEvent.click(screen.getByText("Branch: dev"));
    fireEvent.click(screen.getByText("All branches"));
    expect(usePanelStore.getState().filter.branch).toBe("");
  });

  it("shows the date range labels instead of the raw keys", () => {
    render(<Toolbar />);
    fireEvent.click(screen.getByText("Date"));
    expect(screen.getByText("Today")).toBeTruthy();
    expect(screen.getByText("Last 7 days")).toBeTruthy();
    fireEvent.click(screen.getByText("Last 7 days"));
    expect(usePanelStore.getState().filter.dateRange).toBe("7days");
    expect(screen.getByText("Date: Last 7 days")).toBeTruthy();
  });

  it("filters the dropdown items by the typed query", () => {
    render(<Toolbar />);
    fireEvent.click(screen.getByText("Branch"));
    const box = screen.getByPlaceholderText("Select branch...");
    fireEvent.change(box, { target: { value: "de" } });
    expect(screen.queryByText("main")).toBeNull();
    expect(screen.getByText("dev")).toBeTruthy();
  });

  it("matches the date range query against its label", () => {
    render(<Toolbar />);
    fireEvent.click(screen.getByText("Date"));
    fireEvent.change(screen.getByPlaceholderText("Select date range..."), {
      target: { value: "7" },
    });
    expect(screen.getByText("Last 7 days")).toBeTruthy();
    expect(screen.queryByText("Today")).toBeNull();
  });

  it("shows the empty state when nothing matches", () => {
    render(<Toolbar />);
    fireEvent.click(screen.getByText("Branch"));
    fireEvent.change(screen.getByPlaceholderText("Select branch..."), {
      target: { value: "zzz" },
    });
    expect(screen.getByText("No matches")).toBeTruthy();
  });

  it("closes the dropdown on Escape", () => {
    render(<Toolbar />);
    fireEvent.click(screen.getByText("Branch"));
    fireEvent.keyDown(screen.getByPlaceholderText("Select branch..."), {
      key: "Escape",
    });
    expect(screen.queryByPlaceholderText("Select branch...")).toBeNull();
  });

  it("closes the dropdown when clicking outside", () => {
    render(<Toolbar />);
    fireEvent.click(screen.getByText("Branch"));
    fireEvent.mouseDown(document.body);
    expect(screen.queryByPlaceholderText("Select branch...")).toBeNull();
  });

  it("keeps only one dropdown open at a time", () => {
    render(<Toolbar />);
    fireEvent.click(screen.getByText("Branch"));
    fireEvent.click(screen.getByText("User"));
    expect(screen.queryByPlaceholderText("Select branch...")).toBeNull();
    expect(screen.getByPlaceholderText("Select user...")).toBeTruthy();
  });

  it("toggles the column visibility from the view options menu", () => {
    render(<Toolbar />);
    fireEvent.click(document.querySelectorAll("button")[0]);
    expect(screen.getByText("Columns")).toBeTruthy();
    fireEvent.click(screen.getByText("Author"));
    expect(usePanelStore.getState().visibleColumns.author).toBe(false);
    expect(screen.getByText("Author").parentElement?.textContent).toBe(
      "Author",
    );
  });

  it("checks the visible columns in the view options menu", () => {
    render(<Toolbar />);
    fireEvent.click(document.querySelectorAll("button")[0]);
    const rows = Array.from(document.querySelectorAll("div")).filter(
      (d) => d.textContent === "✓Date",
    );
    expect(rows).toHaveLength(1);
  });

  it("closes the view options menu on Escape", () => {
    render(<Toolbar />);
    fireEvent.click(document.querySelectorAll("button")[0]);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByText("Columns")).toBeNull();
  });

  it("shows a file history chip and clears it on the ✕", () => {
    usePanelStore.setState({
      filter: {
        searchQuery: "",
        branch: "",
        author: "",
        dateRange: "",
        file: "src/app.ts",
      },
    });
    render(<Toolbar />);
    expect(screen.getByText("History:")).toBeTruthy();
    expect(screen.getByText("app.ts")).toBeTruthy();
    const chip = screen.getByText("History:").parentElement as HTMLElement;
    fireEvent.click(chip.lastElementChild as HTMLElement);
    expect(usePanelStore.getState().filter.file).toBe("");
  });

  it("hides the file chip without a file filter", () => {
    render(<Toolbar />);
    expect(screen.queryByText("History:")).toBeNull();
  });

  it("clears the date filter from the active filter button", () => {
    usePanelStore.setState({
      filter: {
        searchQuery: "",
        branch: "",
        author: "",
        dateRange: "today",
        file: "",
      },
    });
    render(<Toolbar />);
    const clear = screen.getByText("Date: Today").parentElement
      ?.lastElementChild as HTMLElement;
    fireEvent.mouseEnter(clear);
    fireEvent.mouseLeave(clear);
    fireEvent.click(clear);
    expect(usePanelStore.getState().filter.dateRange).toBe("");
  });

  it("closes the user and date dropdowns on Escape", () => {
    render(<Toolbar />);
    fireEvent.click(screen.getByText("User"));
    fireEvent.keyDown(screen.getByPlaceholderText("Select user..."), {
      key: "Escape",
    });
    expect(screen.queryByPlaceholderText("Select user...")).toBeNull();

    fireEvent.click(screen.getByText("Date"));
    fireEvent.keyDown(screen.getByPlaceholderText("Select date range..."), {
      key: "Escape",
    });
    expect(screen.queryByPlaceholderText("Select date range...")).toBeNull();
  });

  it("closes a dropdown on outside scroll and window blur", () => {
    render(<Toolbar />);
    fireEvent.click(screen.getByText("Branch"));
    fireEvent.scroll(document.body);
    expect(screen.queryByPlaceholderText("Select branch...")).toBeNull();

    fireEvent.click(screen.getByText("Branch"));
    fireEvent.blur(window);
    expect(screen.queryByPlaceholderText("Select branch...")).toBeNull();
  });

  it("styles the search input on hover, focus and blur", () => {
    render(<Toolbar />);
    const input = searchInput();
    fireEvent.mouseEnter(input);
    fireEvent.mouseLeave(input);
    fireEvent.focus(input);
    fireEvent.mouseLeave(input);
    fireEvent.blur(input);
    expect(input.style.borderColor).toBeTruthy();
  });

  it("clears the search box and handles its hover", () => {
    render(<Toolbar />);
    fireEvent.change(searchInput(), { target: { value: "fix" } });
    const clear = searchInput().parentElement?.lastElementChild as HTMLElement;
    fireEvent.mouseEnter(clear);
    fireEvent.mouseLeave(clear);
    fireEvent.click(clear);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(usePanelStore.getState().filter.searchQuery).toBe("");
  });

  it("handles hover on the view options button and its rows", () => {
    render(<Toolbar />);
    const eye = document.querySelectorAll("button")[0] as HTMLElement;
    fireEvent.mouseEnter(eye);
    fireEvent.mouseLeave(eye);
    fireEvent.click(eye);
    const row = screen.getByText("Author").parentElement as HTMLElement;
    fireEvent.mouseEnter(row);
    fireEvent.mouseLeave(row);
    expect(screen.getByText("Columns")).toBeTruthy();
  });

  it("closes the view options menu on an outside click", () => {
    render(<Toolbar />);
    fireEvent.click(document.querySelectorAll("button")[0]);
    fireEvent.mouseDown(document.body);
    expect(screen.queryByText("Columns")).toBeNull();
  });

  it("handles hover on the file chip close button", () => {
    usePanelStore.setState({
      filter: {
        searchQuery: "",
        branch: "",
        author: "",
        dateRange: "",
        file: "src/app.ts",
      },
    });
    render(<Toolbar />);
    const chip = screen.getByText("History:").parentElement as HTMLElement;
    const close = chip.lastElementChild as HTMLElement;
    fireEvent.mouseEnter(close);
    fireEvent.mouseLeave(close);
    expect(close.style.opacity).toBe("0.5");
  });

  it("handles hover on dropdown items and input blur", () => {
    render(<Toolbar />);
    fireEvent.click(screen.getByText("Branch"));
    const input = screen.getByPlaceholderText("Select branch...");
    fireEvent.focus(input);
    fireEvent.blur(input);
    const item = screen.getByText("main");
    fireEvent.mouseEnter(item);
    fireEvent.mouseLeave(item);
    expect(item.style.background).toBe("transparent");
  });
});
