// Shared by progress calculation and sync merging without loading mission content.
export const XP_RULES = [
  { id: "chapter", label: "Complete a chapter", xp: 100 },
  { id: "drill", label: "Complete a daily drill", xp: 40 },
  { id: "fix", label: "First fix in a mission: a failing check now passes", xp: 10 },
  { id: "robust", label: "Pass a chapter under five seed variations", xp: 25 },
] as const;
