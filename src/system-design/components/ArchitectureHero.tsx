import { useEffect, useState, type CSSProperties } from "react";
function Block({
  x,
  y,
  z = 0,
  w = 66,
  d = w,
  h = 50,
  tone = "violet",
  className = "",
  delay = 0,
}: {
  x: number;
  y: number;
  z?: number;
  w?: number;
  d?: number;
  h?: number;
  tone?: string;
  className?: string;
  delay?: number;
}) {
  return (
    <div
      className={`sd-block sd-block-${tone} ${className}`}
      style={
        {
          "--x": `${x}px`,
          "--y": `${y}px`,
          "--z": `${z}px`,
          "--w": `${w}px`,
          "--d": `${d}px`,
          "--h": `${h}px`,
          "--delay": `${delay}s`,
        } as CSSProperties
      }
    >
      <div className="sd-block-faces">
        <i className="sd-face-top" />
        <i className="sd-face-front" />
        <i className="sd-face-back" />
        <i className="sd-face-left" />
        <i className="sd-face-right" />
      </div>
    </div>
  );
}
const scenes = [
  {
    title: "Follow the request.",
    detail: "Route → validate → commit",
    label: "01 / THE REQUEST PATH",
  },
  {
    title: "Keep the hot path short.",
    detail: "A cache hit skips repeated work",
    label: "02 / THE READ PATH",
  },
  {
    title: "Give slow work its own pace.",
    detail: "Commit → queue → process",
    label: "03 / THE ASYNC PATH",
  },
];
export default function ArchitectureHero() {
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (motion?.matches) return;
    const interval = window.setInterval(
      () => setPhase((p) => (p + 1) % scenes.length),
      6000,
    );
    return () => clearInterval(interval);
  }, []);
  return (
    <figure
      className="sd-architecture-hero"
      data-phase={phase}
      aria-label="An animated conceptual architecture, showing request routing, caching, and queued work."
    >
      <div className="sd-scene-heading">
        <span>
          <i className="sd-live-dot" /> ARCHITECTURE IN MOTION
        </span>
        <span>CONTINUOUS PLAY</span>
      </div>
      <div className="sd-scene-stage" aria-hidden="true">
        <div className="sd-scene-glow" />
        <div className="sd-scene-camera">
          <div className="sd-scene-floor" />
          <div className="sd-scene-orbit" />
          <div className="sd-scene-route sd-route-a" />
          <div className="sd-scene-route sd-route-b" />
          <div className="sd-scene-route sd-route-c" />
          <Block
            x={-10}
            y={0}
            z={54}
            w={98}
            d={88}
            h={91}
            className="sd-service-block"
          />
          <Block
            x={-10}
            y={0}
            z={106}
            w={108}
            d={98}
            h={12}
            tone="pearl"
            className="sd-service-cap"
          />
          <Block
            x={-10}
            y={0}
            z={132}
            w={36}
            d={36}
            h={24}
            tone="ice"
            className="sd-floating-core"
          />
          {[0, 1, 2].map((i) => (
            <Block
              key={i}
              x={154}
              y={-30}
              z={8 + i * 24}
              w={64}
              d={64}
              h={18}
              tone={i === 2 ? "ice" : "pearl"}
              className="sd-storage-block"
              delay={-i * 0.35}
            />
          ))}
          <Block
            x={-144}
            y={-18}
            z={8}
            w={54}
            d={62}
            h={34}
            tone="apricot"
            className="sd-edge-block"
          />
          {[0, 1, 2, 3].map((i) => (
            <Block
              key={i}
              x={-43 + i * 42}
              y={117}
              z={8}
              w={26}
              d={28}
              h={25}
              tone={i % 2 ? "ice" : "violet"}
              className="sd-queue-block"
              delay={-i * 0.55}
            />
          ))}
          {[0, 1, 2].map((i) => (
            <Block
              key={i}
              x={-207}
              y={-18}
              z={35}
              w={9}
              d={9}
              h={9}
              tone="apricot"
              className="sd-request-packet"
              delay={-i * 1.25}
            />
          ))}
          {[0, 1].map((i) => (
            <Block
              key={i}
              x={28}
              y={-8}
              z={56}
              w={8}
              d={8}
              h={8}
              tone="ice"
              className="sd-cache-packet"
              delay={-i * 1.7}
            />
          ))}
          <Block
            x={20}
            y={20}
            z={35}
            w={9}
            d={9}
            h={9}
            tone="apricot"
            className="sd-worker-packet"
          />
          <div className="sd-satellite">
            <Block x={220} y={0} z={70} w={7} d={7} h={7} tone="ice" />
            <Block x={-220} y={0} z={80} w={8} d={8} h={8} tone="apricot" />
          </div>
        </div>
        <span className="sd-scene-label sd-label-client">request</span>
        <span className="sd-scene-label sd-label-service">service.core</span>
        <span className="sd-scene-label sd-label-store">durable state</span>
        <span className="sd-scene-label sd-label-queue">async workers</span>
      </div>
      <figcaption>
        <span className="sd-section-label">{scenes[phase].label}</span>
        <strong key={phase}>{scenes[phase].title}</strong>
        <p>{scenes[phase].detail}</p>
        <div className="sd-scene-chapters" aria-hidden="true">
          {scenes.map((_, i) => (
            <i key={i} className={i === phase ? "is-active" : ""} />
          ))}
        </div>
        <small>Conceptual illustration</small>
      </figcaption>
    </figure>
  );
}
