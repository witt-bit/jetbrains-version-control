import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { installVscodeStub } from "../test/vscodeStub.ts";

installVscodeStub({
  workspace: { workspaceFolders: [] },
  window: {},
});

let RepositoriesViewProvider: typeof import("./repositoriesViewProvider.ts").RepositoriesViewProvider;
let RepositoryTreeItem: typeof import("./repositoriesViewProvider.ts").RepositoryTreeItem;

before(async () => {
  ({ RepositoriesViewProvider, RepositoryTreeItem } = await import(
    "./repositoriesViewProvider.ts"
  ));
});

const repos = [
  { name: "app", root: "/work/app" },
  { name: "lib", root: "/work/lib" },
];

describe("RepositoriesViewProvider", () => {
  it("lists every repository with its branch and the active check", async () => {
    const provider = new RepositoriesViewProvider(
      repos,
      () => "/work/lib",
      async (root) => (root === "/work/app" ? "main" : "feature/x"),
    );

    const items = await provider.getChildren();
    assert.equal(items.length, 2);

    const [app, lib] = items;
    assert.equal(app.label, "app");
    assert.equal(app.description, "main");
    assert.equal(app.contextValue, "repository");
    assert.equal((app.iconPath as { id?: string } | undefined)?.id, "repo");
    assert.equal(app.command?.command, "git-brains.selectRepository");
    assert.deepEqual(app.command?.arguments, ["/work/app"]);
    assert.equal(app.resourceUri?.fsPath, "/work/app");

    assert.equal(lib.description, "feature/x");
    assert.equal(lib.contextValue, "selectedRepository");
    assert.equal((lib.iconPath as { id?: string } | undefined)?.id, "check");
  });

  it("does not expand repository rows", async () => {
    const provider = new RepositoriesViewProvider(
      repos,
      () => "/work/app",
      async () => "main",
    );
    const [item] = await provider.getChildren();
    assert.deepEqual(await provider.getChildren(item), []);
  });

  it("hides the branch when the repository has none", async () => {
    const provider = new RepositoriesViewProvider(
      repos,
      () => "/work/app",
      async () => null,
    );
    const [app] = await provider.getChildren();
    assert.equal(app.description, undefined);
    assert.equal(app.tooltip, "/work/app");
  });

  it("falls back to no branch when reading it fails", async () => {
    const provider = new RepositoriesViewProvider(
      repos,
      () => "/work/app",
      async () => {
        throw new Error("not a repository");
      },
    );
    const [app] = await provider.getChildren();
    assert.equal(app.description, undefined);
  });

  it("drags repositories as a text/uri-list", () => {
    const provider = new RepositoriesViewProvider(repos, () => null);
    const items = repos.map(
      (repo) => new RepositoryTreeItem(repo, null, false),
    );
    const written: Record<string, unknown> = {};
    provider.handleDrag(items, {
      set: (mime: string, item: unknown) => {
        written[mime] = item;
      },
    } as never);

    assert.deepEqual(Object.keys(written), ["text/uri-list"]);
    assert.equal(
      (written["text/uri-list"] as { value: string }).value,
      "file:///work/app\r\nfile:///work/lib",
    );
    assert.deepEqual(provider.dropMimeTypes, []);
  });

  it("fires onDidChangeTreeData on refresh", () => {
    const provider = new RepositoriesViewProvider(repos, () => null);
    const fired: unknown[] = [];
    provider.onDidChangeTreeData((e) => fired.push(e));
    provider.refresh();
    assert.deepEqual(fired, [undefined]);
  });
});
