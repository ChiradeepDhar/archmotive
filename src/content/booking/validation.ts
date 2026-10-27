// Validation manifest: which implementations must pass, and which must fail for which reasons.
// Used by tests/content and documented in docs/SCENARIO_AUTHORING.md.

/** Incorrect variants (see VARIANTS in code.ts) and the checks each must fail, per chapter. */
export const CHAPTER_EXPECTED_FAILURES: Record<number, Record<string, string[]>> = {
  1: {
    "ch1-starter": ["ch1.no-overbooking", "ch1.sold-out", "ch1.party-size", "ch1.availability"],
    "no-validation": ["ch1.party-size"],
    "cancel-keeps-seats": ["ch1.sold-out"],
  },
  2: {
    "ch2-starter": ["ch2.one-email", "ch2.one-ledger"],
    "dedupe-email-only": ["ch2.one-ledger"],
  },
  3: {
    "order-naive": ["ch3.stale-failure", "ch3.final-states", "ch3.refund", "ch3.no-resurrection"],
    "no-refund": ["ch3.refund"],
  },
  4: {
    "mark-first": ["ch4.email-once"],
    "retry-duplicates": ["ch4.ledger-once"],
  },
  5: {
    "ch5-starter": ["ch5.fresh"],
    "no-cache": ["ch5.budget"],
  },
  6: {
    "v1-only-payments": ["ch6.v2-amounts", "ch6.cross-format"],
    "drop-seats": ["ch6.responses"],
  },
};

/** Each drill's starter must fail these checks on every validated seed. */
export const DRILL_EXPECTED_FAILURES: Record<string, string[]> = {
  "party-limits": ["party-limits.responses"],
  "double-cancel": ["double-cancel.no-overbooking"],
  "confirmed-cancel": ["confirmed-cancel.responses", "confirmed-cancel.status"],
  "webhook-storm": ["webhook-storm.email", "webhook-storm.ledger"],
  "reserve-retry": ["reserve-retry.responses", "reserve-retry.status"],
  "double-charge": ["double-charge.refund"],
  "stale-failure": ["stale-failure.emails", "stale-failure.status"],
  "late-payment": ["late-payment.refunds", "late-payment.status"],
  "early-webhook": ["early-webhook.status"],
  "email-outage": ["email-outage.email"],
  "ledger-timeout": ["ledger-timeout.email"],
  "cancel-freshness": ["cancel-freshness.fresh"],
  "read-budget": ["read-budget.budget"],
  "mixed-clients": ["mixed-clients.responses", "mixed-clients.fields"],
  "envelope-migration": ["envelope-migration.email"],
};

/** Seeds every scenario is validated against. Seed 1 is the canonical chapter run. */
export const VALIDATION_SEEDS = [1, 2, 3, 5, 8, 13, 21, 34, 55, 89];
