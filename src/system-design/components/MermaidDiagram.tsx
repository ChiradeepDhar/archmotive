import { useEffect, useId, useRef, useState } from "react";
import DOMPurify from "dompurify";
import { useDarkTheme } from "@/ui/useDarkTheme";
import type { Diagram } from "../types";

let renderQueue = Promise.resolve();
export function sanitizeDiagram(svg: string): string {
  const safe = DOMPurify.sanitize(svg, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ["foreignObject", "script", "iframe", "a"],
    FORBID_ATTR: ["href", "xlink:href", "onload", "onclick"],
  });
  return safe;
}
export default function MermaidDiagram({ diagram }: { diagram: Diagram }) {
  const id = `sd-mermaid-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const dark = useDarkTheme();
  const [svg, setSvg] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [zoom, setZoom] = useState(1);
  const wrapper = useRef<HTMLElement>(null);
  useEffect(() => {
    let cancelled = false;
    setSvg("");
    setError("");
    renderQueue = renderQueue
      .catch(() => {})
      .then(async () => {
        if (cancelled) return;
        try {
          const { default: mermaid } = await import("mermaid");
          mermaid.initialize({
            startOnLoad: false,
            securityLevel: "strict",
            htmlLabels: false,
            theme: dark ? "dark" : "base",
            fontFamily: "Inter Variable, sans-serif",
            suppressErrorRendering: true,
            flowchart: { htmlLabels: false },
            themeVariables: dark
              ? {
                  primaryColor: "#34244d",
                  primaryTextColor: "#f2eafa",
                  lineColor: "#c0a5ff",
                }
              : {
                  primaryColor: "#ebe0ff",
                  primaryTextColor: "#29213d",
                  lineColor: "#6950bd",
                },
          });
          const result = await mermaid.render(id, diagram.source);
          if (!cancelled) setSvg(sanitizeDiagram(result.svg));
        } catch {
          if (!cancelled)
            setError(
              "This diagram could not be rendered. Its source is available below; the lesson remains readable.",
            );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [id, dark, diagram.source]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(diagram.source);
      setMessage("Diagram source copied.");
    } catch {
      setMessage(
        "Copy is unavailable. Select the source below to copy it manually.",
      );
    }
  };
  const download = () => {
    if (!svg) return;
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${diagram.id}.svg`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const fullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await wrapper.current?.requestFullscreen();
    } catch {
      setMessage("Fullscreen is unavailable in this browser.");
    }
  };
  return (
    <figure ref={wrapper} className="sd-mermaid">
      <div className="sd-diagram-toolbar">
        <strong>{diagram.title}</strong>
        <div>
          <button
            aria-label="Zoom diagram out"
            onClick={() => setZoom((z) => Math.max(0.5, z - 0.2))}
          >
            −
          </button>
          <button aria-label="Reset diagram zoom" onClick={() => setZoom(1)}>
            {Math.round(zoom * 100)}%
          </button>
          <button
            aria-label="Zoom diagram in"
            onClick={() => setZoom((z) => Math.min(3, z + 0.2))}
          >
            +
          </button>
          <button onClick={fullscreen} aria-label="Open diagram fullscreen">
            ⛶
          </button>
        </div>
      </div>
      <div className="sd-mermaid-scroll">
        {error ? (
          <p role="alert">{error}</p>
        ) : svg ? (
          <div
            role="img"
            aria-label={`${diagram.title}. ${diagram.caption}`}
            className="sd-mermaid-svg"
            style={{ width: `${zoom * 100}%`, minWidth: `${zoom * 280}px` }}
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        ) : (
          <p role="status">Rendering diagram…</p>
        )}
      </div>
      <figcaption>{diagram.caption}</figcaption>
      <div className="sd-diagram-actions">
        <button onClick={copy}>Copy Mermaid</button>
        <button disabled={!svg} onClick={download}>
          Export SVG ↓
        </button>
      </div>
      <details>
        <summary>View diagram source / text alternative</summary>
        <pre>{diagram.source}</pre>
      </details>
      {message && <p role="status">{message}</p>}
    </figure>
  );
}
