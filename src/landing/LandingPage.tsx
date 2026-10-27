import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useApp } from "@/app/AppContext";
import { providerNames } from "@/app/auth";
import { CHAPTER_CATALOG, DAILY_DRILL_COUNT, TRACK } from "@/content/catalog";
import { Logo } from "@/ui/kit";
import { ThemeToggle } from "@/ui/Layout";
import { AccountButton } from "@/ui/Account";
import { SceneExperience } from "./SceneExperience";
import { INCIDENT_PREVIEW } from "./scene-data";
import { useIncidentStory } from "./useIncidentStory";
import "./landing.css";

const CHAPTER_NOTES = [
  "A four-seat tour. Five accepted seats. Find the rule your code forgot.",
  "One payment arrives three times. Your side effects should happen once.",
  "A failure arrives after a success. Decide which fact still matters.",
  "The email sends. The ledger fails. Make the retry finish the job.",
  "The listing is fast. The available seats are yesterday's news.",
  "A new checkout ships. Your old clients still need to work.",
];
const PRACTICE_CONCEPTS = ["Invariants", "Idempotency", "Event ordering", "Retry safety", "Cache consistency", "Backward compatibility"];

function Arrow({ diagonal = false }: { diagonal?: boolean }) { return <span aria-hidden="true">{diagonal ? "↗" : "→"}</span>; }

function LandingNav() {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setOpen(false); menu.current?.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  return <header className="am-landing-header">
    <div className="am-wrap am-nav">
      <Link to="/" className="am-brand" aria-label="AfterMerge home"><Logo /><span>AfterMerge<span className="am-brand-period">.</span></span></Link>
      <nav className="am-desktop-links" aria-label="Main"><a href="#how-it-works">The experience</a><a href="#incidents">The incidents</a><a href="#pilot">The pilot</a></nav>
      <div className="am-nav-actions"><ThemeToggle /><div className="am-nav-account"><AccountButton /></div><Link className="am-nav-dashboard" to="/app">Dashboard <Arrow /></Link><button ref={menu} type="button" className="am-menu-button" aria-expanded={open} aria-controls="am-mobile-navigation" aria-label={open ? "Close navigation" : "Open navigation"} onClick={() => setOpen((value) => !value)}>{open ? "×" : "☰"}</button></div>
    </div>
    {open && <nav id="am-mobile-navigation" className="am-mobile-links" aria-label="Mobile navigation"><a href="#how-it-works" onClick={() => setOpen(false)}>The experience</a><a href="#incidents" onClick={() => setOpen(false)}>The incidents</a><a href="#pilot" onClick={() => setOpen(false)}>The pilot</a><Link to="/app" onClick={() => setOpen(false)}>Dashboard <Arrow /></Link><AccountButton /></nav>}
  </header>;
}

function WorkspacePreview() {
  const [view, setView] = useState<"checks" | "timeline">("checks");
  return <div className="am-workspace-preview" aria-label="Illustrative workspace preview">
    <div className="am-workspace-bar"><span className="am-window-dots" aria-hidden="true"><i /><i /><i /></span><span>aftermerge / first-launch</span><span className="am-demo-label">ILLUSTRATIVE PREVIEW</span></div>
    <div className="am-workspace-body">
      <div className="am-preview-editor"><div className="am-preview-file"><span>JS</span> reservations.js</div><pre aria-label="Illustrative capacity check, not a complete solution"><code><span className="am-code-muted">// Decide before you write.</span>{"\n"}<span className="am-code-keyword">const</span> available = slot.capacity{"\n"}  - seatsAlreadyHeld;{"\n\n"}<span className="am-code-keyword">if</span> (request.seats &gt; available) {"{"}{"\n"}  <span className="am-code-keyword">return</span> {"{"}{"\n"}    ok: <span className="am-code-keyword">false</span>,{"\n"}    error: <span className="am-code-string">"SOLD_OUT"</span>{"\n"}  {"}"};{"\n"}{"}"}</code></pre><div className="am-editor-footer"><span>JavaScript</span><span>Capacity check excerpt</span></div></div>
      <div className="am-preview-results"><div className="am-preview-tabs" role="group" aria-label="Explore the workspace preview"><button type="button" aria-pressed={view === "checks"} onClick={() => setView("checks")}>Checks</button><button type="button" aria-pressed={view === "timeline"} onClick={() => setView("timeline")}>Timeline</button></div>
        {view === "checks" ? <div className="am-check-preview"><span className="am-small-label">BUSINESS RULE</span><h3>No slot is overbooked.</h3><p>Accepted seats must never exceed capacity.</p><div className="am-comparison-row"><span>Starting code</span><strong className="am-failure-text">5 / 4 <span>Failed</span></strong></div><div className="am-comparison-row"><span>Corrected excerpt</span><strong className="am-success-text">4 / 4 <span>Within capacity</span></strong></div><small>Same scenario. Same seed. A visible difference.</small></div> : <ol className="am-mini-timeline">{INCIDENT_PREVIEW.requests.map((request, index) => <li key={request.stepId}><span>0{index + 1}</span><div><strong>{request.customer} requests {request.seats} {request.seats === 1 ? "seat" : "seats"}</strong><code>{index === 2 ? "SOLD_OUT" : "status: held"}</code></div><i className={index === 2 ? "am-rejected-dot" : ""} /></li>)}<li className="am-timeline-note">Corrected replay · first three requests</li></ol>}
      </div>
    </div>
    <div className="am-preview-bottom"><span><i /> Scenario v1 · seed 1</span><span>Example only · no code is being executed</span></div>
  </div>;
}

export function Landing() {
  const { cloud, account, progress, providers } = useApp();
  const { journey, phase, selectPhase } = useIncidentStory();
  const signedIn = account && !account.expired;
  const accountCopy = cloud ? `Read and edit freely. Sign in with ${providerNames(providers)} to run.` : "No account needed. Everything runs in your browser.";

  return <div className="am-landing" data-motion="full">
    <a href="#main" className="am-skip-link">Skip to content</a>
    <LandingNav />
    <main id="main">
      <div className="am-opening">
        <div className="am-atmosphere" aria-hidden="true"><i /><i /><i /><span /></div>
        <div className="am-journey am-wrap" ref={journey}>
          <div className="am-visual-track"><SceneExperience phase={phase} onSelect={selectPhase} /></div>
          <div className="am-story-copy">
            <section id="story-run" className="am-hero" aria-labelledby="am-title">
              <div className="am-eyebrow"><span className="am-status-dot" /> THE ENGINEERING PRACTICE GROUND</div>
              <h1 id="am-title">Practise the engineering decisions <em>your current job never lets you make.</em></h1>
              <p className="am-hero-tagline">Your next level is on the other side of the happy path.</p>
              <p className="am-hero-description">Edit a working backend. Put it through repeatable incidents. Trace what broke, fix it, and replay under the same conditions.</p>
              <div className="am-hero-actions"><Link className="am-button am-button-primary" to="/m/ch1">Open the first incident <Arrow /></Link><a className="am-text-link" href="#how-it-works">Explore the simulation <span aria-hidden="true">↘</span></a></div>
              <p className="am-cta-note"><span>Free pilot · about 15 minutes</span>{accountCopy}</p>
              <div className="am-hero-proof"><span><i aria-hidden="true">⌘</i> Real code. Real decisions.</span><span><i aria-hidden="true">↺</i> Repeatable by design.</span></div>
              <a href="#how-it-works" className="am-scroll-cue"><span aria-hidden="true">↓</span> THERE'S MORE AFTER “IT WORKS”</a>
            </section>
            <section id="story-evidence" className="am-story-chapter" aria-labelledby="am-evidence-title">
              <span id="how-it-works" className="am-anchor" />
              <div className="am-chapter-eyebrow"><span>01 / READ THE EVIDENCE</span><i /></div>
              <h2 id="am-evidence-title">The happy path<br />just ran out <em>of seats.</em></h2>
              <p>Two bookings fill a four-seat cruise. Then Chidi asks for one more seat. Your service says yes. The business rule says otherwise.</p>
              <div className="am-evidence-card"><span className="am-small-label">STEP 03 · RESERVE</span><div><code>{'{ ok: true, status: "held" }'}</code><span className="am-failed-badge">Failed</span></div><p><strong>No slot is overbooked.</strong> Five accepted seats. Four available places.</p></div>
              <p className="am-story-footnote">Every check names the rule, links the evidence, and gives you somewhere to investigate.</p>
              <a className="am-text-link" href="#story-replay">Follow the fix <Arrow /></a>
            </section>
            <section id="story-replay" className="am-story-chapter" aria-labelledby="am-replay-title">
              <div className="am-chapter-eyebrow"><span>02 / FIX & COMPARE</span><i /></div>
              <h2 id="am-replay-title">Change the code.<br />See what <em>changes.</em></h2>
              <p>Check capacity before writing a reservation. Replay the same request, with the same starting data. This time, the service knows when to say no.</p>
              <div className="am-replay-result"><span aria-hidden="true">↳</span><div><code>{'{ ok: false, error: "SOLD_OUT" }'}</code><span>4 accepted seats / 4 places · capacity preserved</span></div></div>
              <p className="am-story-footnote">A better decision, backed by a trace you can read. This short preview shows one rule; the full incident has more to uncover.</p>
              <Link className="am-text-link" to="/m/ch1">Make the fix yourself <Arrow /></Link>
            </section>
          </div>
        </div>
        <div className="am-proof-strip am-wrap"><div><strong>06</strong><span>connected chapters</span></div><div><strong>{DAILY_DRILL_COUNT}</strong><span>daily drills to unlock</span></div><div><strong>01</strong><span>service that grows with you</span></div><div><strong>Your browser.</strong><span>your engineering practice ground</span></div></div>
      </div>

      <div className="am-concept-ribbon" aria-label={`Practice ${PRACTICE_CONCEPTS.join(", ")}`}><div className="am-concept-track" aria-hidden="true">{[0, 1].map((copy) => <div key={copy}>{PRACTICE_CONCEPTS.map((concept) => <span key={concept}><i />{concept}</span>)}</div>)}</div></div>

      <section id="incidents" className="am-incidents am-wrap" aria-labelledby="am-incidents-title">
        <div className="am-section-heading" data-am-reveal><div><span className="am-eyebrow">ONE SERVICE. SIX TURNING POINTS.</span><h2 id="am-incidents-title">Small service.<br /><em>Growing consequences.</em></h2></div><p>You inherit the booking service at Tidewater Tours. Every chapter builds on your last decision. The code stays yours. The situations keep changing.</p></div>
        <ol className="am-chapter-grid">{CHAPTER_CATALOG.map((chapter, index) => {
          const unlocked = chapter.number === 1 || progress.chapters[chapter.number - 1]?.status === "completed";
          const completed = progress.chapters[chapter.number]?.status === "completed";
          return <li className="am-path-chapter" key={chapter.id} data-am-reveal><div className="am-path-number"><span>0{chapter.number}</span><i /><small>{chapter.minutes} MIN</small></div><h3>{chapter.title}</h3><p>{CHAPTER_NOTES[index]}</p><div className="am-path-focus">{chapter.focus}</div>{unlocked ? <Link to={`/m/${chapter.id}`} className="am-chapter-link">{completed ? "Revisit incident" : "Open incident"} <Arrow diagonal /></Link> : <span className="am-chapter-lock">Unlocks after chapter {chapter.number - 1}</span>}</li>;
        })}</ol>
        <div className="am-drills-note"><span aria-hidden="true">↺</span><div><strong>Keep your instincts sharp.</strong><p>{DAILY_DRILL_COUNT} daily drills unlock as you go, each with seeded variations.</p></div><Link className="am-text-link" to="/practice">Explore practice <Arrow /></Link></div>
      </section>

      <section className="am-workspace-section" aria-labelledby="am-workspace-title"><div className="am-wrap">
        <div className="am-section-heading" data-am-reveal><div><span className="am-eyebrow">LESS GUESSING. MORE UNDERSTANDING.</span><h2 id="am-workspace-title">A place to think.<br /><em>And see the evidence.</em></h2></div><p>Your brief, your editor, your timeline. Follow every request and state change, then compare your fix with where you started.</p></div>
        <WorkspacePreview />
        <div className="am-benefits"><div><span>01</span><h3>Start with working code.</h3><p>A growing service gives your decisions context. Read the brief, understand the contract, make it yours.</p></div><div><span>02</span><h3>Understand what happened.</h3><p>Checks explain the business rule. The timeline shows the effects, state changes, and steps that broke it.</p></div><div><span>03</span><h3>Replay with confidence.</h3><p>The same version, seed, and starting data let you compare two attempts under identical conditions.</p></div></div>
      </div></section>

      <section id="pilot" className="am-pilot am-wrap" aria-labelledby="am-pilot-title"><div data-am-reveal><span className="am-eyebrow">EARLY DAYS. CLEAR EXPECTATIONS.</span><h2 id="am-pilot-title">A free pilot.<br /><em>Built for practice.</em></h2><p>We’re learning what helps engineers build better judgment. There is no paid plan yet.</p><span className="am-pilot-stamp"><i /> OPEN TO CURIOUS ENGINEERS</span></div><div className="am-faq">
        <details open><summary>What am I actually running?<span aria-hidden="true">+</span></summary><p>JavaScript runs in QuickJS inside your browser, against simulated database, cache, email and payment services. Handlers run sequentially; event order and dependency failures are modelled. This is a simulation, rather than a Node.js server, Docker container or live PostgreSQL database.</p></details>
        <details><summary>Do I need an account?<span aria-hidden="true">+</span></summary><p>{cloud ? "You can read missions and edit code without an account. Running scenarios, saving checkpoints and comparing versions require a free sign-in with " + providerNames(providers) + ". Your code and progress then sync to your account." : "This build runs locally without an account. Your code and progress are stored on this device; you can export a copy from Settings."}</p></details>
        <details><summary>Who is AfterMerge for?<span aria-hidden="true">+</span></summary><p>Backend and full-stack engineers who are comfortable reading JavaScript and want to practise validation, idempotency, event ordering, retries, cache consistency and compatibility.</p></details>
        <details><summary>What do the results mean?<span aria-hidden="true">+</span></summary><p>Results are learning records computed on your device from the simulated scenarios. They help you understand observed behavior and are not verified credentials.</p></details>
      </div></section>

      <section className="am-finale" aria-labelledby="am-finale-title"><div className="am-wrap"><span className="am-eyebrow">YOUR NEXT ENGINEERING DECISION STARTS HERE.</span><h2 id="am-finale-title">The merge is just<br /><em>the beginning.</em></h2><p>Take on your first incident. See where your decisions lead.</p><Link className="am-button am-button-primary" to={signedIn ? "/app" : "/m/ch1"}>{signedIn ? "Continue practising" : "Open the first incident"} <Arrow /></Link><span className="am-finale-note">Free pilot · JavaScript · in your browser</span></div><span className="am-finale-word" aria-hidden="true">aftermerge.</span></section>
    </main>
    <footer className="am-landing-footer am-wrap"><div><Link className="am-brand" to="/"><Logo /><span>AfterMerge.</span></Link><p>Practice what happens after the merge.</p></div><div className="am-footer-right"><nav aria-label="Footer"><Link to="/app">Dashboard</Link><Link to="/practice">Practice</Link><Link to="/settings#visitor-privacy">Visitor privacy</Link><a href="#pilot">About the pilot</a><a href="#main">Back to top ↑</a></nav><p>{TRACK.company} and every customer in the scenarios are fictional.</p></div></footer>
  </div>;
}
