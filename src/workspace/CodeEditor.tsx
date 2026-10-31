// Monaco is bundled locally (no CDN) and only loaded when a workspace opens.
import Editor, { DiffEditor, loader, type Monaco } from "@monaco-editor/react";
import * as monaco from "monaco-editor";
import editorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker";
import tsWorker from "monaco-editor/esm/vs/language/typescript/ts.worker?worker";
import { useEffect, useRef } from "react";
import type { CompileDiagnostic } from "@/engine/types";

self.MonacoEnvironment = {
  getWorker(_id: string, label: string) {
    return label === "typescript" || label === "javascript" ? new tsWorker() : new editorWorker();
  },
};
loader.config({ monaco });
monaco.editor.defineTheme("am-pearl", {
  base: "vs", inherit: true, rules: [],
  colors: { "editor.background": "#FFFCFF", "editor.foreground": "#29213D", "editorLineNumber.foreground": "#9C8AAE", "editorLineNumber.activeForeground": "#6950BD", "editor.lineHighlightBackground": "#F3EDF9", "editor.selectionBackground": "#DFD0FA", "editorCursor.foreground": "#6950BD", "editorIndentGuide.background1": "#E8DFF0" },
});
monaco.editor.defineTheme("am-ink", {
  base: "vs-dark", inherit: true, rules: [],
  colors: { "editor.background": "#171321", "editor.foreground": "#F2EAFA", "editorLineNumber.foreground": "#77678C", "editorLineNumber.activeForeground": "#C0A5FF", "editor.lineHighlightBackground": "#241D33", "editor.selectionBackground": "#4B386B", "editorCursor.foreground": "#C0A5FF", "editorIndentGuide.background1": "#352A45" },
});
monaco.languages.typescript.javascriptDefaults.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: false });

const OPTIONS = {
  fontFamily: "'JetBrains Mono Variable', ui-monospace, monospace",
  fontSize: 13,
  lineHeight: 20,
  minimap: { enabled: false },
  scrollBeyondLastLine: false,
  tabSize: 2,
  automaticLayout: true,
  fixedOverflowWidgets: true,
  renderLineHighlight: "line" as const,
  padding: { top: 10 },
  ariaLabel: "Code editor. Press Control+M to toggle whether Tab moves focus out of the editor.",
};

const uri = (path: string) => `file:///${path}`;
const lang = (path: string) =>
  path.endsWith(".ts") ? "typescript" : path.endsWith(".js") ? "javascript" : path.endsWith(".py") ? "python" : path.endsWith(".json") ? "json" : path.endsWith(".md") ? "markdown" : "plaintext";

let labLanguageReady = false;

/**
 * Prepares Monaco for a repository lab: every source file gets a model, so go-to-definition and
 * find-references work across the repository, and the platform's @lab/* and node:* imports are
 * typed loosely instead of reported as missing.
 */
export function syncLabModels(files: Record<string, string>) {
  if (!labLanguageReady) {
    labLanguageReady = true;
    const ts = monaco.languages.typescript;
    ts.typescriptDefaults.setCompilerOptions({
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.NodeJs,
      allowJs: true,
      allowNonTsExtensions: true,
      noEmit: true,
      strict: false,
    });
    ts.typescriptDefaults.addExtraLib(['declare module "@lab/*";', 'declare module "node:*";', ""].join("\n"), "file:///__lab_platform.d.ts");
    // By default the TypeScript worker only receives the file being edited, so every import of another
    // file looks missing ("Cannot find module"). Send it every model, so imports resolve across the repository.
    ts.typescriptDefaults.setEagerModelSync(true);
    ts.javascriptDefaults.setEagerModelSync(true);
  }
  for (const [path, text] of Object.entries(files)) {
    if (!/\.(ts|js)$/.test(path)) continue;
    const u = monaco.Uri.parse(uri(path));
    const model = monaco.editor.getModel(u);
    if (!model) monaco.editor.createModel(text, lang(path), u);
    else if (model.getValue() !== text) model.setValue(text);
  }
}

/** Lab models are dropped when the lab closes, so another lab never sees them. */
export function disposeLabModels(files: Record<string, string>) {
  for (const path of Object.keys(files)) monaco.editor.getModel(monaco.Uri.parse(uri(path)))?.dispose();
}

/** Go-to-definition into another file opens it in the workspace instead of nowhere. */
export function onOpenDefinition(open: (path: string, line?: number) => void): () => void {
  const d = monaco.editor.registerEditorOpener({
    openCodeEditor(_source, resource, selection) {
      if (resource.scheme !== "file") return false;
      const line = selection ? ("startLineNumber" in selection ? selection.startLineNumber : selection.lineNumber) : undefined;
      open(resource.path.replace(/^\//, ""), line);
      return true;
    },
  });
  return () => d.dispose();
}

export default function CodeEditor({
  path,
  value,
  onChange,
  dark,
  diagnostics,
  onRun,
  reveal,
}: {
  path: string;
  value: string;
  onChange: (value: string) => void;
  dark: boolean;
  diagnostics: CompileDiagnostic[];
  onRun: () => void;
  /** Moves the cursor to this line; change `at` to move again to the same line. */
  reveal?: { line: number; at: number };
}) {
  const monacoRef = useRef<Monaco | null>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);

  useEffect(() => {
    const e = editorRef.current;
    if (!e || !reveal) return;
    const t = window.setTimeout(() => {
      e.revealLineInCenter(reveal.line);
      e.setPosition({ lineNumber: reveal.line, column: 1 });
      e.focus();
    }, 30);
    return () => window.clearTimeout(t);
  }, [reveal, path]);
  const runRef = useRef(onRun);
  runRef.current = onRun;

  useEffect(() => {
    const m = monacoRef.current;
    if (!m) return;
    for (const model of m.editor.getModels()) {
      const file = model.uri.path.replace(/^\//, "");
      m.editor.setModelMarkers(
        model,
        "archmotive",
        diagnostics
          .filter((d) => d.file === file && d.line)
          .map((d) => ({
            severity: m.MarkerSeverity.Error,
            message: d.message,
            startLineNumber: d.line!,
            startColumn: d.column ?? 1,
            endLineNumber: d.line!,
            endColumn: (d.column ?? 1) + 1,
          })),
      );
    }
  }, [diagnostics, path]);

  return (
    <Editor
      path={uri(path)}
      language={lang(path)}
      value={value}
      theme={dark ? "am-ink" : "am-pearl"}
      onChange={(v) => onChange(v ?? "")}
      options={OPTIONS}
      loading={<div className="p-4 text-xs text-muted">Loading editor…</div>}
      onMount={(editor, m) => {
        monacoRef.current = m;
        editorRef.current = editor;
        editor.addCommand(m.KeyMod.CtrlCmd | m.KeyCode.Enter, () => runRef.current());
      }}
    />
  );
}

/** Pastes text into whichever editor has keyboard focus, as a normal paste (one undo step). False when none has focus. */
export function pasteIntoFocusedEditor(text: string): boolean {
  const active = document.activeElement;
  const editor = monaco.editor.getEditors().find((e) => e.hasTextFocus() || (!!active && e.getContainerDomNode().contains(active)));
  if (!editor || editor.getOption(monaco.editor.EditorOption.readOnly)) return false;
  editor.trigger("keyboard", "paste", { text, pasteOnNewLine: false, multicursorText: null, mode: null });
  return true;
}

/** `scope` keeps the models of different diffs of the same file apart. */
export function SourceDiff({ original, modified, path, dark, scope = "compare" }: { original: string; modified: string; path: string; dark: boolean; scope?: string }) {
  const diffRef = useRef<monaco.editor.IStandaloneDiffEditor | null>(null);
  // The wrapper disposes the models before detaching them, which Monaco reports as an error
  // ("TextModel got disposed before DiffEditorWidget model got reset"). Detach first, then dispose:
  // this cleanup runs before the wrapper's, which then finds no models left to dispose.
  useEffect(
    () => () => {
      const e = diffRef.current;
      const models = e?.getModel();
      e?.setModel(null);
      models?.original.dispose();
      models?.modified.dispose();
    },
    [],
  );
  return (
    <DiffEditor
      original={original}
      modified={modified}
      language={lang(path)}
      originalModelPath={`inmemory://${scope}-before/${path}`}
      modifiedModelPath={`inmemory://${scope}-after/${path}`}
      theme={dark ? "am-ink" : "am-pearl"}
      options={{ ...OPTIONS, readOnly: true, renderSideBySide: true, originalEditable: false }}
      onMount={(e) => (diffRef.current = e)}
    />
  );
}
