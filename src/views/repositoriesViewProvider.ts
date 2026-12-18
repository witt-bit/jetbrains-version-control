import * as vscode from "vscode";
import { GitService } from "../git/gitService.ts";
import { t } from "../i18n.ts";

export interface RepositoryViewEntry {
  name: string;
  root: string;
}

/**
 * One row per repository in the Commit container's Repositories view. Selecting
 * a row switches the active repository (the same command as clicking it);
 * dragging a row drops the repository path as a `text/uri-list`, which VS Code
 * editors and terminals accept as a folder drop.
 */
export class RepositoryTreeItem extends vscode.TreeItem {
  readonly repository: RepositoryViewEntry;

  constructor(
    repository: RepositoryViewEntry,
    branch: string | null,
    selected: boolean,
  ) {
    super(repository.name, vscode.TreeItemCollapsibleState.None);
    this.repository = repository;
    this.resourceUri = vscode.Uri.file(repository.root);
    this.description = branch ?? undefined;
    this.tooltip = branch ? `${repository.root}\n${branch}` : repository.root;
    this.iconPath = new vscode.ThemeIcon(selected ? "check" : "repo");
    this.contextValue = selected ? "selectedRepository" : "repository";
    this.command = {
      command: "git-brains.selectRepository",
      title: t("Select Repository"),
      arguments: [repository.root],
    };
    this.accessibilityInformation = {
      label: t("Repository {0}", repository.name),
    };
  }
}

export class RepositoriesViewProvider
  implements
    vscode.TreeDataProvider<RepositoryTreeItem>,
    vscode.TreeDragAndDropController<RepositoryTreeItem>,
    vscode.Disposable
{
  readonly dragMimeTypes = ["text/uri-list"];
  readonly dropMimeTypes: readonly string[] = [];

  private readonly changeEmitter = new vscode.EventEmitter<
    RepositoryTreeItem | undefined
  >();
  readonly onDidChangeTreeData = this.changeEmitter.event;

  private readonly repositories: RepositoryViewEntry[];
  private readonly getCurrentRoot: () => string | null;
  private readonly getBranch: (root: string) => Promise<string | null>;

  constructor(
    repositories: RepositoryViewEntry[],
    getCurrentRoot: () => string | null,
    getBranch: (root: string) => Promise<string | null> = (root) =>
      new GitService(root).getCurrentBranch(),
  ) {
    this.repositories = repositories;
    this.getCurrentRoot = getCurrentRoot;
    this.getBranch = getBranch;
  }

  getTreeItem(element: RepositoryTreeItem): vscode.TreeItem {
    return element;
  }

  async getChildren(
    element?: RepositoryTreeItem,
  ): Promise<RepositoryTreeItem[]> {
    if (element) return [];
    const currentRoot = this.getCurrentRoot();
    return Promise.all(
      this.repositories.map(async (repository) => {
        const branch = await this.getBranch(repository.root).catch(() => null);
        return new RepositoryTreeItem(
          repository,
          branch,
          repository.root === currentRoot,
        );
      }),
    );
  }

  /** Re-reads every repository's branch and moves the check to the active one. */
  refresh(): void {
    this.changeEmitter.fire(undefined);
  }

  handleDrag(
    source: readonly RepositoryTreeItem[],
    dataTransfer: vscode.DataTransfer,
  ): void {
    const uriList = source
      .map((item) => vscode.Uri.file(item.repository.root).toString())
      .join("\r\n");
    dataTransfer.set("text/uri-list", new vscode.DataTransferItem(uriList));
  }

  dispose(): void {
    this.changeEmitter.dispose();
  }
}
