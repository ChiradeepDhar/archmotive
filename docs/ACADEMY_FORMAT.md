# The Archmotive lesson format

Every HLD and LLD case study is written the same way, so a learner always knows where they are. The
structure was chosen after studying how strong interview courses organise system design; the parts, block
names and all wording are Archmotive's own. Never copy another course's text, examples or prompts.

The two free case studies are the reference examples: `url-shortener` (HLD) and `parking-lot` (LLD) in the
content repository's `academy/lessons/`.

## Parts

A section's `part` names the part it belongs to. Sections of one part are consecutive, and the lesson page
gives each part one numbered heading ("Part 2 of 7"). Lessons without parts render as before.

**HLD case study (7 parts)**

1. **Frame the problem:** what it does (one-liner), what we leave out, requirements, and an assumptions
   table (question to ask, our assumption, why it matters).
2. **Contracts and data:** the API, the data model, estimates in round numbers.
3. **First working design:** one section per functional requirement, until all are met.
4. **Deep dives:** each hard question with a "Your move", an answer ladder, a comparison table when
   choices compete, and an interview trap.
5. **Failure drill:** what breaks, how far it spreads, what the system does.
6. **Final design:** the whole design and a 60-second "Say it like this".
7. **Levels and follow-ups:** a table of what SDE-1, SDE-2 and SDE-3 are expected to show, and the
   follow-up questions interviewers ask.

**LLD case study (8 parts, then levels)**

1. Frame the problem. 2. Invariants first. 3. Entities and responsibilities. 4. Class diagram.
5. Patterns that earn their place, and the ones we skip. 6. Working code (the `implementation` section shows
the Java reference). 7. Run and test. 8. Concurrency and failure. Then **Levels and follow-ups**, as in HLD.

## Blocks

All optional, on any section, rendered in this order.

| Field | Shown as | Write it as |
|---|---|---|
| `oneLiner` | The one-liner | What it is and why it matters, in one or two sentences |
| `notInScope` | Not in scope | Short list of what this design deliberately leaves out |
| `yourMove` | Your move, then Our take on request | A question that makes the learner think before reading on, and our answer |
| `ladder` | Answer ladder | The same question answered at SDE1, SDE2 and SDE3, each with `breaks`: where that answer stops being enough |
| `trap` | Interview trap | The specific way candidates slip, and the correct alternative |
| `inProduction` | In production | Only facts that can be checked: name the standard, document or public service |
| `sayIt` | Say it like this | One or two sentences a learner can say out loud in the interview |
| `breakIt` | Break it yourself | Practice exercise ids (`ch1`, `drill:…`, `lab:…`) that recreate the failure in code |

## Figures and full approaches

- `figures`: any number of Mermaid diagrams on a section (flowchart, sequenceDiagram, erDiagram,
  stateDiagram-v2, classDiagram; no `%%{` directives). They are numbered "Fig. N" through the lesson and
  drawn as the reader scrolls to them. Ids are unique within a lesson.
- A ladder rung can be a full approach: `title`, the lead `answer`, `detail` paragraphs and its own
  `figure`, then `breaks`.

## The depth bar for a case study

The URL shortener is the reference. Before a case study ships:

- about 8,000 words or more of explanation, not counting code;
- a figure wherever a reader would otherwise have to imagine one: the two paths, each requirement, every
  approach that is easier to see than to read, the failure drill and the final design (the reference has 20);
- every deep dive answered three ways (SDE-1, SDE-2, SDE-3), each with what breaks;
- numbers shown with their working, including the ones that decide the design;
- a narrated failure, second by second;
- 10 or more sources that a reader can open and check.

Write one idea per paragraph, start from a concrete scenario, show the arithmetic, and cut filler words.
Read it aloud: if a paragraph sounds like a checklist, it is not explaining yet.

## Rules

- Original wording only. Prompts, examples and explanations are written for Archmotive.
- Numbers are round and stated as assumptions. Show the arithmetic once.
- "In production" never invents a company practice. If a claim cannot be sourced, leave it out.
- Every "Break it yourself" id must exist in the practice registry (the content repository's
  `tests/premium.test.ts` checks it).
- New case studies are Premium by default (`"access": "premium"`); their section titles are public in the
  catalog as the locked lesson's outline, and their text is not.
