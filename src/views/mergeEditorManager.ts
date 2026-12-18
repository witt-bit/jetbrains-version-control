import * as vscode from "vscode";
import { t } from "../i18n.ts";
import type { MessageRouter } from "../messages/messageRouter.ts";
import { getWebviewHtml } from "./html.ts";

export class MergeEditorManager {
  private panels = new Map<string, vscode.WebviewPanel>();

  private readonly extensionUri: vscode.Uri;
  private readonly messageRouter: MessageRouter;

  constructor(extensionUri: vscode.Uri, messageRouter: MessageRouter) {
    this.extensionUri = extensionUri;
    this.messageRouter = messageRouter;
  }

  openMergeEditor(filePath: string, mergeMsg?: string): void {
    const existing = this.panels.get(filePath);
    if (existing) {
      existing.reveal();
      return;
    }

    const fileName = filePath.split("/").pop() ?? filePath;
    const panel = vscode.window.createWebviewPanel(
      "git-brains.mergeEditor",
      t("Merge: {0}", fileName),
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
      "merge",
      {
        file: filePath,
        "merge-msg": mergeMsg ?? "",
      },
    );

    const routerDisposable = this.messageRouter.registerWebview(panel.webview);

    this.panels.set(filePath, panel);
    panel.onDidDispose(() => {
      this.panels.delete(filePath);
      routerDisposable.dispose();
    });

    // The merge editor opens as an ordinary editor tab. It used to call
    // workbench.action.maximizeEditorHideSidebar, which hides the sidebar and
    // has no inverse — closing the merge editor left the sidebar collapsed for
    // the rest of the session.
  }

  closeMergeEditor(filePath: string): void {
    const panel = this.panels.get(filePath);
    if (panel) {
      panel.dispose();
    }
  }
}
