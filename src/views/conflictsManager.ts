import * as vscode from "vscode";
import { t } from "../i18n.ts";
import type { MessageRouter } from "../messages/messageRouter.ts";
import { getWebviewHtml } from "./html.ts";

export class ConflictsManager {
  private panel: vscode.WebviewPanel | null = null;

  private readonly extensionUri: vscode.Uri;
  private readonly messageRouter: MessageRouter;

  constructor(extensionUri: vscode.Uri, messageRouter: MessageRouter) {
    this.extensionUri = extensionUri;
    this.messageRouter = messageRouter;
  }

  openConflictsPanel(): void {
    if (this.panel) {
      this.panel.reveal();
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      "git-brains.conflicts",
      t("Conflicts"),
      vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, "dist")],
      },
    );

    panel.webview.html = getWebviewHtml(
      panel.webview,
      this.extensionUri,
      "conflicts",
    );

    const routerDisposable = this.messageRouter.registerWebview(panel.webview);

    this.panel = panel;
    panel.onDidDispose(() => {
      this.panel = null;
      routerDisposable.dispose();
    });
  }
}
