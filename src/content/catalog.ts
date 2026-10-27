// Public display metadata. Keep this module independent of scenarios and learner code.
export const TRACK = {
  id: "booking",
  title: "The Booking Service That Keeps Growing",
  company: "Tidewater Tours",
  summary: "One small booking service, six production situations. Each chapter continues from the code you wrote in the last one.",
};

export const CHAPTER_CATALOG = [
  { number: 1, id: "ch1", title: "First launch", focus: "Invariants, validation and state transitions", minutes: 15 },
  { number: 2, id: "ch2", title: "Duplicate delivery", focus: "Idempotency and duplicate side effects", minutes: 15 },
  { number: 3, id: "ch3", title: "Events out of order", focus: "Ordering, state-machine correctness and reconciliation", minutes: 20 },
  { number: 4, id: "ch4", title: "Partial failure", focus: "Recovery, retry safety and compensating behaviour", minutes: 20 },
  { number: 5, id: "ch5", title: "Stale information", focus: "Cache invalidation and consistency", minutes: 20 },
  { number: 6, id: "ch6", title: "Product evolution", focus: "Backward compatibility and migration strategy", minutes: 25 },
] as const;

// Validated against the registry by tests/content/landing.test.ts.
export const DAILY_DRILL_COUNT = 15;
