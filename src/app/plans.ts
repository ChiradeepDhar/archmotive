// Premium passes and what they include. One-time payments with no auto-renewal (practice and
// Premium roadmap). Payments (stage 4) will read the live prices from the database; until then these
// are the published prices, shown on the Premium page and wherever Premium is offered.

export interface Plan {
  id: "month" | "quarter" | "year";
  title: string;
  months: number;
  rupees: number;
}

export const PLANS: Plan[] = [
  { id: "month", title: "1 month", months: 1, rupees: 499 },
  { id: "quarter", title: "3 months", months: 3, rupees: 899 },
  { id: "year", title: "12 months", months: 12, rupees: 2999 },
];

export const PREMIUM_INCLUDES = [
  "Every chapter, drill and repository lab, with new problems every month",
  "Premium Academy case studies, as they are released",
  "Step-by-step solutions and editorials for every problem",
  "The AI coach on every problem",
];

export const inr = (rupees: number) => `₹${rupees.toLocaleString("en-IN")}`;

/** Price per month, rounded to the rupee. */
export const perMonth = (p: Plan) => Math.round(p.rupees / p.months);

/** Saving against paying monthly for the same period, in whole percent. */
export const saving = (p: Plan) => Math.round((1 - p.rupees / (PLANS[0].rupees * p.months)) * 100);

export const LOWEST = Math.min(...PLANS.map(perMonth));

/** Checkout opens with payments (stage 4); until then the Premium page offers a notification instead. */
export const PAYMENTS_LIVE = false;
