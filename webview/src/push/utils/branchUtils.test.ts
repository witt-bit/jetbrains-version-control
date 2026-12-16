import { describe, expect, it } from "vitest";
import {
  type BranchInfo,
  formatPushRoute,
  formatRemoteBranchLabel,
  groupAndSortBranches,
} from "./branchUtils";

describe("formatRemoteBranchLabel", () => {
  it("formats remote and branch with a spaced colon", () => {
    expect(formatRemoteBranchLabel("origin", "main")).toBe("origin : main");
  });

  it("keeps slashes inside the branch name", () => {
    expect(formatRemoteBranchLabel("upstream", "feature/login")).toBe(
      "upstream : feature/login",
    );
  });
});

describe("formatPushRoute", () => {
  it("formats the local → remote : branch route", () => {
    expect(formatPushRoute("feature/x", "origin", "feature/x")).toBe(
      "feature/x → origin : feature/x",
    );
  });
});

describe("groupAndSortBranches", () => {
  const branch = (name: string, isRemote: boolean): BranchInfo => ({
    name,
    isRemote,
  });

  it("ignores local branches", () => {
    const groups = groupAndSortBranches([
      branch("main", false),
      branch("origin/main", true),
    ]);
    expect(groups).toEqual([{ remote: "origin", branches: ["main"] }]);
  });

  it("skips remote entries without a slash", () => {
    const groups = groupAndSortBranches([branch("weird", true)]);
    expect(groups).toEqual([]);
  });

  it("splits only on the first slash", () => {
    const groups = groupAndSortBranches([branch("origin/feature/deep", true)]);
    expect(groups).toEqual([{ remote: "origin", branches: ["feature/deep"] }]);
  });

  it("groups branches per remote", () => {
    const groups = groupAndSortBranches([
      branch("origin/main", true),
      branch("upstream/develop", true),
      branch("origin/dev", true),
    ]);
    expect(groups).toEqual([
      { remote: "origin", branches: ["dev", "main"] },
      { remote: "upstream", branches: ["develop"] },
    ]);
  });

  it("sorts branch names case-insensitively inside a group", () => {
    const groups = groupAndSortBranches([
      branch("origin/Zebra", true),
      branch("origin/apple", true),
      branch("origin/Banana", true),
    ]);
    expect(groups[0].branches).toEqual(["apple", "Banana", "Zebra"]);
  });

  it("returns an empty list for empty input", () => {
    expect(groupAndSortBranches([])).toEqual([]);
  });

  it("preserves first-seen remote order", () => {
    const groups = groupAndSortBranches([
      branch("zeta/x", true),
      branch("alpha/y", true),
      branch("zeta/z", true),
    ]);
    expect(groups.map((g) => g.remote)).toEqual(["zeta", "alpha"]);
  });
});
