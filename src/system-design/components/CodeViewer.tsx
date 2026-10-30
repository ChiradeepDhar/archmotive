import { useEffect, useState } from "react";
import { SignInRequiredError } from "../catalog";
import { useAcademyContent } from "../ContentProvider";
import type { CodeAsset } from "../types";
function Highlight({ text }: { text: string }) {
  const tokens = text.split(
    /(\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:[^"\\]|\\.)*"|\b(?:package|import|public|private|final|static|class|record|interface|sealed|permits|implements|new|return|if|else|for|try|catch|finally|throw|throws|synchronized|void|long|int|boolean|null|true|false)\b|\b\d+\b)/g,
  );
  return (
    <>
      {tokens.map((token, i) => (
        <span
          key={i}
          className={
            token.startsWith("/")
              ? "sd-code-comment"
              : token.startsWith('"')
                ? "sd-code-string"
                : /^\d/.test(token)
                  ? "sd-code-number"
                  : /^(package|import|public|private|final|static|class|record|interface|sealed|permits|implements|new|return|if|else|for|try|catch|finally|throw|throws|synchronized|void|long|int|boolean|null|true|false)$/.test(
                        token,
                      )
                    ? "sd-code-keyword"
                    : undefined
          }
        >
          {token}
        </span>
      ))}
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
        <code>{language === "java" ? <Highlight text={text} /> : text}</code>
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
