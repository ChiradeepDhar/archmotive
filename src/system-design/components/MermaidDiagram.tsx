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
  // A lesson can hold twenty figures: each is drawn when it comes near the screen, not all at once.
  const [near, setNear] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (near || !wrapper.current) return;
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), { rootMargin: "800px 0px" });
    observer.observe(wrapper.current);
    return () => observer.disconnect();
  }, [near]);
  useEffect(() => {
    if (!near) return;
    let cancelled = false;
    setSvg("");
    setError("");
    renderQueue = renderQueue
      .catch(() => {})
      .then(async () => {
        if (cancelled) return;
        try {
          const { default: mermaid } = await import("mermaid");
          // The "base" theme is the one Mermaid lets us restyle fully; the colours follow the site's tokens.
          mermaid.initialize({
            startOnLoad: false,
            securityLevel: "strict",
            htmlLabels: false,
            theme: "base",
            fontFamily: "Inter Variable, sans-serif",
            suppressErrorRendering: true,
            flowchart: { htmlLabels: false, curve: "basis", padding: 14, nodeSpacing: 46, rankSpacing: 54 },
            sequence: { actorMargin: 60, messageMargin: 34, mirrorActors: false, showSequenceNumbers: false },
            themeVariables: dark
              ? {
                  darkMode: true,
                  background: "#1e192e",
                  fontSize: "14px",
                  primaryColor: "#2c2244",
                  primaryBorderColor: "#c0a5ff",
                  primaryTextColor: "#f2eafa",
                  secondaryColor: "#3b2c2a",
                  secondaryBorderColor: "#f1ad92",
                  tertiaryColor: "#1d3140",
                  tertiaryBorderColor: "#91cfed",
                  lineColor: "#b7a8c9",
                  textColor: "#f2eafa",
                  clusterBkg: "#231c35",
                  clusterBorder: "#4a3d62",
                  edgeLabelBackground: "#1e192e",
                  actorBkg: "#2c2244",
                  actorBorder: "#c0a5ff",
                  actorTextColor: "#f2eafa",
                  signalColor: "#d9cdeb",
                  signalTextColor: "#f2eafa",
                  noteBkgColor: "#423221",
                  noteBorderColor: "#eebe86",
                  noteTextColor: "#f2eafa",
                  labelBoxBkgColor: "#2c2244",
                  labelTextColor: "#f2eafa",
                  loopTextColor: "#f2eafa",
                }
              : {
                  background: "#fffdfd",
                  fontSize: "14px",
                  primaryColor: "#f1eafe",
                  primaryBorderColor: "#6950bd",
                  primaryTextColor: "#29213d",
                  secondaryColor: "#fdeee4",
                  secondaryBorderColor: "#c9825a",
                  tertiaryColor: "#e6f3fa",
                  tertiaryBorderColor: "#4f97b8",
                  lineColor: "#716580",
                  textColor: "#29213d",
                  clusterBkg: "#faf6fc",
                  clusterBorder: "#ded5e8",
                  edgeLabelBackground: "#fffdfd",
                  actorBkg: "#f1eafe",
                  actorBorder: "#6950bd",
                  actorTextColor: "#29213d",
                  signalColor: "#4a3f5c",
                  signalTextColor: "#29213d",
                  noteBkgColor: "#fff0d9",
                  noteBorderColor: "#9d621f",
                  noteTextColor: "#29213d",
                  labelBoxBkgColor: "#f1eafe",
                  labelTextColor: "#29213d",
                  loopTextColor: "#29213d",
                },
          });
          const result = await mermaid.render(id, diagram.source ?? "");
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
  }, [id, dark, diagram.source, near]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(diagram.source ?? "");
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
