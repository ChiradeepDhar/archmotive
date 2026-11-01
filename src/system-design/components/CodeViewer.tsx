import { useEffect, useState } from "react";
import { SignInRequiredError } from "../catalog";
import { useAcademyContent } from "../ContentProvider";
import type { CodeAsset } from "../types";
// A small highlighter for the languages lessons use: comments, strings, numbers and keywords.
const SYNTAX: Record<string, { comment: string; string: string; keywords: string[]; caseless?: boolean }> = {
  java: {
    comment: String.raw`\/\*[\s\S]*?\*\/|\/\/[^\n]*`,
    string: String.raw`"(?:[^"\\]|\\.)*"`,
    keywords: "package import public private final static class record interface sealed permits implements new return if else for try catch finally throw throws synchronized void long int boolean null true false".split(" "),
  },
  typescript: {
    comment: String.raw`\/\*[\s\S]*?\*\/|\/\/[^\n]*`,
    string: String.raw`"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|` + "`(?:[^`\\\\]|\\\\.)*`",
    keywords: "const let var function return if else for while of in async await try catch finally throw new class export import from type interface extends implements private readonly public static void null undefined true false this continue break".split(" "),
  },
  sql: {
    comment: String.raw`--[^\n]*`,
    string: String.raw`'(?:[^']|'')*'`,
    keywords: "create table index primary key references not null default check constraint insert into values on conflict do nothing returning select from where order by limit for update skip locked and or is set desc true false".split(" "),
    caseless: true,
  },
  http: {
    comment: String.raw`(?!)`,
    string: String.raw`"(?:[^"\\]|\\.)*"`,
    keywords: "GET POST PUT PATCH DELETE HTTP".split(" "),
  },
};
const ALIASES: Record<string, string> = { ts: "typescript", js: "typescript", javascript: "typescript" };

function Highlight({ text, language }: { text: string; language: string }) {
  const syntax = SYNTAX[ALIASES[language] ?? language];
  if (!syntax) return <>{text}</>;
  const keywords = new Set(syntax.keywords.map((k) => (syntax.caseless ? k.toLowerCase() : k)));
  const pattern = new RegExp(`(${syntax.comment}|${syntax.string}|\\b(?:${syntax.keywords.join("|")})\\b|\\b\\d+n?\\b)`, syntax.caseless ? "gi" : "g");
  return (
    <>
      {text.split(pattern).map((token, i) => {
        const word = syntax.caseless ? token.toLowerCase() : token;
        const className =
          token && new RegExp(`^(?:${syntax.comment})$`).test(token)
            ? "sd-code-comment"
            : /^["'`]/.test(token)
              ? "sd-code-string"
              : /^\d+n?$/.test(token)
                ? "sd-code-number"
                : keywords.has(word)
                  ? "sd-code-keyword"
                  : undefined;
        return (
          <span key={i} className={className}>
            {token}
          </span>
        );
      })}
    </>
  );
}
export function CodeBlock({
  text,
  language,
}: {
  text: string;
  language: string;
}) {
  const [message, setMessage] = useState("");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setMessage("Copied");
    } catch {
      setMessage("Select the code to copy manually");
    }
  };
  return (
    <div className="sd-code">
      <div>
        <span>{language}</span>
        <button onClick={copy}>{message || "Copy code"}</button>
      </div>
      <pre tabIndex={0}>
        <code>
          <Highlight text={text} language={language} />
        </code>
      </pre>
    </div>
  );
}
export default function JavaReference({ files }: { files: CodeAsset[] }) {
  const { loadCode } = useAcademyContent();
  const [file, setFile] = useState(
    files.find((f) => f.name === "ParkingLot.java")?.name ??
      files[0]?.name ??
      "",
  );
  const [source, setSource] = useState<string | null>(null),
    [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const asset = files.find((f) => f.name === file);
  useEffect(() => {
    let live = true;
    setSource(null);
    setError("");
    if (asset)
      void loadCode(asset)
        .then((text) => {
          if (live) setSource(text);
        })
        .catch((e) => {
          if (live)
            setError(
              e instanceof SignInRequiredError
                ? "Sign in again to load the source files."
                : "This source file could not be loaded.",
            );
        });
    return () => {
      live = false;
    };
  }, [asset?.sha256, loadCode, attempt]);
  const download = () => {
    const url = URL.createObjectURL(
      new Blob([source ?? ""], { type: "text/plain" }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = file;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <section className="sd-java">
      <div className="sd-section-label">COMPLETE REFERENCE · JAVA 17</div>
      <h2>Read the implementation. Test the promises.</h2>
      <p>
        Four source files. No external libraries. Includes an executable test
        harness. Download each file from its tab. Java runs with your local JDK.
      </p>
      <div
        className="sd-file-tabs"
        role="group"
        aria-label="Java reference files"
      >
        {files.map(({ name }) => (
          <button
            key={name}
            aria-pressed={file === name}
            onClick={() => setFile(name)}
          >
            {name}
          </button>
        ))}
      </div>
      {error ? (
        <p role="alert">
          {error}{" "}
          <button onClick={() => setAttempt((a) => a + 1)}>Retry</button>
        </p>
      ) : source === null ? (
        <p role="status">Loading source…</p>
      ) : (
        <CodeBlock language="java" text={source} />
      )}
      <button
        className="sd-button secondary"
        disabled={source === null}
        onClick={download}
      >
        Download {file} ↓
      </button>
      <CodeBlock
        language="shell"
        text={
          "javac --release 17 -d out *.java\njava -cp out academy.parking.ParkingLotTest"
        }
      />
    </section>
  );
}
