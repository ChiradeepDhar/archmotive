import { useEffect, useRef, useState } from "react";
import { STORY_PHASES, type IncidentPhase } from "./scene-data";

export function useIncidentStory() {
  const journey = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<IncidentPhase>(0);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      let current: IncidentPhase = 0;
      STORY_PHASES.forEach((section, index) => {
        const element = document.getElementById(section.id);
        if (element && element.getBoundingClientRect().top < window.innerHeight * 0.55) current = index as IncidentPhase;
      });
      setPhase(current);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    update();

    // The homepage's continuous motion is intentional; no start interaction is needed.
    const root = journey.current?.closest(".am-landing");
    const observer = "IntersectionObserver" in window
      ? new IntersectionObserver((entries) => entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("am-revealed");
          observer?.unobserve(entry.target);
        }
      }), { threshold: 0.12 }) : null;
    if (observer && root) {
      root.querySelectorAll("[data-am-reveal]").forEach((element) => observer.observe(element));
      root.classList.add("am-reveal-enabled");
    }
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      observer?.disconnect();
      root?.classList.remove("am-reveal-enabled");
    };
  }, []);

  const selectPhase = (next: IncidentPhase) => {
    if (window.matchMedia("(min-width: 960px)").matches) {
      document.getElementById(STORY_PHASES[next].id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      setPhase(next);
    }
  };
  return { journey, phase, selectPhase };
}
