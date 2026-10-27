import { useEffect, useRef, useState } from "react";
import { CssIncidentScene } from "./CssIncidentScene";
import { STORY_PHASES, type IncidentPhase } from "./scene-data";

export function SceneExperience({ phase, onSelect }: { phase: IncidentPhase; onSelect: (phase: IncidentPhase) => void }) {
  const container = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(true);
  const [pageVisible, setPageVisible] = useState(!document.hidden);
  const [demoPhase, setDemoPhase] = useState<IncidentPhase>(phase);
  const current = STORY_PHASES[demoPhase];
  const active = visible && pageVisible;

  useEffect(() => setDemoPhase(phase), [phase]);

  useEffect(() => {
    // Autoplay the complete incident in the hero. Scroll chapters keep their own pose.
    if (phase !== 0 || !active) return;
    const timer = window.setInterval(() => setDemoPhase((value) => ((value + 1) % 3) as IncidentPhase), 6500);
    return () => window.clearInterval(timer);
  }, [phase, active]);

  useEffect(() => {
    const observer = "IntersectionObserver" in window ? new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: "40px" }) : null;
    if (container.current) observer?.observe(container.current);
    const onVisibility = () => setPageVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => { observer?.disconnect(); document.removeEventListener("visibilitychange", onVisibility); };
  }, []);

  return (
    <figure className="am-scene" data-phase={demoPhase} data-motion={active ? "running" : "paused"} aria-labelledby="am-scene-caption">
      <div className="am-scene-topline"><span><i /> CHAPTER 01 / FIRST LAUNCH</span><span className="am-autoplay-label">CONTINUOUS PLAY</span></div>
      <div className="am-scene-stage" ref={container}>
        <div className="am-scene-halo" />
        <div className="am-scene-aura am-scene-aura-one" /><div className="am-scene-aura am-scene-aura-two" />
        <span key={demoPhase} className="am-scene-word" aria-hidden="true">{demoPhase === 0 ? "ship." : demoPhase === 1 ? "inspect." : "evolve."}</span>
        <CssIncidentScene phase={demoPhase} />
        <div className="am-object-label am-label-requests"><span className="am-label-dot" />incoming requests<small>2 seats + 2 seats{demoPhase > 0 ? " + 1 seat" : ""}</small></div>
        <div className="am-object-label am-label-service">booking.service<small>reserve(request, ctx)</small></div>
        <div className="am-object-label am-label-store">reservation store<small>capacity = 4</small></div>
        <div className={`am-capacity-label am-tone-${current.tone}`}><span>ACCEPTED / CAPACITY</span><strong key={demoPhase}>{current.accepted}<em> / 4</em></strong><small>{current.status}</small></div>
        <div className="am-scene-detail"><span>{demoPhase === 2 ? "↳ SOLD_OUT" : demoPhase === 1 ? "↳ status: held" : "↳ 200 · status: held"}</span><span>3D INCIDENT · SIMULATED</span></div>
      </div>
      <figcaption id="am-scene-caption" className="am-sr-only">Chapter 1 preview, version 1, seed 1. {current.detail} {current.accepted} accepted seats for a capacity of 4. This illustrative preview does not run code or save progress.</figcaption>
      <div className="am-scene-controls" role="group" aria-label="Explore incident chapters">
        {STORY_PHASES.map((step, index) => <button type="button" key={step.id} aria-pressed={demoPhase === index} onClick={() => { setDemoPhase(index as IncidentPhase); onSelect(index as IncidentPhase); }}><span>0{index + 1}</span>{step.label}<i className={phase === 0 && demoPhase === index ? "am-auto-progress" : undefined} key={`${index}-${demoPhase}`} /></button>)}
      </div>
      <div className="am-scene-foot"><span>{current.title}</span><span className="am-scene-signature">CODE. CONSEQUENCE. CLARITY.</span></div>
    </figure>
  );
}
