import * as vscode from "vscode";
import type { GitCache } from "../git/cache.ts";
import type { GitService } from "../git/gitService.ts";
import { t } from "../i18n.ts";
import type { MessageRouter } from "../messages/messageRouter.ts";
import { getWebviewHtml } from "./html.ts";

/** Coalesces the many `commitStateChanged`/`gitStateChanged` broadcasts */
const BADGE_REFRESH_DEBOUNCE = 300;

export class CommitViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = "git-brains.commitPanel";

  private badgeTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly disposables: vscode.Disposable[] = [];

  private readonly extensionUri: vscode.Uri;
  private readonly messageRouter: MessageRouter;
  private readonly caches: GitCache[];
  private readonly gitServices: GitService[];
  /**
   * Hidden TreeView in the same container that carries the activity bar
   * badge. `WebviewView.badge` only exists once the view is resolved — the
   * first time the user opens it — so before that first click the badge
   * could never appear (microsoft/vscode#146330). `TreeView.badge` reaches
   * the container icon without any resolution, so it is the sole badge
   * source.
   */
  private readonly badgeView: vscode.TreeView<never>;

  constructor(
    extensionUri: vscode.Uri,
    messageRouter: MessageRouter,
    caches: GitCache[] = [],
    gitServices: GitService[] = [],
    badgeView: vscode.TreeView<never>,
  ) {
    this.extensionUri = extensionUri;
    this.messageRouter = messageRouter;
    this.caches = caches;
    this.gitServices = gitServices;
    this.badgeView = badgeView;
    this.disposables.push(
      this.messageRouter.onBroadcast((event) => {
        if (event === "commitStateChanged" || event === "gitStateChanged") {
          this.scheduleBadgeRefresh();
        }
      }),
    );
    // Window load: show the pending-changes count without waiting for the
    // first broadcast or for the user to open the panel.
    this.scheduleBadgeRefresh();
  }

  /** Recomputes the badge from the same source VS Code's SCM badge uses. */
  private async refreshBadge(): Promise<void> {
    let count = 0;
    for (const service of this.gitServices) {
      try {
        const files = await service.getWorkingTreeChanges();
        // Match VS Code's own SCM badge, which sums the resource states of every
        // visible repository's groups. It counts one state per distinct path, so
        // a path that is both staged and further modified counts once — not
        // twice, and staged-only paths are counted too.
        count += new Set(files.map((f) => f.path)).size;
      } catch {
        // Folder is not a git repo — skip it.
      }
    }
    this.badgeView.badge =
      count > 0
        ? {
            value: count,
            tooltip: t("{0} pending changes", count),
          }
        : undefined;
  }

  private scheduleBadgeRefresh(): void {
    if (this.badgeTimer !== null) {
      clearTimeout(this.badgeTimer);
    }
    this.badgeTimer = setTimeout(() => {
      this.badgeTimer = null;
      void this.refreshBadge();
    }, BADGE_REFRESH_DEBOUNCE);
  }

  resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken,
  ): void {
    const webview = webviewView.webview;

    webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, "dist")],
    };

    webview.html = getWebviewHtml(webview, this.extensionUri, "commit");

    const routerDisposable = this.messageRouter.registerWebview(webview);
    webviewView.onDidDispose(() => {
      if (this.badgeTimer !== null) {
        clearTimeout(this.badgeTimer);
        this.badgeTimer = null;
      }
      routerDisposable.dispose();
    });

    this.scheduleBadgeRefresh();

    // Refresh on first open. The Commit panel and the Git Control panel are
    // independent: opening this one never reveals or focuses that one, because
    // a panel the user closed must stay closed.
    setTimeout(() => {
      if (webviewView.visible) {
        for (const cache of this.caches) {
          cache.invalidate();
        }
        this.messageRouter.broadcastEvent("commitStateChanged", {});
        this.messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      }
    }, 200);

    // Refresh whenever the panel comes back, and do nothing else: collapsing
    // this view must not close the Git Control panel, which is a separate
    // piece of UI with its own dialogs in it.
    webviewView.onDidChangeVisibility(() => {
      if (!webviewView.visible) return;
      // Small delay to ensure the webview is ready to receive events.
      setTimeout(() => {
        for (const cache of this.caches) {
          cache.invalidate();
        }
        this.messageRouter.broadcastEvent("commitStateChanged", {});
        this.messageRouter.broadcastEvent("gitStateChanged", { scope: "all" });
      }, 100);
    });
  }

  dispose(): void {
    if (this.badgeTimer !== null) {
      clearTimeout(this.badgeTimer);
      this.badgeTimer = null;
    }
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
    this.disposables.length = 0;
  }
}
