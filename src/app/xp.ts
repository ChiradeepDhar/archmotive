// Shared by progress calculation and sync merging without loading mission content.
export const XP_RULES = [
  { id: "chapter", label: "Complete a chapter", xp: 100 },
  { id: "drill", label: "Complete a daily drill", xp: 40 },
  { id: "fix", label: "First fix in a mission: a failing check now passes", xp: 10 },
  { id: "robust", label: "Pass a chapter under five seed variations", xp: 25 },
  { id: "lab", label: "Fix a repository lab incident", xp: 150 },
  { id: "kata", label: "Pass every visible scenario of a kata (practice)", xp: 20 },
] as const;

/** The milestone that marks an exercise whose solution was opened before it was solved. Keys are exercise ids: "ch3", "drill:party-limits". */
export const revealKey = (exerciseId: string) => `reveal:${exerciseId}`;

/** Whether this exercise awards no points because its solution was opened before it was solved. */
export const forfeited = (p: { milestones: Record<string, number> }, exerciseId: string) => p.milestones[revealKey(exerciseId)] !== undefined;
