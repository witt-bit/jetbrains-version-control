import { describe, expect, it } from "vitest";
import { compactRefLabel } from "./refLabel";

describe("compactRefLabel", () => {
  it("keeps a simple branch name", () => {
    expect(compactRefLabel("main")).toBe("main");
  });

  it("drops the folder path", () => {
    expect(compactRefLabel("feature/login")).toBe("login");
  });

  it("drops the remote part of a merged label", () => {
    expect(compactRefLabel("origin & release/1.2")).toBe("1.2");
    expect(compactRefLabel("origin & main")).toBe("main");
  });

  it("falls back to the original label when the leaf is empty", () => {
    expect(compactRefLabel("origin/")).toBe("origin/");
  });
});
