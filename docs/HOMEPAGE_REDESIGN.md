# Archmotive homepage redesign proposal

Reviewed: 27 October 2026. Status: proposed; application changes have not been implemented.

Build the homepage around a three-dimensional incident story: requests enter a booking service, a business rule breaks, and a corrected version handles the same requests safely. Adapt the persistent scene and scroll chapters of the Calify reference to Archmotive's actual learning loop: **Run → Read the evidence → Fix and compare**.

The homepage should make the product understandable within one screen and give visitors a short sample of the reasoning they will practise.

## Evidence and current implementation

Inspected the local React source, deployed Archmotive HTML and JavaScript, and the Calify reference's HTML, CSS and page JavaScript. Interactive browser rendering was unavailable in this session, so reference observations below describe implementation evidence, rather than a completed visual or device audit.

| Finding | Implication for the redesign |
| --- | --- |
| `src/pages/Landing.tsx` contains the header, two-column hero, static chapter-one timeline, three explanatory columns, six chapter cards, pilot details and footer. | Most visual work can live in a dedicated landing-page module. |
| `src/styles.css` already defines light/dark surfaces, teal accents, semantic status colours, Inter and JetBrains Mono. Its only custom animation is `am-pop`. | Extend the existing identity with a page-specific motion system. |
| `package.json` uses React 18, Vite, TypeScript and Tailwind, with no 3D or animation library. | Add a small, deliberate graphics dependency set and a separate graphics bundle. |
| `src/main.tsx` lazy-loads Workspace, while Dashboard, Practice and Settings are eager imports. Landing and other routes import the content registry. | Review the initial dependency graph before adding WebGL. |
| The content registry reaches chapter/drill definitions and `booking/code.ts`, which imports starter, reference, alternative and broken implementations as raw strings. | Extract small public chapter metadata so homepage cards do not require the scenario/code registry. |
| The local source adds account gates; the deployed bundle inspected still says “No account needed. About 15 minutes.” | Write CTA copy against the build's actual account configuration. |
| `Landing.tsx`, `main.tsx` and authentication-related files already have uncommitted changes. | Integrate around these edits during implementation; retain the current account behavior. |
| `public/_headers` permits local scripts/assets and restricts external sources and frames. | Bundle graphics locally and serve any visual assets from the same origin. |

The current excerpt also jumps from timeline step 3 to step 5. The first overbooking occurs at five accepted seats, while the later availability response is `-3` after another two-seat request. The redesign should show these moments separately so visitors can follow the numbers.

The local production baseline passed `npm run build` (including TypeScript compilation). Vite reported a 652.36 kB entry JavaScript chunk, estimated at 188.46 kB gzip, and 33.75 kB entry CSS, estimated at 9.30 kB gzip. Workspace remains a separate 3,366.20 kB JavaScript chunk, estimated at 864.34 kB gzip. These are build estimates, not measured page-load timings or a total network budget. The build also reports an existing mixed static/dynamic import warning for `engine/grade.ts`; inspect chunk boundaries during implementation rather than assuming an import is deferred. No application tests were run for this documentation-only proposal.

## What to adapt from the reference

The [Calify reference](https://calify-ai.vercel.app/#ln-main) uses a wide editorial hero, a sticky visual on the right, three labelled chapters (Scan, Understand, Act), chapter buttons, a progress indicator, and a CSS poster while its client-loaded scene starts. Its styles use a light cream background, green accent, large typography, perspective, floating labels and depth effects. Its page script updates scroll-derived scene properties through `requestAnimationFrame` and observes sections with `IntersectionObserver`.

For Archmotive, use the persistent scene, clear chapter progression, layered labels and immediate fallback. Create original engineering objects and copy. Keep the opening journey concise, with normal browser scrolling and direct access to the first incident.

## Proposed page and content

| Order | Section | Proposed content and behavior |
| --- | --- | --- |
| 1 | Navigation | Existing logo; How it works; Incidents; Dashboard; theme and account controls. Compact sticky header and an accessible mobile menu. |
| 2 | Hero / Run | H1: **“Practice what happens after the merge.”** Supporting copy: “Edit a working backend. Run repeatable incidents. Trace what broke, fix it, and replay under the same conditions.” Primary link: **Open the first incident** → `/m/ch1`. Secondary link: **Explore the simulation** → story section. |
| 3 | Read the evidence | The same 3D scene highlights the first request that exceeds capacity. A readable timeline names the request, business rule and observed result. |
| 4 | Fix and compare | Replay the same request with corrected behavior. A compact before/after comparison explains the result and links to the real workspace. |
| 5 | Practice path | Six chapters shown as a connected service evolution, with concise focus labels. Derive public metadata from the content source. Show 15 daily drills and their unlock condition. |
| 6 | Product evidence | Actual workspace captures or a lightweight, clearly labelled preview of Brief, Code, Checks and Timeline. Explain deterministic replay and evidence-backed checks using real product behavior. |
| 7 | Pilot details / FAQ | Pricing status, JavaScript support, simulated services, browser execution, account requirements and learning-record limits. Retain the substance of the existing pilot disclosures. |
| 8 | Final CTA and footer | “Take on your first incident.” Link to `/m/ch1`; provide Dashboard access for returning users. Keep fictional-company attribution. |

The chapter path should follow the existing content: First launch → Duplicate delivery → Events out of order → Partial failure → Stale information → Product evolution. Later locked chapters should explain prerequisites rather than offering a misleading “start” link. `/practice` remains the drill library.

Keep account copy conditional:

- Accounts configured: “Free pilot. Read and edit without an account. Sign in with GitHub to run scenarios.”
- Local-only build: “Free pilot. Runs in your browser. No account needed.”
- Returning signed-in visitor: show a secondary “Continue practising” link to `/app`.

The illustrative homepage preview needs no sign-in and must not create progress, run records or checkpoints. Opening the actual incident preserves existing gates.

## The 3D scene

Use a compact isometric service model: incoming request tokens, a booking-service block, a reservation database and a four-seat capacity tray. Add a timeline ribbon and HTML labels anchored beside the scene. Keep essential text in the DOM for readability, accessibility and responsive layout.

Use simple geometry and shared materials. A custom model is optional; the first version can be built from boxes, cylinders, paths and seat markers. The scene can then evolve alongside the curriculum without replacing a large external animation.

| Phase | Visual change | Evidence and meaning |
| --- | --- | --- |
| Run | Two requests, each for two seats, move through the service. Four seat markers fill. | Accepted seats: 4. Capacity: 4. |
| Read the evidence | A third request for one seat is accepted by the starting code. The extra marker sits beyond the tray, and the affected path is highlighted. | Accepted seats: 5. “No slot is overbooked” fails at this moment. This is an excerpt from chapter 1, version 1, seed 1. |
| Fix and compare | Rewind to the same third request. The corrected service rejects it before a reservation is written. | `SOLD_OUT`; accepted seats remain 4. The capacity rule holds for this excerpt. This does not claim every chapter check passes. |

If the scene also shows timeline step 5, include the intervening two-seat request: the starter has accepted seven seats and reports `available: -3`; the corrected version rejects both excess requests and reports `available: 0`.

The preview should use a small, reviewed data fixture checked against actual scenario output. Label it “Chapter 1 preview — simulated.” Show an indicative capacity check in the comparison, rather than presenting a short illustrative code fragment as a complete chapter solution.

The simulator executes handlers sequentially and models event ordering and failures. Depict this event sequence accurately. Introduce payment delivery, cache behavior and migration as later chapter topics when those chapters are selected or described.

## Visual and motion specification

Keep the existing typography and theme colors: paper background `#f6f6f3` and teal `#0f766e` in light mode; graphite `#0d0f12` and teal `#2dd4bf` in dark mode. Use semantic warning/failure/success colors for the corresponding scene states. Use generous space, restrained surface borders and crisp labels.

Expand the desktop content width from the current 1,024px to approximately 1,240px. Give the hero about 45% copy and 55% scene. Use a responsive headline in the approximate 48–88px range. The entire opening story should take roughly 240–300svh on a desktop, with the scene sticking only for that story's duration.

| Element | Motion |
| --- | --- |
| Headline and initial labels | Short entrance, approximately 450–650ms; primary copy and CTA remain immediately available. |
| Request tokens | Finite movement between labelled nodes when the selected phase changes. |
| Scene camera | Small, eased pose changes between phases. Fine-pointer movement may add a bounded tilt of about 4–6 degrees. |
| Evidence | Highlight the affected request and reveal its rule/result with a 200–300ms transition. |
| Chapter path | Reveal sections as they enter view; keep the full path available without animation. |
| Buttons and cards | Approximately 150–200ms feedback with clear focus states. |

Provide three HTML chapter controls and a “Pause animation” control if any automatic movement lasts longer than five seconds. Prefer finite motion that settles. Chapter controls navigate to the corresponding story anchors; visible sections determine the active chapter, keeping scroll and button behavior consistent.

On narrow screens, stack headline, CTA and a compact scene. Replace the long sticky story with normal sections and a reusable scene panel. Use a static diagram by default on constrained devices, with an optional enhanced scene. Reduced-motion mode uses static phase changes without camera travel, parallax or particle motion. A WebGL failure or lost context returns to the diagram and leaves navigation functional.

## Implementation architecture

Keep React 18, Vite, React Router and Cloudflare Pages. Use Three.js through **`@react-three/fiber` v8**, with versions resolved against peer dependencies and committed to the lockfile. Fiber's official documentation pairs v8 with React 18; v9 pairs with React 19. [Installation guidance](https://r3f.docs.pmnd.rs/getting-started/installation).

Use CSS for entrances and control feedback, `IntersectionObserver` for active sections, and a passive scroll listener with a single `requestAnimationFrame` update for camera progress. Add another animation library only if implementation demonstrates a need. This proposal can be implemented without an embedded third-party scene.

| File or module | Change |
| --- | --- |
| `src/pages/Landing.tsx` | Compose the new homepage and preserve existing account/theme integration. |
| `src/landing/LandingNav.tsx` | Desktop/mobile navigation, anchors and account-aware actions. |
| `src/landing/IncidentStory.tsx` | Three story sections, selected phase and readable evidence. |
| `src/landing/IncidentScene.tsx` | Lazy-loaded Canvas and geometry; imported only after enhancement is enabled. |
| `src/landing/SceneFallback.tsx` | Immediate HTML/SVG diagram, also used for reduced motion and WebGL failures. |
| `src/landing/scene-data.ts` | Small chapter-one preview fixture, phase definitions and provenance. |
| `src/landing/useIncidentStory.ts` | Section observation, bounded progress and lifecycle cleanup. |
| `src/landing/ChapterPath.tsx` | Responsive chapter progression using public metadata. |
| `src/landing/landing.css` | Styles scoped under `.am-landing`; preserve workspace styles. |
| `src/content/catalog.ts` | Lightweight display metadata shared with scenario definitions; keep raw implementations out of this module. |
| `src/main.tsx` | Lazy-load other non-home routes so removing Landing's content import actually reduces the initial graph. |
| `index.html` / local social image | More specific title and description, canonical and social metadata, sized share image. |
| `package.json` / lockfile | Add compatible graphics packages only. |
| `public/_headers` | Verify the existing policy supports the bundled scene; preserve same-origin asset loading. |

The scene enhancement should follow this sequence: render headline, links and fallback → evaluate motion/capability preferences → defer the scene import until after the initial content paint → mount and replace the fallback after the first successful frame. Reserve the scene's dimensions throughout. A failed import retains the fallback.

Use one canvas, cap pixel ratio around 1–1.5, share geometry/materials and avoid expensive postprocessing in the first release. Use on-demand rendering when settled; explicitly invalidate frames while camera/token transitions run. Suspend rendering when the scene is offscreen or the document is hidden, and dispose resources on navigation. [Fiber performance guidance](https://r3f.docs.pmnd.rs/advanced/scaling-performance).

The homepage preview should not import Monaco, QuickJS or execute the learner's scenario engine. Check the built dependency graph: adding a dynamic import alone is insufficient if another eager import still reaches the same heavy modules.

## Delivery order and acceptance

1. Establish the current build and loading baseline; reconcile the deployment's account copy with the intended release configuration.
2. Deliver the new responsive composition, lightweight chapter metadata, accessible scene fallback and accurate copy.
3. Add the isolated 3D scene, finite request animations and synchronized story chapters.
4. Verify mobile/reduced-motion behavior, production CSP, route transitions and runtime failures; publish a Cloudflare preview through the existing CI process for review.

The intended outcome is an engaging public homepage that still gets visitors into the practice environment quickly. Keep the current workspace, simulation and persistence behavior intact.

Acceptance checks:

- At 360px and common tablet/desktop sizes, the headline, CTA and evidence remain readable, with no horizontal page overflow.
- Keyboard users can reach navigation, chapter controls, animation controls and CTAs; scene meaning is also available as text.
- With reduced motion, WebGL disabled, scene download failure or context loss, the page remains complete and usable.
- Both theme variants preserve readable labels and status contrast. Heading order, skip link and focus behavior are correct.
- The sample's numbers match chapter 1, version 1, seed 1; it creates no learner records and makes no claim of live infrastructure or verified credentials.
- `/m/ch1`, `/app`, `/practice`, `/settings` and `/auth/callback` keep their intended behavior, including direct navigation, refresh and browser Back.
- Existing typecheck, tests and production build pass. Add a focused fixture validation if preview data is generated from scenario traces; avoid animation snapshot tests that merely duplicate markup.
- Inspect the production-header preview for CSP errors and confirm the 3D bundle is deferred. Compare loading with the baseline on a throttled mobile profile.
- Target LCP at or below 2.5 seconds, CLS below 0.1 and INP below 200ms. Treat these as goals requiring measurement; field INP requires real interaction data. [Core Web Vitals guidance](https://developers.google.com/search/docs/appearance/core-web-vitals).

Production deployment can use the existing Pages pipeline. The redesigned page and its graphics remain static frontend assets; this proposal introduces no backend rendering service or hosting migration.
