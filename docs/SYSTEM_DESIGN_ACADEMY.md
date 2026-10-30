# System Design Academy

The academy is a top-level `/system-design` section inside Archmotive, using its existing themes, authentication, owner-scoped persistence, and sync. Coding practice and XP remain independent.

## Reader and curriculum

- A sticky left rail contains Overview, Learn fundamentals, HLD systems, LLD systems, Playground, and Interview studio. Its offset follows the actual app-header height. Narrow screens use a sticky navigation toggle.
- The hub has a continuously animated CSS 3D architecture: request packets, rotating core, floating storage layers, queued workers, and three explanatory phases. It needs no WebGL and respects reduced-motion preferences.
- Desktop lessons use reading and explorer columns. Curriculum and section links are collapsible. Narrower widths use Read/Explore views. The explorer width remains adjustable on wide screens.
- The current independent release has **18 lessons: 13 foundations and 5 case studies**, **83 SDE1/SDE2/SDE3 interview follow-ups**, and approximately **21,500 words** of article/answer instruction, plus authored interview dialogue. The question catalog has **95 canonical problems**, **153 scoped variants**, and **156 auditable supplied entries**. Four problems have full reference experiences; the other 91 are explicitly planned, without fabricated solution links. Word counts exclude code, dialogue and some tables.
- New foundations cover consistency/CAP, indexes/transactions, cache/CDN delivery, queues/outboxes, overload/retries, replication/sharding, SOLID/composition, patterns, and state machines/testing. Existing lessons are expanded; stable slugs and quiz IDs preserve learning records.
- The scaling case has ten interactive stages. URL-shortener and parking-lot cases now each have 19 sections. Parking-lot Java 17 files load on demand and are validated in the content repository.
- The playground supports saved editable graphs, drag/drop insertion, connection labels and sync/async mode, node group/region labels, 30-edit undo/redo, notes, JSON import/export, nine externally loaded templates and conceptual failure scenarios. Groups are labels, not nested movable containers. Image export and a full infrastructure simulator are deferred.
- Interview Studio offers four briefs in expert, guided and timed modes. References contain 36 synchronized dialogue steps, graph snapshots, decisions/alternatives, request-flow replay, version comparison and fullscreen. Guided practice saves per-step notes, choices, hints and reveals. Timed practice keeps notes, a whiteboard and the latest three attempts per brief, with a ten-item self-assessment. No AI, external model APIs, voice or automated free-text grading is involved.

## Content is outside this application repository

The authoring source is the sibling **`aftermerge-content/academy/`** repository:

```text
aftermerge-content/
  academy/lessons/<slug>.json       # one reviewable document per lesson
  academy/examples/parking-lot/    # exact Java files displayed to learners
  academy/roadmap.json
  academy/problems.json           # canonical problem metadata + scoped variants
  academy/collections.json        # optional flexible discovery paths
  academy/inventory.json          # every supplied entry -> problem + variant
  academy/templates.json          # reusable architecture graphs, loaded on demand
  lib/academy.mjs                  # validation and immutable asset build
  academy-tests/                  # content, diagram, release integrity
  dist/academy/                    # public catalog (metadata + previews): the only deployed artifact
  dist/academy-private/bundle.json # lesson/template/example bodies: published to Supabase, never deployed
```

No full lessons or Java examples remain in `src/system-design`. The app owns reader components, generic playground tools, type/schema validation, and personal learning state. `catalog.ts` fetches metadata first, then a selected lesson or source file. There are no per-lesson imports or frontend route registrations.

**Access.** The public catalog maps stable slugs to SHA-256 hashes and carries a short preview of each lesson, so visitors can browse and read previews without an account. Full lessons, Java examples and playground templates are private (migration `0013_protected_academy.sql`): signed-in learners read them through the `academy_asset(sha256)` RPC, which serves only the current release or one retired within 30 days. Signed out, a lesson shows its preview and a sign-in prompt. Bodies are bounded, hash-verified, and cached per account (`academy:<owner>:asset:<sha>`) for 7 days, then re-fetched (and so re-authorised); the cache is cleared on sign-out and with the account's local data, and the pre-October shared cache (`academy-cdn:asset:`) is deleted on first use. Duplicate concurrent downloads share a request. The cache retains at most 80 entries; previously opened content may be available offline, but unseen lessons still require the network. Catalog errors, incompatible content, and missing assets have explicit retry states. If an old asset was retired, the reader refreshes the catalog and retries the current version once.

Set **`VITE_ACADEMY_CONTENT_URL`** to the public HTTPS catalog base URL. The build adds only that origin to CSP `connect-src`. No third-party executable scripts are loaded. Catalog requests are credential-free; private notes, bookmarks and completion never go to the content site. Production CI refuses to deploy if any lesson body is anonymously readable there (`scripts/check-academy-source.mjs`). Mermaid remains strict and its SVG output is sanitized with DOMPurify. React Flow and Mermaid are lazy-loaded.

For local development, run `npm run build:academy` in the sibling content repo. Vite dev and preview serve only its catalog and hash-named assets through `/__academy/`. This middleware is not shipped in the frontend build. `ACADEMY_CONTENT_DIR` can override the local artifact directory.

See **`aftermerge-content/docs/ACADEMY_PUBLISHING.md`** for the independent Cloudflare publishing workflow, one-time credentials, retention, rollback, and R2 migration. Production CI checks the configured academy source before deployment; publishing the content and setting repository variable `ACADEMY_CONTENT_URL` is required before deploying this frontend.

## Adding and updating material

1. Add or edit a JSON lesson in the content repository. Use a unique stable slug, substantive sections, objectives, valid prerequisites, glossary, interview answers, and explained knowledge checks. Keep old section and quiz IDs when their meaning remains compatible.
2. Add original diagrams and examples there. Validate references and non-overlapping graph positions; parse Mermaid with the actual engine. Add executable checks for new code examples.
3. Run content validation and review the rendered lesson. Remove a roadmap entry when its actual teaching material is published.
4. Publish the validated content artifact. The small catalog is the version pointer; existing UI automatically discovers new compatible lessons without an application rebuild.
5. A new content schema or interactive widget needs a reader release first. Keep schema version 1 compatible while existing clients remain supported. Completion currently records lesson identity, not certification against a particular content revision.

A CDN serves files; it is not an editor or content database. Git provides review and version history today. A CMS can later emit this same catalog/asset contract without replacing the reader.

## Personal learning state

Documents use `academy:<document-id>` workspace keys and versioned `academy.json` records. They are separate per lesson, playground, or interview. Existing `guest`/`u:<id>` scopes, RLS, export, deletion, guest migration, and sync apply.

Notes, answers, stage, review date, and bookmark use field timestamps with deterministic merging. Completion keeps its earliest earned timestamp. Canonical field ordering avoids sync loops. Switching owners resets the visible snapshot. Each document is capped at 180 KB; the graph allows 40 nodes and 100 edges. Same-note concurrent edits use last-write-wins, not collaborative CRDT editing.

The pilot adds optional fields without changing document version 1: `walkthroughStep`, `confidence`, and clarification predictions on `lesson-<slug>`; separate `guided-<slug>` documents hold step/choice/note/hint/reveal fields. Planned-question bookmarks use the reserved future `lesson-<canonical-id>` document; reference cards reuse their existing lesson document. Publish the future solution under that canonical slug to preserve bookmarks automatically. Existing completion timestamps and quiz IDs are retained. Old six-item interview reviews still render; new criteria begin unchecked. Reference prerequisites are recommendations rather than completion gates; foundation behavior remains unchanged.

See [ACADEMY_PILOT.md](ACADEMY_PILOT.md) for phase outcomes, the authoring contract and explicitly deferred scope.

Migration `0011_system_design_academy.sql` extends the existing workspace-key constraint without changing RLS or grants. It must be present before signed-in academy records can sync. It was applied in the earlier academy implementation. No additional migration is needed for this content/layout update.

## Validation

Frontend: `npm run typecheck`, `npm test`, `npm run build`.

Content repository: `npm run test:academy`, `npm run test:academy-java`, `npm run build:academy`.

Frontend CI uses small synthetic content fixtures and does not need the private content repository. Tests cover loading, caching, schema/hash/size rejection, navigation, completion, saved progress, interviews, graph editing, SVG sanitization, storage/sync, and database ownership rules. Content CI independently validates actual articles, prerequisite graphs, interview answers, all Mermaid sources, all ten stages, immutable hashes, release retention, and the exact Java source harness.

Browser review should cover sticky positioning, wide/narrow reading layouts, animation, light/dark themes, rendered diagrams, and the production CSP. The browser timer is personal practice only; server-authoritative examinations, AI grading, collaboration, and public rankings remain separate future work.
