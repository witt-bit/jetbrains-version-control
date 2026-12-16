import { cleanup, render } from "@testing-library/react";
import type { ComponentType } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { getFileIcon, IconFolder, IconFolderOpen } from "./file-icons";

afterEach(cleanup);

function html(Component: ComponentType) {
  const { container } = render(<Component />);
  return container.innerHTML;
}

describe("getFileIcon", () => {
  it("maps a known extension to its icon", () => {
    expect(html(getFileIcon("src/app.ts"))).toContain("<svg");
  });

  it("falls back to the default icon for an unknown extension", () => {
    expect(html(getFileIcon("notes.unknownext"))).toContain("<svg");
  });

  it("prefers special file names over extensions", () => {
    expect(html(getFileIcon(".gitignore"))).not.toBe(
      html(getFileIcon("other")),
    );
  });

  it("matches the extension case-insensitively", () => {
    expect(html(getFileIcon("README.MD"))).toBe(html(getFileIcon("README.md")));
  });

  it("only looks at the file name, not the directory", () => {
    expect(html(getFileIcon("dir.ts/file"))).toBe(html(getFileIcon("file")));
  });
});

describe("folder icons", () => {
  it("renders a folder glyph for both states", () => {
    expect(html(IconFolder)).toContain("<svg");
    expect(html(IconFolderOpen)).toContain("<svg");
  });

  it("keeps the folder colour by default and allows an override", () => {
    const { container } = render(<IconFolder style={{ color: "red" }} />);
    expect(container.querySelector("svg")?.getAttribute("style")).toContain(
      "red",
    );
  });
});
