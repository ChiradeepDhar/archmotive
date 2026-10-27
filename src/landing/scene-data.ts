export type IncidentPhase = 0 | 1 | 2;

// A deliberately short excerpt, validated against chapter 1's actual runner output.
// The homepage never runs learner code or writes learning records.
export const INCIDENT_PREVIEW = {
  scenarioId: "booking.ch1",
  version: 1,
  seed: 1,
  capacity: 4,
  requests: [
    { stepId: "a1", customer: "Amara", seats: 2 },
    { stepId: "b1", customer: "Bo", seats: 2 },
    { stepId: "c1", customer: "Chidi", seats: 1 },
  ],
  starterAccepted: 5,
  correctedAccepted: 4,
  correctedError: "SOLD_OUT",
} as const;

export const STORY_PHASES = [
  { id: "story-run", label: "Run", title: "The happy path.", detail: "Two requests. Four seats. Everything looks good.", accepted: 4, status: "At capacity", tone: "neutral" },
  { id: "story-evidence", label: "Evidence", title: "One request changes everything.", detail: "Chidi requests one more seat. The starting code accepts it.", accepted: INCIDENT_PREVIEW.starterAccepted, status: "Capacity exceeded", tone: "bad" },
  { id: "story-replay", label: "Replay", title: "Same request. Better decision.", detail: "The corrected service rejects the request before writing a reservation.", accepted: INCIDENT_PREVIEW.correctedAccepted, status: "Request rejected safely", tone: "ok" },
] as const;
