import { transform } from "sucrase";
import type { CompileDiagnostic, ProjectFiles } from "./types";

export interface CompiledModule {
  path: string;
  code: string;
}

export const isSourceFile = (path: string) => /\.(js|ts)$/.test(path);

/**
 * Converts project files (ES modules, optionally TypeScript) into CommonJS-style
 * module definitions for the guest module system. Line numbers are preserved:
 * the wrapper starts on the same line as the user's first line.
 */
export function compileProject(files: ProjectFiles): { modules: CompiledModule[]; diagnostics: CompileDiagnostic[] } {
  const modules: CompiledModule[] = [];
  const diagnostics: CompileDiagnostic[] = [];
  for (const path of Object.keys(files).sort()) {
    if (!isSourceFile(path)) continue;
    const source = files[path];
    if (source.length > 200_000) {
      diagnostics.push({ file: path, message: "File is larger than 200 KB; the simulator does not load it." });
      continue;
    }
    try {
      const out = transform(source, {
        transforms: path.endsWith(".ts") ? ["typescript", "imports"] : ["imports"],
        filePath: path,
        production: true,
        disableESTransforms: true,
      });
      modules.push({
        path,
        code: `__define(${JSON.stringify(path)}, function (exports, require, module) {${out.code}\n});`,
      });
    } catch (e) {
      diagnostics.push(toDiagnostic(path, e));
    }
  }
  return { modules, diagnostics };
}

function toDiagnostic(file: string, e: unknown): CompileDiagnostic {
  const err = e as { message?: string; loc?: { line: number; column: number } };
  const message = String(err.message ?? e).replace(/^Error transforming [^:]+:\s*/, "");
  const m = /\s*\((\d+):(\d+)\)\s*$/.exec(message);
  const clean = m ? message.slice(0, m.index) : message;
  if (err.loc) return { file, message: clean, line: err.loc.line, column: err.loc.column + 1 };
  return m ? { file, message: clean, line: Number(m[1]), column: Number(m[2]) + 1 } : { file, message: clean };
}
