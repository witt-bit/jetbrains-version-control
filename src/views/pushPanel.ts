import * as vscode from "vscode";
import { t } from "../i18n.ts";
import type { MessageRouter } from "../messages/messageRouter.ts";
import { getWebviewHtml } from "./html.ts";

/**
 * Opens a "Push Commits" webview panel in an editor tab,
 * similar to IntelliJ IDEA's push dialog.
 */
export class PushPanel {
  private panel: vscode.WebviewPanel | undefined;

  private readonly extensionUri: vscode.Uri;
  private readonly messageRouter: MessageRouter;

  constructor(extensionUri: vscode.Uri, messageRouter: MessageRouter) {
    this.extensionUri = extensionUri;
    this.messageRouter = messageRouter;
  }

  open(branchName: string, remoteName = "origin"): void {
    if (this.panel) {
      this.panel.reveal();
      // Re-send init data
      this.panel.webview.postMessage({
        type: "event",
        event: "pushPanelInit",
        data: { branchName, remoteName },
      });
      return;
    }

    this.panel = vscode.window.createWebviewPanel(
      "git-brains.pushPanel",
      t("Push Commits to {0}", branchName),
      vscode.ViewColumn.One,
      {
        enableScripts: true,
        localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, "dist")],
        retainContextWhenHidden: false,
      },
    );

    this.panel.webview.html = getWebviewHtml(
      this.panel.webview,
      this.extensionUri,
      "push",
      { branch: branchName, remote: remoteName },
    );

    const routerDisposable = this.messageRouter.registerWebview(
      this.panel.webview,
    );

    this.panel.onDidDispose(() => {
      routerDisposable.dispose();
      this.panel = undefined;
    });
  }

  close(): void {
    this.panel?.dispose();
  }
}
