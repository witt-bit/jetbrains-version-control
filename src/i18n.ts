import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";

/**
 * Host-side translation that honours the `jgc.locale` override.
 *
 * `vscode.l10n.t` only ever follows VS Code's display language: a user who
 * runs VS Code in English but sets `jgc.locale` to `zh-cn` got a Chinese
 * webview next to an English model picker and English notifications. `t()`
 * reads the same override the webview does, loads `l10n/bundle.l10n.<locale>.json`
 * itself, and falls back to `vscode.l10n.t` when no override is set or the
 * message has no translation.
 */

let extensionDir: string | null = null;
let override: string | null = null;
const bundles = new Map<string, Record<string, string>>();

function readOverride(): string {
  try {
    const value = vscode.workspace
      .getConfiguration("jgc")
      .get<string>("locale");
    return (value ?? "").trim().toLowerCase();
  } catch {
    return "";
  }
}

/** The locale the extension speaks: `jgc.locale` override > VS Code > en. */
export function hostLocale(): string {
  const chosen = override !== null ? override : readOverride();
  if (chosen) return chosen;
  return (vscode.env.language || "en").toLowerCase();
}

/** Resolve a locale to its bundle file, falling back to the same language. */
function findBundleFile(locale: string): string | null {
  if (!extensionDir) return null;
  const dir = path.join(extensionDir, "l10n");
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return null;
  }
  const locales = names
    .map((name) => /^bundle\.l10n\.(.+)\.json$/.exec(name)?.[1])
    .filter((value): value is string => Boolean(value));
  const exact = locales.find((value) => value.toLowerCase() === locale);
  if (exact) return path.join(dir, `bundle.l10n.${exact}.json`);
  const base = locale.split("-")[0];
  const sameBase = locales.find(
    (value) => value.toLowerCase().split("-")[0] === base,
  );
  return sameBase ? path.join(dir, `bundle.l10n.${sameBase}.json`) : null;
}

function getBundle(locale: string): Record<string, string> | null {
  const file = findBundleFile(locale);
  if (!file) return null;
  const cached = bundles.get(file);
  if (cached) return cached;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as Record<
      string,
      string
    >;
    bundles.set(file, parsed);
    return parsed;
  } catch {
    return null;
  }
}

function format(text: string, args: unknown[]): string {
  let out = text;
  if (
    args.length === 1 &&
    typeof args[0] === "object" &&
    args[0] !== null &&
    !Array.isArray(args[0])
  ) {
    for (const [name, value] of Object.entries(
      args[0] as Record<string, unknown>,
    )) {
      out = out.replaceAll(`{${name}}`, String(value));
    }
    return out;
  }
  args.forEach((value, index) => {
    out = out.replaceAll(`{${index}}`, String(value));
  });
  return out;
}

/** Translate a host-side message, honouring `jgc.locale`. */
export function t(message: string, ...args: unknown[]): string {
  const chosen = override !== null ? override : readOverride();
  const bundle = chosen ? getBundle(hostLocale()) : null;
  const translated = bundle?.[message];
  if (translated === undefined) {
    return vscode.l10n.t(
      message,
      ...(args as Array<string | number | boolean>),
    );
  }
  return format(translated, args);
}

/** Remember where the l10n bundles live and track `jgc.locale` changes. */
export function initI18n(extensionPath: string): vscode.Disposable {
  extensionDir = extensionPath;
  override = readOverride();
  const subscription = vscode.workspace.onDidChangeConfiguration((event) => {
    if (event.affectsConfiguration("jgc.locale")) {
      override = readOverride();
    }
  });
  return new vscode.Disposable(() => {
    subscription.dispose();
    extensionDir = null;
    override = null;
  });
}
