// What a learner can do to a lab repository's files: create them (and which names are refused or
// skipped by npm test), delete and move them, the terminal commands around them and around things
// the terminal can't do, and how grading treats tests that lean on new files.
import { beforeAll, describe, expect, it } from "vitest";
import { newQuickJSWASMModule, type QuickJSWASMModule } from "quickjs-emscripten";
import { DELETED, checkNewPath, withOverlay } from "@/engine/lab/paths";
import { runCommand } from "@/engine/lab/shell";
import type { LabFiles } from "@/engine/lab/types";
import { verifyLab } from "@/engine/lab/verify";

let qjs: QuickJSWASMModule;
beforeAll(async () => {
  qjs = await newQuickJSWASMModule();
});

// A small repository with a bug: double() triples. Its one test passes anyway.
const START: LabFiles = {
  "package.json": JSON.stringify({ name: "mini", scripts: { test: "vitest run", demo: "node scripts/demo.ts" }, lab: { services: { api: "src/main.ts" } } }),
  "README.md": "# mini\n",
  "src/main.ts": "export async function start() {}\n",
  "src/math.ts": "export const double = (n: number) => n * 3;\n",
  "scripts/demo.ts": 'import { double } from "../src/math";\nconsole.log("double(2) =", double(2));\n',
  "tests/helpers.ts": "export const zero = 0;\n",
  "tests/math.test.ts": 'import { describe, expect, it } from "@lab/test";\nimport { double } from "../src/math";\nimport { zero } from "./helpers";\ndescribe("math", () => {\n  it("keeps zero", () => expect(double(0)).toBe(zero));\n});\n',
};
const FIX = "export const double = (n: number) => n * 2;\n";
const NO_CHECKS = "module.exports = { checks: [] };";

const sh = (line: string, files: LabFiles = START) => runCommand(qjs, line, { files, starting: START });
const proven = (files: LabFiles) => verifyLab(qjs, { starting: START, files, checksSource: NO_CHECKS }).criteria.find((c) => c.id === "proven")!;
const kept = (files: LabFiles) => verifyLab(qjs, { starting: START, files, checksSource: NO_CHECKS }).criteria.find((c) => c.id === "kept")!;
const test = (body: string, imports = "") => `import { describe, expect, it } from "@lab/test";\n${imports}\ndescribe("regression", () => {\n  it("holds", () => {\n    ${body}\n  });\n});\n`;

describe("new file paths", () => {
  it("refuses paths that leave the repository, hide, clash or can't be used", () => {
    const error = (p: string) => checkNewPath(p, START).error;
    expect(error("")).toMatch(/Give the file a path/);
    expect(error("tests/regressions/")).toMatch(/folder/);
    expect(error("tests/../../etc/x.ts")).toMatch(/no \. or \.\./);
    expect(error("tests//x.test.ts")).toMatch(/empty folder name/);
    expect(error("src/.env.ts")).toMatch(/Hidden/);
    expect(error("src/my file.ts")).toMatch(/letters, digits/);
    expect(error("node_modules/express/index.js")).toMatch(/Packages can't be added/);
    expect(error("src/run.sh")).toMatch(/\.ts, \.js, \.json, \.md and \.http/);
    expect(error("src/math.ts")).toMatch(/already exists/);
    expect(error("src/math.ts/inner.ts")).toMatch(/src\/math\.ts is a file/);
    expect(error("src.ts")).toBeUndefined();
    expect(error("SRC/Math.ts")).toMatch(/differ only in case/);
  });

  it("says what a new file will do, and spots a test npm test would skip", () => {
    expect(checkNewPath("./tests/regressions/fix.test.ts", START)).toEqual({ path: "tests/regressions/fix.test.ts", note: "npm test and Submit fix run this file." });
    expect(checkNewPath("tests/regressions/fix.ts", START)).toMatchObject({ suggest: "tests/regressions/fix.test.ts", note: expect.stringMatching(/only runs files ending in \.test\.ts/) });
    expect(checkNewPath("src/fix-test.ts", START).suggest).toBe("src/fix.test.ts");
    expect(checkNewPath("src/latest.ts", START)).toEqual({ path: "src/latest.ts", note: "This code runs when something imports it." });
    expect(checkNewPath("samples/more.http", START).note).toMatch(/Requests panel/);
  });

  it("stores a deleted starting file as a marker that hides it", () => {
    const files = withOverlay(START, { "src/math.ts": DELETED, "src/new.ts": "x", "README.md": "changed" });
    expect("src/math.ts" in files).toBe(false);
    expect(files["src/new.ts"]).toBe("x");
    expect(files["README.md"]).toBe("changed");
    expect(DELETED).not.toContain("\u0000");
  });
});

describe("terminal file commands", () => {
  it("rm removes files, needs -r for folders, and keeps package.json", () => {
    expect(sh("rm src/math.ts")).toMatchObject({ exitCode: 0, writes: { "src/math.ts": null }, output: expect.stringContaining("git checkout -- <path>") });
    expect(sh("rm tests")).toMatchObject({ exitCode: 1, output: "rm: tests: is a directory (use rm -r tests)" });
    expect(sh("rm -rf tests").writes).toEqual({ "tests/helpers.ts": null, "tests/math.test.ts": null });
    expect(sh("rm package.json")).toMatchObject({ exitCode: 1, writes: undefined });
    expect(sh("rm -rf .")).toMatchObject({ exitCode: 1, output: expect.stringMatching(/whole repository/) });
    expect(sh("rm nope.ts")).toMatchObject({ exitCode: 1, output: "rm: nope.ts: No such file or directory" });
  });

  it("touch creates checked files, mkdir explains folders, mv and cp move content", () => {
    expect(sh("touch tests/regressions/fix.ts")).toMatchObject({ writes: { "tests/regressions/fix.ts": "" }, output: expect.stringMatching(/\.test\.ts/) });
    expect(sh("touch ../escape.ts")).toMatchObject({ exitCode: 1, writes: undefined });
    expect(sh("touch src/math.ts")).toMatchObject({ exitCode: 0, writes: undefined });
    expect(sh("mkdir -p tests/regressions").output).toMatch(/Folders appear when a file is created in them/);
    expect(sh("mv src/math.ts src/lib/math.ts").writes).toEqual({ "src/lib/math.ts": START["src/math.ts"], "src/math.ts": null });
    expect(sh("mv src/math.ts scripts").writes).toEqual({ "scripts/math.ts": START["src/math.ts"], "src/math.ts": null });
    expect(sh("cp src/math.ts src/README.md").exitCode).toBe(0);
    expect(sh("mv src/main.ts src/math.ts")).toMatchObject({ exitCode: 1, output: expect.stringMatching(/already exists/) });
    expect(sh("mv package.json pkg.json").exitCode).toBe(1);
    expect(sh("mv tests checks").writes).toEqual({ "checks/helpers.ts": START["tests/helpers.ts"], "checks/math.test.ts": START["tests/math.test.ts"], "tests/helpers.ts": null, "tests/math.test.ts": null });
  });

  it("git checkout restores a deleted file, a folder or everything", () => {
    const files = withOverlay(START, { "src/math.ts": DELETED, "tests/regressions/a.test.ts": "x", "README.md": "changed" });
    expect(sh("git checkout -- src/math.ts", files).writes).toEqual({ "src/math.ts": START["src/math.ts"] });
    expect(sh("git restore tests", files).writes).toEqual({ "tests/regressions/a.test.ts": null });
    expect(Object.keys(sh("git checkout -- .", files).writes ?? {}).sort()).toEqual(["README.md", "src/math.ts", "tests/regressions/a.test.ts"]);
    expect(sh("git status", files).output).toContain("deleted   src/math.ts");
  });

  it("reads files the usual ways", () => {
    expect(sh("head -n 1 tests/math.test.ts").output).toBe('import { describe, expect, it } from "@lab/test";');
    expect(sh("tail -2 src/math.ts").output).toBe("export const double = (n: number) => n * 3;\n");
    expect(sh("cat -n src/math.ts").output).toBe(START["src/math.ts"]);
    expect(sh("wc -l src/math.ts").output.trim()).toBe("1 src/math.ts");
    expect(sh('find . -name "*.test.ts"').output).toBe("./tests/math.test.ts");
    expect(sh("tree tests").output).toBe(["tests", "├── helpers.ts", "└── math.test.ts", "", "0 directories, 2 files"].join("\n"));
    expect(sh("cat src").output).toBe("cat: src: Is a directory");
    expect(sh("cd src").output).toMatch(/stays at the repository root/);
  });
});

describe("terminal commands that can't run here", () => {
  it("point to what to use instead", () => {
    expect(sh("npm start")).toMatchObject({ exitCode: 0, panel: "requests", output: expect.stringMatching(/already running/) });
    expect(sh("npm run dev")).toMatchObject({ exitCode: 1, panel: "requests", output: expect.stringMatching(/Missing script: "dev"[\s\S]*Scripts in package.json: test, demo[\s\S]*already running/) });
    expect(sh("node src/main.ts")).toMatchObject({ panel: "requests", output: expect.stringMatching(/service entry point/) });
    expect(sh("npm run build").output).toMatch(/no build step/);
    expect(sh("npm install lodash")).toMatchObject({ exitCode: 1, output: expect.stringMatching(/Packages can't be installed/) });
    expect(sh("npm install").exitCode).toBe(0);
    expect(sh("npx tsc --noEmit").output).toMatch(/Type checking runs in the editor/);
    expect(sh('git commit -m "fix"')).toMatchObject({ exitCode: 1, output: expect.stringMatching(/Submit fix freezes/) });
    expect(sh("git push").output).toMatch(/no remote/);
    expect(sh("curl localhost:3000/health")).toMatchObject({ panel: "requests" });
    expect(sh("docker compose up").panel).toBe("requests");
    expect(sh("python app.py").exitCode).toBe(127);
    expect(sh("npm test && echo ok").output).toMatch(/one command at a time/);
    expect(sh("cat src/math.ts | grep double").output).toMatch(/Pipes and redirects/);
    expect(sh('grep -n "double|triple" src')).toMatchObject({ exitCode: 0, output: "src/math.ts:1:export const double = (n: number) => n * 3;" });
    expect(sh("node -v").output).toMatch(/simulated/);
    expect(sh("frobnicate").exitCode).toBe(127);
  });

  it("npm run of a node script still works", () => {
    expect(sh("npm run demo")).toMatchObject({ exitCode: 0, output: "double(2) = 6" });
  });
});

describe("npm test notes", () => {
  it("explains why the existing suite passes, and names new files it skipped", () => {
    const r = sh("npm test");
    expect(r.exitCode).toBe(0);
    expect(r.notes).toEqual([expect.stringMatching(/none of them covers the incident/)]);
    const skipped = sh("npm test", { ...START, "tests/regressions/fix.ts": test("expect(1).toBe(1);") });
    expect(skipped.notes?.[0]).toMatch(/^Not run: tests\/regressions\/fix\.ts/);
    const own = sh("npm test", { ...START, "tests/regressions/fix.test.ts": test("expect(1).toBe(1);") });
    expect(own.notes).toEqual([]);
  });
});

describe("grading tests that lean on new files", () => {
  const imp = 'import { double } from "../../src/math";';

  it("a real regression test proves the fix", () => {
    expect(proven({ ...START, "src/math.ts": FIX, "tests/regressions/double.test.ts": test("expect(double(2)).toBe(4);", imp) }).status).toBe("passed");
  });

  it("a new helper the test imports is part of the test on the starting code too", () => {
    const helper = { "tests/regressions/expected.ts": "export const four = 4;\nexport const one = 1;\n" };
    const real = test("expect(double(2)).toBe(four);", `${imp}\nimport { four } from "./expected";`);
    expect(proven({ ...START, ...helper, "src/math.ts": FIX, "tests/regressions/double.test.ts": real }).status).toBe("passed");
    // Fails on the starting code only if the helper were missing: it doesn't test the bug.
    const hollow = test("expect(1).toBe(one);", 'import { one } from "./expected";');
    expect(proven({ ...START, ...helper, "src/math.ts": FIX, "tests/regressions/double.test.ts": hollow })).toMatchObject({ status: "failed", summary: expect.stringMatching(/also passes on the starting code/) });
  });

  it("a test that can't load on the starting code proves nothing", () => {
    const files = { ...START, "src/math.ts": FIX, "src/double2.ts": "export const ok = true;\n", "tests/regressions/double.test.ts": test("expect(ok).toBe(true);", 'import { ok } from "../../src/double2";') };
    expect(proven(files)).toMatchObject({ status: "failed", summary: expect.stringMatching(/can't load on the starting code \(Cannot find module/) });
  });

  it("the original tests run with their starting helpers", () => {
    const broken = { ...START, "src/math.ts": "export const double = (n: number) => n * 2 + 1;\n" };
    expect(kept(broken).status).toBe("failed");
    expect(kept({ ...broken, "tests/helpers.ts": "export const zero = 1;\n" }).status).toBe("failed");
    expect(kept({ ...START, "src/math.ts": FIX }).status).toBe("passed");
  });
});
