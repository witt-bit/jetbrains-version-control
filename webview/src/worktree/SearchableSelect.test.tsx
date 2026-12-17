import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  SearchableSelect,
  type SearchableSelectOption,
} from "./SearchableSelect";

/**
 * The New Worktree branch picker is the only caller, and its markers carry all
 * the meaning now that the "(current)" / "remote" / "tag" words are gone: the
 * icon says what the entry is, the dimmed suffix says which worktree already
 * holds that branch. Both were wrong once, so they are pinned here.
 */

afterEach(cleanup);

const OPTIONS: SearchableSelectOption[] = [
  {
    value: "main",
    label: "main",
    icon: <svg data-testid="icon-main" />,
    suffix: "repo-main",
  },
  {
    value: "feature-x",
    label: "feature-x",
    icon: <svg data-testid="icon-b" />,
  },
  { value: "v1.0.0", label: "v1.0.0", suffix: "tag-worktree" },
];

function open() {
  const { container } = render(
    <SearchableSelect
      options={OPTIONS}
      value="main"
      onChange={() => {}}
      selectedSuffix="repo-main"
    />,
  );
  const display = container.querySelector(".ss-select-display");
  if (!display) throw new Error("display box not found");
  fireEvent.click(display);
  return container;
}

describe("SearchableSelect", () => {
  it("shows the selected value's dimmed suffix next to its name", () => {
    const { container } = render(
      <SearchableSelect
        options={OPTIONS}
        value="main"
        onChange={() => {}}
        selectedSuffix="repo-main"
      />,
    );

    const suffix = container.querySelector(".ss-select-display-suffix");
    expect(suffix?.textContent).toBe("repo-main");
    // No parentheses: the name and the worktree are two separate things.
    expect(container.querySelector(".ss-select-display")?.textContent).toBe(
      "mainrepo-main",
    );
  });

  it("omits the suffix when the branch is not checked out anywhere", () => {
    const { container } = render(
      <SearchableSelect
        options={OPTIONS}
        value="feature-x"
        onChange={() => {}}
      />,
    );

    expect(container.querySelector(".ss-select-display-suffix")).toBeNull();
  });

  it("marks every occupied option in the list, not just the selected one", () => {
    const container = open();
    const suffixes = [...container.querySelectorAll(".ss-select-item-suffix")];

    // `main` and the tag are occupied; `feature-x` is not.
    expect(suffixes.map((s) => s.textContent)).toEqual([
      "repo-main",
      "tag-worktree",
    ]);
  });

  it("renders the icon inside each list item and in the display box", () => {
    const container = open();

    // The selected option's icon is drawn twice: display box and list row.
    expect(screen.getAllByTestId("icon-main")).toHaveLength(2);
    // An option that is not selected only appears in the list.
    expect(screen.getAllByTestId("icon-b")).toHaveLength(1);
    expect(
      container.querySelectorAll(".ss-select-item-icon").length,
    ).toBeGreaterThan(0);
    expect(container.querySelector(".ss-select-display-icon")).not.toBeNull();
  });

  it("filters the list as the user types, ignoring case", () => {
    const container = open();
    const input = container.querySelector(".ss-select-search-input");
    if (!input) throw new Error("search input not found");
    fireEvent.change(input, { target: { value: "FEAT" } });
    const labels = [...container.querySelectorAll(".ss-select-item-label")].map(
      (node) => node.textContent,
    );
    expect(labels).toEqual(["feature-x"]);
  });

  it("says so when nothing matches", () => {
    const container = open();
    const input = container.querySelector(".ss-select-search-input");
    if (!input) throw new Error("search input not found");
    fireEvent.change(input, { target: { value: "zzz" } });
    expect(container.querySelector(".ss-select-empty")).not.toBeNull();
    expect(container.querySelectorAll(".ss-select-item").length).toBe(0);
  });

  it("closes on Escape and on a click outside", () => {
    const container = open();
    const input = container.querySelector(".ss-select-search-input");
    if (!input) throw new Error("search input not found");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(container.querySelector(".ss-select-dropdown")).toBeNull();

    fireEvent.click(container.querySelector(".ss-select-display") as Element);
    expect(container.querySelector(".ss-select-dropdown")).not.toBeNull();
    fireEvent.mouseDown(document.body);
    expect(container.querySelector(".ss-select-dropdown")).toBeNull();
  });

  it("reports the picked value and closes", () => {
    const picked: string[] = [];
    const { container } = render(
      <SearchableSelect
        options={OPTIONS}
        value="main"
        onChange={(value) => picked.push(value)}
      />,
    );
    fireEvent.click(container.querySelector(".ss-select-display") as Element);
    const items = container.querySelectorAll(".ss-select-item");
    fireEvent.click(items[1] as Element);
    expect(picked).toEqual(["feature-x"]);
    expect(container.querySelector(".ss-select-dropdown")).toBeNull();
  });

  it("shows the group heading and the placeholder", () => {
    const { container } = render(
      <SearchableSelect
        options={[{ value: "a", label: "a", group: "Local" }]}
        value=""
        placeholder="Pick me"
        onChange={() => {}}
      />,
    );
    expect(container.textContent).toContain("Pick me");
    fireEvent.click(container.querySelector(".ss-select-display") as Element);
    expect(container.querySelector(".ss-select-item-group")?.textContent).toBe(
      "Local",
    );
  });
});
