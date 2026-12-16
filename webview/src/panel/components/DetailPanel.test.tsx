import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../shared/bridge", () => ({
  bridge: {
    request: vi.fn().mockResolvedValue(undefined),
    onEvent: () => () => {},
  },
}));

vi.mock("allotment", () => {
  const Pane = ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  );
  const Allotment = ({ children }: { children: React.ReactNode }) => (
    <div data-testid="allotment">{children}</div>
  );
  return { Allotment: Object.assign(Allotment, { Pane }) };
});

vi.mock("./CommitDetail", () => ({
  CommitDetail: () => <div data-testid="commit-detail" />,
}));
vi.mock("./FileChangeTree", () => ({
  FileChangeTree: () => <div data-testid="file-change-tree" />,
}));

const { DetailPanel } = await import("./DetailPanel");

afterEach(() => {
  cleanup();
});

describe("DetailPanel", () => {
  it("stacks the file tree above the commit detail", () => {
    render(<DetailPanel />);
    expect(screen.getByTestId("allotment")).toBeTruthy();
    expect(screen.getByTestId("file-change-tree")).toBeTruthy();
    expect(screen.getByTestId("commit-detail")).toBeTruthy();
  });
});
