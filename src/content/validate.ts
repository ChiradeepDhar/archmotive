// Structural validation for scenario definitions. Runs in tests and in the authoring docs workflow.
import { HANDLER_FILES } from "@/engine/contract";
import { buildScenario, type ScenarioDef } from "@/engine/scenario";
import type { HandlerName } from "@/engine/types";
import { CHAPTERS } from "./booking/chapters";
import type { Mission } from "./types";

/** Handlers a learner's project has after completing each chapter. */
export function handlersThroughChapter(n: number): HandlerName[] {
  const set = new Set<HandlerName>();
  for (const ch of CHAPTERS.filter((c) => c.number <= n)) ch.scenario.requiredHandlers.forEach((h) => set.add(h));
  return [...set];
}

export function validateScenario(def: ScenarioDef, seeds: number[]): string[] {
  const problems: string[] = [];
  if (!/^[a-z0-9.-]+$/.test(def.id)) problems.push(`${def.id}: id must be lowercase letters, digits, dots or dashes.`);
  if (!Number.isInteger(def.version) || def.version < 1) problems.push(`${def.id}: version must be a positive integer.`);
  if (!def.checks.length) problems.push(`${def.id}: needs at least one check.`);
  if (!def.covers.length) problems.push(`${def.id}: list what the scenario covers.`);
  const checkIds = new Set<string>();
  for (const c of def.checks) {
    if (checkIds.has(c.id)) problems.push(`${def.id}: duplicate check id ${c.id}.`);
    checkIds.add(c.id);
    if (!c.title || !c.rule) problems.push(`${def.id}/${c.id}: title and rule are required.`);
    if (!c.concepts.length) problems.push(`${def.id}/${c.id}: tag at least one concept.`);
    if (!c.explanation.why || !c.explanation.investigate.length) problems.push(`${def.id}/${c.id}: explanation needs why and investigation steps.`);
  }
  for (const h of def.requiredHandlers) if (!(h in HANDLER_FILES)) problems.push(`${def.id}: unknown handler ${h}.`);
  for (const seed of seeds) {
    const b = buildScenario(def, seed);
    const ids = new Set<string>();
    for (const s of b.steps) {
      if (ids.has(s.id)) problems.push(`${def.id} seed ${seed}: duplicate step id ${s.id}.`);
      ids.add(s.id);
      if (s.kind !== "advance" && !def.requiredHandlers.includes(s.handler)) {
        problems.push(`${def.id} seed ${seed}: step ${s.id} calls ${s.handler}, which is not in requiredHandlers.`);
      }
      if (!s.label) problems.push(`${def.id} seed ${seed}: step ${s.id} needs a label.`);
    }
    for (const f of b.faults) if (!ids.has(f.stepId)) problems.push(`${def.id} seed ${seed}: fault targets missing step ${f.stepId}.`);
    if (b.steps.length > 300) problems.push(`${def.id} seed ${seed}: more than 300 steps.`);
    if (JSON.stringify(b) !== JSON.stringify(buildScenario(def, seed))) problems.push(`${def.id} seed ${seed}: fixture generation is not deterministic.`);
  }
  return problems;
}

export function validateMission(m: Mission): string[] {
  const problems = validateScenario(m.scenario, [1, 2, 3]);
  if (!m.requirements.length) problems.push(`${m.id}: requirements are required.`);
  if (!m.hints.length) problems.push(`${m.id}: at least one hint is required.`);
  if (m.minutes < 5 || m.minutes > 30) problems.push(`${m.id}: estimate should be between 5 and 30 minutes.`);
  if (m.kind === "drill") {
    const available = handlersThroughChapter(m.prerequisite);
    const missing = m.scenario.requiredHandlers.filter((h) => !available.includes(h));
    if (missing.length) problems.push(`${m.id}: needs ${missing.join(", ")}, which learners only meet after chapter ${m.prerequisite}.`);
    for (const h of m.scenario.requiredHandlers) {
      if (!(HANDLER_FILES[h] in m.starter)) problems.push(`${m.id}: starter lacks ${HANDLER_FILES[h]}.`);
    }
  }
  return problems;
}
