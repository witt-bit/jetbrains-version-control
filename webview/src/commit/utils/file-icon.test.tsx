import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { getCommitFileIcon } from "./file-icon";

afterEach(cleanup);

function html(filePath: string): string {
  const Icon = getCommitFileIcon(filePath);
  const { container } = render(<Icon />);
  return container.innerHTML;
}

describe("getCommitFileIcon", () => {
  it("uses the vscode icon for a known extension", () => {
    const out = html("src/app.ts");
    expect(out).toContain("<svg");
    // The TypeScript icon is not the IDEA text fallback (4 horizontal lines).
    expect(out).not.toContain("M3 3.5h10M3 6.5h10M3 9.5h10M3 12.5h7");
  });

  it("uses the IDEA text icon for an unknown extension", () => {
    const out = html("notes.unknownext");
    expect(out).toContain("M3 3.5h10M3 6.5h10M3 9.5h10M3 12.5h7");
  });

  it("uses the IDEA text icon for a file with no extension", () => {
    expect(html("LICENSE")).toContain("M3 3.5h10M3 6.5h10M3 9.5h10M3 12.5h7");
  });

  it("recognises special file names without an extension", () => {
    expect(html("Dockerfile")).not.toContain(
      "M3 3.5h10M3 6.5h10M3 9.5h10M3 12.5h7",
    );
  });

  it("recognises special file names with an unrelated extension", () => {
    expect(html("path/to/Cargo.toml")).not.toContain(
      "M3 3.5h10M3 6.5h10M3 9.5h10M3 12.5h7",
    );
  });

  it("matches the extension case-insensitively", () => {
    expect(html("README.MD")).not.toContain(
      "M3 3.5h10M3 6.5h10M3 9.5h10M3 12.5h7",
    );
  });
});
