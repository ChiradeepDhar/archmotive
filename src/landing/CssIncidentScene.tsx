import type { CSSProperties } from "react";
import type { IncidentPhase } from "./scene-data";

type ModelStyle = CSSProperties & Record<`--${string}`, string | number>;

function Cube({ x, y, z = 0, width, depth = width, height, tone = "violet", className = "", delay = 0 }: {
  x: number; y: number; z?: number; width: number; depth?: number; height: number;
  tone?: "violet" | "pearl" | "ink" | "apricot" | "ice" | "coral"; className?: string; delay?: number;
}) {
  const style: ModelStyle = {
    "--model-x": `${x}px`, "--model-y": `${y}px`, "--model-z": `${z}px`,
    "--cube-w": `${width}px`, "--cube-d": `${depth}px`, "--cube-h": `${height}px`,
    animationDelay: `${delay}s`,
  };
  return <div className={`am-css-model am-css-${tone} ${className}`} style={style}>
    <div className="am-css-cube"><i className="am-css-top" /><i className="am-css-bottom" /><i className="am-css-front" /><i className="am-css-back" /><i className="am-css-left" /><i className="am-css-right" /></div>
  </div>;
}

// The primary renderer uses real CSS faces and perspective, with no WebGL dependency.
export function CssIncidentScene({ phase }: { phase: IncidentPhase }) {
  return <div className="am-css-scene" aria-hidden="true">
    <div className="am-css-camera">
      <div className="am-css-ground" />
      <div className="am-css-ring am-css-ring-one" /><div className="am-css-ring am-css-ring-two" />
      <div className="am-css-scan-plane" />
      <div className="am-css-link am-css-link-in" /><div className="am-css-link am-css-link-out" />
      <Cube x={0} y={0} width={148} depth={118} height={12} tone="pearl" />
      <Cube x={0} y={0} z={49} width={94} depth={82} height={84} className="am-css-service" />
      <Cube x={0} y={0} z={98} width={104} depth={92} height={10} tone="pearl" className="am-css-service" />
      <Cube x={0} y={0} z={112} width={82} depth={70} height={3} tone="ice" className="am-css-service" />
      <Cube x={0} y={0} z={164} width={30} depth={30} height={44} tone="apricot" className="am-css-prism" />
      <div className="am-css-service-mark"><span /><span /><span /></div>
      <Cube x={-185} y={-40} width={82} depth={76} height={10} tone="pearl" />
      {[0, 1, 2].map((index) => <Cube key={index} x={-185} y={-40} z={19 + index * 14} width={57} depth={52} height={9} tone={index === 2 ? "pearl" : "apricot"} />)}
      <Cube x={175} y={-30} width={92} depth={86} height={10} tone="pearl" />
      {[0, 1, 2].map((index) => <Cube key={index} x={175} y={-30} z={22 + index * 19} width={65} depth={62} height={15} tone={index === 2 ? "pearl" : "ice"} className="am-css-storage" />)}
      <Cube x={13} y={133} width={180} depth={51} height={6} tone="pearl" />
      {[0, 1, 2, 3].map((index) => <Cube key={index} x={-52 + index * 43} y={133} z={22} width={27} depth={29} height={30} tone="ink" className="am-css-seat" delay={-index * 0.4} />)}
      {phase === 1 && <Cube x={137} y={133} z={29} width={27} depth={29} height={30} tone="coral" className="am-css-seat am-css-overflow" />}
      {[0, 1, 2].map((index) => <Cube key={index} x={-185} y={-40} z={40} width={13} height={13} tone={phase === 1 && index === 2 ? "coral" : "apricot"} className={`am-css-request ${phase === 2 && index === 2 ? "am-css-request-rejected" : ""}`} delay={-index * 1.1} />)}
      <Cube x={50} y={0} z={18} width={9} height={9} tone="ice" className="am-css-commit" />
      <div className="am-css-orbit"><Cube x={230} y={0} z={45} width={10} height={10} tone="apricot" /><Cube x={-230} y={0} z={60} width={8} height={8} tone="ice" /><Cube x={0} y={190} z={25} width={7} height={7} /><Cube x={0} y={-190} z={80} width={10} height={10} tone="apricot" /></div>
      <div className="am-css-orbit am-css-orbit-reverse"><Cube x={200} y={0} z={110} width={6} height={6} tone="ice" /><Cube x={-200} y={0} z={125} width={6} height={6} tone="ice" /></div>
    </div>
  </div>;
}
