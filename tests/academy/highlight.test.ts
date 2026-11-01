import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CodeBlock } from "@/system-design/components/CodeViewer";

const spans = (language: string, text: string, kind: string) =>
  [...renderToStaticMarkup(h(CodeBlock, { language, text })).matchAll(new RegExp(`class="sd-code-${kind}">([^<]*)<`, "g"))].map((m) => m[1]);

describe("lesson code highlighting", () => {
  it("highlights SQL keywords in any case, and keeps quoted text and comments whole", () => {
    const sql = "-- one row per code\nCREATE TABLE links (code text NOT NULL check (code ~ 'a''b'));";
    expect(spans("sql", sql, "keyword")).toEqual(["CREATE", "TABLE", "NOT", "NULL", "check"]);
    expect(spans("sql", sql, "string")).toEqual(["&#x27;a&#x27;&#x27;b&#x27;"]);
    expect(spans("sql", sql, "comment")).toEqual(["-- one row per code"]);
  });

  it("highlights TypeScript strings, template literals and comments, and leaves names alone", () => {
    const ts = 'const url = `https://${host}`; // "not a string"\nawait quotas.take("owner", 5);';
    expect(spans("ts", ts, "keyword")).toEqual(["const", "await"]);
    expect(spans("ts", ts, "string")).toEqual(["`https://${host}`", "&quot;owner&quot;"]);
    expect(spans("ts", ts, "comment")).toEqual(["// &quot;not a string&quot;"]);
    expect(spans("ts", ts, "number")).toEqual(["5"]);
    expect(spans("ts", "const N = 62n ** 7n; let x7 = 1;", "number")).toEqual(["62n", "7n", "1"]);
  });

  it("keeps Java highlighting and leaves unknown languages as plain text", () => {
    expect(spans("java", "public final class Lot {}", "keyword")).toEqual(["public", "final", "class"]);
    expect(renderToStaticMarkup(h(CodeBlock, { language: "shell", text: "javac -d out *.java" }))).not.toContain("sd-code-");
  });
});
