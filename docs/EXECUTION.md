# Running learner code

Archmotive runs learner code in the browser. Nothing a learner writes runs on a server, except the
capped grading pilot (stage 8), which runs only TypeScript and JavaScript katas in QuickJS.

## Runtimes

| Language | Where it runs | Isolation | Limits |
|---|---|---|---|
| TypeScript, JavaScript (drills, chapters, labs, katas) | QuickJS (WebAssembly) in a Web Worker | No host APIs: no network, storage, DOM or timers. The worker is replaced if it stops answering. | 3 s per run (interrupt handler), 32 MB memory, 20,000 characters of output |
| Python (katas) | Pyodide 0.26.4 in a worker, inside a frame sandboxed with `allow-scripts` only | The frame's origin is opaque: no access to the site's cookies, storage, IndexedDB or session. The runner does nothing unless its origin is opaque. Code and results travel over a private MessageChannel, never a wildcard message. Network only to this site, for the Python files. | 3 s per run (the worker is terminated and replaced), 20,000 characters of output |

Pyodide is self-hosted under `/runner/pyodide/`, copied from the pinned npm package at build time
(`vite.config.ts`, `pyodideRuntime`). It is never loaded from a CDN. It downloads once, about 10 MB,
then comes from the browser cache (7 days).

## Katas

**Retired from Practice on 1 Nov 2026.** Practice is chapters, drills and repository labs, each getting a language
choice (practice and Premium roadmap, stage 5). The runtime below stays, because stage 5 reuses its Python sandbox
for drills; old `/kata/...` links open Practice.

A kata is a small object-design problem with one class to implement. Its scenarios are
language-neutral data (`src/engine/kata/types.ts`), so one set checks every language:

```json
{ "name": "evicts the least recently used key",
  "steps": [{ "new": [2] }, { "call": "put", "args": [1, 1] }, { "call": "get", "args": [2], "expect": -1 }] }
```

- **Comparison:** values are compared as JSON. Whole floats count as integers, and booleans never
  equal numbers, so Python and JavaScript agree.
- **Statuses:** every run reports exactly one of these, and the page words each one differently:
  - `passed`;
  - `failed`, naming the scenario and the step;
  - `compile_error`, with the line;
  - `timeout`;
  - `platform_error`, meaning the runner failed, not the learner.

**Content gate:** in the content repository, `tests/katas.test.ts` runs every kata in all three
languages before anything is published. Every starter must fail the visible scenarios. Every
reference must pass the visible and the hidden ones.

**What is published where:**

| Content | Where it goes |
|---|---|
| Prompt, API, starters, visible scenarios | One public content module per kata. |
| References and editorial | `exercise_solutions` only. |
| Hidden scenarios | The server grader only (stage 8). |

**Points:** passing in the browser is a practice pass, worth 20 XP. A server-verified pass is
recorded separately.

## Checked

- **Unit tests:** `tests/engine/kata.test.ts` covers:
  - TypeScript, JavaScript and Python agree on the same scenarios;
  - failures are named by step;
  - `true` is not `1`;
  - compile errors carry a line;
  - a missing class is reported;
  - endless loops, memory exhaustion and output are capped;
  - no host APIs.
- **Real browser:** headless Edge against the dev server, 31 Oct 2026. Results:
  - the Python starter shows 1 of 4 passing, with each failure named;
  - the reference passes;
  - the learner's code sees origin `null`, and `localStorage`, `document`, `parent` and `top` are
    all undefined;
  - opening the site's IndexedDB is refused;
  - an endless loop is stopped at 3.0 s, and the next run works;
  - an unsandboxed frame of the runner stays silent.
- **After deploy:** the CI `smoke` job checks that `/runner/python.html` has its own policy
  (`frame-ancestors 'self'`, `Access-Control-Allow-Origin: *`, no `X-Frame-Options`) and that
  Pyodide is served.

## Deferred: Java and C++

Neither is offered this round.

- **Java:** no browser runtime is small and fast enough. CheerpJ and TeaVM need a compile step
  per submission, or tens of MB, and a JVM in WebAssembly starts in seconds.
- **C++:** needs a compiler. Clang in WebAssembly is about 30 MB, and compiles are slow on
  phones.
- **On a server:** both would need a sandboxed build farm. That isn't free, and it would make
  learner code run on Archmotive's infrastructure.

**When to reconsider:**
1. A runtime under 15 MB that starts in under 2 s on a mid-range phone, under the same sandbox
   (opaque-origin frame, worker, terminate on timeout).
2. Or a paid sandbox service, which the owner must approve and which is outside the ₹0 limit.
3. Content authors asking for it: katas are language-neutral data, so adding a language means a
   runtime adapter and starters, with no change to scenarios.
