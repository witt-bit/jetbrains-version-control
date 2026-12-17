import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MergeBlock } from "../../shared/models/merge";

let highlighter: unknown = null;
vi.mock("../../shared/hooks/useShiki", () => ({
  useShiki: () => highlighter,
}));

const { MergeColumn } = await import("./MergeColumn");

type Opts = { lang: string; theme: string };

/** A highlighter that echoes the line and records the options it was given. */
function recordingHighlighter(seen: Opts[]) {
  return {
    codeToTokens: (line: string, opts: Opts) => {
      seen.push(opts);
      return [[{ content: line, color: "#abc" }]];
    },
  };
}

const block = (overrides: Partial<MergeBlock> = {}): MergeBlock => ({
  id: "b1",
  state: "conflict",
  baseLines: ["base"],
  leftLines: ["left-1", "left-2"],
  rightLines: ["right-1"],
  resultLines: ["left-1"],
  isResolved: false,
  leftAccepted: false,
  rightAccepted: false,
  leftSkipped: false,
  rightSkipped: false,
  ...overrides,
});

function column(
  side: "left" | "center" | "right",
  overrides: Partial<MergeBlock> = {},
  language = "typescript",
) {
  return render(
    <MergeColumn block={block(overrides)} side={side} language={language} />,
  );
}

function spans(container: HTMLElement) {
  return Array.from(container.querySelectorAll("span"));
}

beforeEach(() => {
  highlighter = null;
});

afterEach(() => {
  cleanup();
  document.body.className = "";
});

describe("language mapping", () => {
  const cases: Array<[string, string]> = [
    ["typescriptreact", "tsx"],
    ["javascriptreact", "jsx"],
    ["plaintext", "text"],
    ["typescript", "typescript"],
    ["javascript", "javascript"],
    ["json", "json"],
    ["css", "css"],
    ["html", "html"],
    ["markdown", "markdown"],
    ["python", "typescript"],
    ["TypeScriptReact", "tsx"],
  ];

  for (const [language, expected] of cases) {
    it(`maps ${language} to ${expected}`, () => {
      const seen: Opts[] = [];
      highlighter = recordingHighlighter(seen);
      column("left", { state: "equal" }, language);
      expect(seen[0].lang).toBe(expected);
    });
  }
});

describe("theme", () => {
  it("uses the dark theme in a dark workbench", () => {
    const seen: Opts[] = [];
    highlighter = recordingHighlighter(seen);
    document.body.classList.add("vscode-dark");
    column("left", { state: "equal" });
    expect(seen[0].theme).toBe("github-dark");
  });

  it("uses the dark theme for high contrast", () => {
    const seen: Opts[] = [];
    highlighter = recordingHighlighter(seen);
    document.body.classList.add("vscode-high-contrast");
    column("left", { state: "equal" });
    expect(seen[0].theme).toBe("github-dark");
  });

  it("uses the light theme otherwise", () => {
    const seen: Opts[] = [];
    highlighter = recordingHighlighter(seen);
    document.body.classList.add("vscode-light");
    column("left", { state: "equal" });
    expect(seen[0].theme).toBe("github-light");
  });
});

describe("span merging", () => {
  it("carries both the syntax color and the word-diff background", () => {
    highlighter = {
      codeToTokens: (line: string) => [
        [
          { content: line.slice(0, 4), color: "#111" },
          { content: line.slice(4), color: "#222" },
        ],
      ],
    };
    const { container } = column("left", { rightLines: ["left-9"] });
    const merged = spans(container).filter((s) => s.style.backgroundColor);
    expect(merged.length).toBeGreaterThan(0);
    expect(merged.every((s) => s.style.color !== "")).toBe(true);
  });

  it("accepts the legacy { tokens } shape", () => {
    highlighter = {
      codeToTokens: (line: string) => ({
        tokens: [[{ content: line, color: "#abc" }]],
      }),
    };
    const { container } = column("left", { state: "equal" });
    expect(spans(container).some((s) => s.textContent === "left-1")).toBe(true);
  });

  it("falls back to word diff only before the highlighter loads", () => {
    const { container } = column("left", { rightLines: ["left-9"] });
    const tinted = spans(container).filter((s) => s.style.backgroundColor);
    expect(tinted.length).toBeGreaterThan(0);
  });

  it("tolerates a highlighter that returns no lines", () => {
    highlighter = { codeToTokens: () => [] };
    const { container } = column("left", { state: "equal" });
    expect(container.textContent).toContain("left-1");
  });
});

describe("center word diff", () => {
  it("diffs the result against the right side when only the left is decided", () => {
    const { container } = column("center", {
      leftAccepted: true,
      rightLines: ["left-9"],
      resultLines: ["left-1"],
    });
    const tinted = spans(container).filter((s) => s.style.backgroundColor);
    expect(tinted.length).toBeGreaterThan(0);
  });

  it("diffs the result against the left side when only the right is decided", () => {
    const { container } = column("center", {
      rightAccepted: true,
      leftLines: ["left-9"],
      resultLines: ["left-1"],
    });
    const tinted = spans(container).filter((s) => s.style.backgroundColor);
    expect(tinted.length).toBeGreaterThan(0);
  });

  it("shows no word diff when both sides are decided", () => {
    const { container } = column("center", {
      leftAccepted: true,
      rightAccepted: true,
    });
    expect(
      spans(container).filter((s) => s.style.backgroundColor),
    ).toHaveLength(0);
  });

  it("shows no word diff for an equal block", () => {
    const { container } = column("center", { state: "equal" });
    expect(
      spans(container).filter((s) => s.style.backgroundColor),
    ).toHaveLength(0);
  });
});
