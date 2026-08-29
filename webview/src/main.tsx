import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ChangesApp } from "./changes/App";
import { CommitApp } from "./commit/App";
import { ConflictsApp } from "./conflicts/App";
import { MergeStandaloneApp } from "./conflicts/MergeStandaloneApp";
import { PanelApp } from "./panel/App";
import { PushApp } from "./push/App";
import { RollbackApp } from "./rollback/App";
import "./shared/theme/variables.css";
import { WorktreeApp } from "./worktree/WorktreeApp";
import { setLocale } from "./shared/i18n";

// Fix Cmd+A/Ctrl+A not working in webview inputs (VS Code intercepts it)
document.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === "a") {
    const target = e.target as HTMLElement;
    if (target.tagName === "INPUT" || target.tagName === "TEXTAREA") {
      e.stopPropagation();
      (target as HTMLInputElement).select();
    }
  }
});

const root = document.getElementById("root");
if (!root) throw new Error("Root element not found");

// i18n:把扩展注入的 data-locale 设为当前语言(未知语言回落 en)
setLocale(root.dataset.locale ?? "en");

const mode = root.dataset.mode as
  | "panel"
  | "merge"
  | "conflicts"
  | "commit"
  | "push"
  | "rollback"
  | "worktree"
  | "changes"
  | undefined;

createRoot(root).render(
  <StrictMode>
    {mode === "merge" ? (
      <MergeStandaloneApp />
    ) : mode === "conflicts" ? (
      <ConflictsApp />
    ) : mode === "commit" ? (
      <CommitApp />
    ) : mode === "push" ? (
      <PushApp />
    ) : mode === "rollback" ? (
      <RollbackApp />
    ) : mode === "worktree" ? (
      <WorktreeApp />
    ) : mode === "changes" ? (
      <ChangesApp />
    ) : (
      <PanelApp />
    )}
  </StrictMode>,
);
