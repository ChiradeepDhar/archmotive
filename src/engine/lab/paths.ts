// Paths in a lab repository: which files a learner can create, which are test code, and how their
// changes are stored. A lab workspace keeps only what the learner changed, as an overlay on the
// starting repository; a starting file they delete is kept in the overlay as DELETED, a marker no
// editor produces (PostgreSQL's jsonb refuses U+0000, so it starts with U+0001).
import type { LabFiles } from "./types";

export const DELETED = "\u0001archmotive:deleted";

/** The repository as the learner has it: the starting files with their changes, without what they deleted. */
export function withOverlay(starting: LabFiles, overlay: Record<string, string>): LabFiles {
  const out: LabFiles = { ...starting };
  for (const [path, text] of Object.entries(overlay)) {
    if (text === DELETED) delete out[path];
    else out[path] = text;
  }
  return out;
}

/** Files the services need to start. Deleting one would stop every run, not test a fix. */
export const KEEP = new Set(["package.json"]);

export const isTestFile = (path: string) => /\.(test|spec)\.(ts|js)$/.test(path);

/** Tests and what they share (helpers and fixtures under tests/), as opposed to the application. */
export const isTestCode = (path: string) => isTestFile(path) || path.startsWith("tests/");

/** The files in a folder, at any depth. */
export const filesIn = (files: LabFiles, dir: string) => Object.keys(files).filter((p) => p.startsWith(`${dir}/`));

export interface PathCheck {
  path: string;
  /** Why the file can't be created. */
  error?: string;
  /** What happens with the file once it exists. */
  note?: string;
  /** A better path, when the name looks like a test that npm test would skip. */
  suggest?: string;
}

const NAME = /^[\w@.-]+$/;
const CREATABLE = /\.(ts|js|json|md|http)$/;

/** Checks a path for a new file against the repository, and says what the file will do. */
export function checkNewPath(input: string, files: LabFiles): PathCheck {
  const path = input.trim().replace(/\\/g, "/").replace(/^\.?\//, "");
  const no = (error: string): PathCheck => ({ path, error });
  if (!path) return no("Give the file a path, such as tests/regressions/my-fix.test.ts.");
  if (path.endsWith("/")) return no("That's a folder. Add a file name: a folder appears when a file is created in it.");
  const parts = path.split("/");
  if (parts.some((p) => !p)) return no("The path has an empty folder name (//).");
  if (parts.some((p) => p === "." || p === "..")) return no("Paths stay inside the repository: no . or .. folders.");
  if (parts.some((p) => p.startsWith("."))) return no("Hidden files and folders (names starting with a dot) aren't used in labs.");
  if (!parts.every((p) => NAME.test(p))) return no("Use letters, digits, -, _ and . in file and folder names.");
  if (path.length > 160 || parts.length > 8) return no("That path is too long.");
  if (parts[0] === "node_modules") return no("Packages can't be added: the lab runtime has Node's built-ins and the @lab/* platform only.");
  if (!CREATABLE.test(path)) return no("Labs can create .ts, .js, .json, .md and .http files.");
  if (path in files) return no("That file already exists.");
  for (let i = 1; i < parts.length; i++) {
    const dir = parts.slice(0, i).join("/");
    if (dir in files) return no(`${dir} is a file, so it can't also be a folder.`);
  }
  if (filesIn(files, path).length) return no(`${path} is already a folder.`);
  const clash = Object.keys(files).find((p) => p.toLowerCase() === path.toLowerCase());
  if (clash) return no(`${clash} already exists. Names that differ only in case clash on macOS and Windows.`);

  const name = parts[parts.length - 1];
  if (isTestFile(path)) return { path, note: "npm test and Submit fix run this file." };
  if (/\.(ts|js)$/.test(path) && (parts[0] === "tests" || /(^|[.-])(test|tests|spec)([.-]|$)/i.test(name))) {
    const suggest = path.replace(/([.-](spec|tests?))?\.(ts|js)$/i, ".test.$3");
    return { path, suggest, note: `npm test only runs files ending in .test.ts or .test.js, so this file runs only when a test imports it. For a test, name it ${suggest}.` };
  }
  if (/\.(ts|js)$/.test(path)) return { path, note: "This code runs when something imports it." };
  if (path.endsWith(".http")) return { path, note: "Its requests appear in the Requests panel." };
  if (path.endsWith(".json")) return { path, note: "Code can import it. Invalid JSON fails the import." };
  return { path };
}
