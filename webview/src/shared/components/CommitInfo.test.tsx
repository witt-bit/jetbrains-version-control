import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { setLocale } from "../i18n";
import type { Commit } from "../types/git";
import { CommitInfo } from "./CommitInfo";

afterEach(cleanup);

const BASE: Commit = {
  hash: "abcdef1234567890",
  shortHash: "abcdef1",
  parents: [],
  authorName: "Ada",
  authorEmail: "ada@example.com",
  authorDate: "2026-01-02T03:04:05",
  subject: "Fix the thing",
  body: "",
  refs: [],
};

function renderInfo(overrides: Partial<Commit> = {}) {
  const { container } = render(
    <CommitInfo commit={{ ...BASE, ...overrides }} />,
  );
  return container;
}

describe("CommitInfo", () => {
  it("shows the subject, hash, author and date", () => {
    setLocale("en");
    const container = renderInfo();
    expect(screen.getByText("Fix the thing")).toBeTruthy();
    expect(screen.getByText("abcdef1")).toBeTruthy();
    expect(container.textContent).toContain("Ada");
    expect(container.textContent).toContain("on 2026-01-02 03:04");
  });

  it("renders the body only when present", () => {
    renderInfo({ body: "Details here" });
    expect(screen.getByText("Details here")).toBeTruthy();
    cleanup();
    renderInfo();
    expect(screen.queryByText("Details here")).toBeNull();
  });

  it("linkifies URLs in the subject", () => {
    renderInfo({ subject: "See https://example.com/x for details" });
    const link = screen.getByRole("link", { name: "https://example.com/x" });
    expect(link.getAttribute("href")).toBe("https://example.com/x");
    expect(link.getAttribute("target")).toBe("_blank");
  });

  it("renders the author email as a mailto link", () => {
    renderInfo();
    const link = screen.getByRole("link", { name: "<ada@example.com>" });
    expect(link.getAttribute("href")).toBe("mailto:ada@example.com");
  });

  it("omits the mailto link when there is no email", () => {
    renderInfo({ authorEmail: "" });
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("keeps a date that is not parseable as-is", () => {
    const container = renderInfo({ authorDate: "not a date" });
    expect(container.textContent).toContain("on not a date");
  });

  it("lists branches, remote branches, tags and HEAD", () => {
    renderInfo({
      refs: [
        { type: "branch", name: "main" },
        { type: "remote-branch", name: "origin/main" },
        { type: "tag", name: "v1.0.0" },
        { type: "HEAD", name: "HEAD" },
      ],
    });
    for (const label of ["main", "origin/main", "v1.0.0", "HEAD"]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
  });

  it("hides the remote HEAD symbolic ref", () => {
    renderInfo({
      refs: [
        { type: "remote-branch", name: "origin/HEAD" },
        { type: "branch", name: "main" },
      ],
    });
    expect(screen.queryByText("origin/HEAD")).toBeNull();
    expect(screen.getByText("main")).toBeTruthy();
  });

  it("shows no ref row when every ref is filtered out", () => {
    const { container } = render(
      <CommitInfo
        commit={{
          ...BASE,
          refs: [{ type: "remote-branch", name: "origin/HEAD" }],
        }}
      />,
    );
    expect(container.querySelectorAll("svg")).toHaveLength(0);
  });
});
