# Architecture Academy pilot expansion

## Existing architecture and integration

This enhances the existing React 18 / TypeScript / Vite application. React Router keeps `/system-design`, `/learn/:slug`, `/hld/:slug`, `/lld/:slug`, `/playground` and `/interview`. A new metadata detail route, `/system-design/problems/:id`, gives every catalog entry a real scope page without claiming it has a finished lesson. HLD/LLD still use the existing sidebar destinations. The original purple theme and animated overview hero remain.

React Flow provides inspectable architecture snapshots, request replay, graph editing and fullscreen. Mermaid supplies sanitized sequence, state, ER and UML diagrams. Heavy diagram libraries remain lazy. IndexedDB and existing owner-scoped workspace sync store learning state; the content CDN receives no private notes. No package, paid service, AI API, new backend or database migration was added for this pilot expansion.

## Phase outcomes

| Phase | Implemented scope |
| --- | --- |
| 1 — Audit and catalog | 95 canonical problems, 153 scope variants, 156 source entries; level/type/domain/difficulty/availability/progress filters, aliases, collections, bookmarks, card/list layouts and pagination. |
| 2 — Learning framework | Authored opening, clarifying question predictions/reveals, scoped requirements, capacity calculator with formulas, detailed articles, snapshots, decisions, failure reveals, knowledge checks and related problem pages. |
| 3 — Four references | URL shortener, ticket booking/BookMyShow, distributed event messaging and parking lot. 36 authored replay steps across the four, with topic-specific decisions and failure conditions. Parking lot retains its complete tested Java 17 reference and UML. |
| 4 — Interview Studio | Expert replay, guided choices/notes/hints/reference reveals, timed whiteboard, saved attempts and ten-item explicitly manual self-assessment. |
| 5 — Broader library | All consolidated questions are discoverable; 91 remaining full solutions are planned. They do not receive generic filler solutions. Future authoring proceeds through foundations, core designs, then advanced variants. |
| 6 — Quality | Schema/cross-link validation, actual-content runtime validation, Mermaid parsing, preserved progress, functional UI tests, responsive styles and isolated-browser review. See validation commands below. |

## Inventory and content ownership

Authoritative records live in the separate `aftermerge-content` repository:

- `academy/inventory.json`: supplied label, source section, position, canonical problem and preserved variant. Sources `brief-a/b/c`, product collections and `other` cover the attached brief and legible screenshot topics. Cropped, unreadable content is not guessed. Salary claims are omitted; company names are product-inspired themes, not verified interview provenance.
- `academy/problems.json`: IDs, aliases, variants, level, domain, difficulty, recommended foundations, related problems, collections and completeness.
- `academy/lessons/<slug>.json`: substantive teaching and optional `experience` with declarative dialogue steps referencing snapshots by ID.
- `academy/templates.json`: reusable graph templates. The build emits each as a separate immutable asset.

The expanded metadata manifest is capped at 300 KB by the current content regression budget; runtime accepts bounded catalogs up to 1.5 MB. Only 18 cards render per library page. Lessons, template graphs and Java source are fetched on demand and hash-verified. Content stays out of frontend JavaScript. If the library grows beyond this budget, shard the metadata by track/domain before raising the limit.

## Add the next problem safely

1. Reuse a canonical ID when the question is a scope variant. Add the supplied label to aliases and inventory. Keep harder variants with a level and an explicit focus.
2. Begin with `status: planned`; omit `lessonSlug`. Choose real prerequisite lesson IDs and related canonical IDs. Product collections must not imply an official interview endorsement.
3. Author a lesson document with the same stable slug convention and a correctness-first scope. Provide real sections, APIs/models, request/failure histories, decisions, explained checks and primary references. LLD needs object responsibilities, UML and complete executable examples where advertised.
4. For a reference, add `experience.version: 1`, scope/non-goals, requirements, at least three clarifications, capacity assumptions, at least two snapshots, at least six interview steps, two decision comparisons and two failure cases. Every step references an existing snapshot and contains authored dialogue, a task, hint and choices with conditional feedback. Reuse snapshots instead of duplicating component trees in UI code.
5. Validate and review all diagrams and examples. Only then set `status: reference` and `lessonSlug`. A complete lesson without replay can use `status: lesson`. Advanced variant prompts remain visibly distinct from the published reference scope.
6. Publish the public content artifact first, then deploy a compatible reader when schema/UI changes require it. For this release, deploy the expanded content before the frontend; the deployment preflight checks the four required references.

Progress uses stable identities. New content fields are optional for old readers. Do not rename an existing lesson or quiz identity just to change a title. Planned bookmarks reserve `lesson-<canonical-id>`; publish the future solution under that canonical slug and the bookmark follows automatically. If a different slug is unavoidable, migrate and merge the old document before changing the metadata pointer. No existing bookmarks were renamed in this release.

## Validation and limits

Frontend: `npm test`, `npm run build`. Set `ACADEMY_ARTIFACT_DIR=../aftermerge-content/dist/academy` to also validate every actual published lesson with the browser reader schema.

Content: `npm run test:academy`, `npm run test:academy-java`, `npm run build:academy`. Tests check inventory coverage, references/variants, planned-status honesty, snapshots, graph paths, Mermaid syntax, artifact hashes, release retention and Java concurrency/failure atomicity.

Verified locally: the full frontend regression run passed 321 tests; after final refinements the focused academy run passed 33 tests, including the additional forty-step persistence test. All seven content checks passed; the updated template-retention case also passed separately. The Java 17 harness passed. Production build passed. Isolated Chrome checks covered 1440 px desktop and 390 px mobile layouts, dark/light themes, sticky rail positioning, replay advancement, guided choice restoration after reload and loading a regional template from the content artifact. No uncaught page exceptions or horizontal page overflow appeared in those checks. These are functional checks, not a concurrent-user load benchmark.

The pilot's calculator is explanatory arithmetic, not a load test. Practice timers are personal wall-clock timers, not an examination service. A selected choice reveals authored reasoning; personal notes are never automatically graded. Scores reflect the learner's own checklist.

Explicitly deferred: the remaining 91 full lessons and advanced variant walkthroughs; nested movable canvas groups and image export; a full infrastructure simulator; AI interviewing/tutoring/code review/diagram generation/voice/free-text grading; monetization/subscriptions; collaboration; verified competitive rankings. A design topic about LLM serving is catalog content only and makes no AI calls.

The content repository now has a separate Cloudflare publishing workflow. Configure its two Cloudflare secrets, publish content, then set this repository's `ACADEMY_CONTENT_URL` before releasing the reader. See the content publishing guide for the exact sequence and rollback. Production rollout status belongs in the release record rather than being inferred from a local build.
