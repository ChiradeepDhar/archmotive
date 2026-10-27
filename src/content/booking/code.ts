// Source files for the booking track, imported as text. They run only inside the simulator.
import type { ProjectFiles } from "@/engine/types";

import refReservations from "./code/reference/reservations.js?raw";
import refAvailability from "./code/reference/availability.js?raw";
import refCatalog from "./code/reference/catalog.js?raw";
import refCatalogCache from "./code/reference/catalog-cache.js?raw";
import refPayments from "./code/reference/payments.js?raw";

import altReservations from "./code/alternative/reservations.js?raw";
import altAvailability from "./code/alternative/availability.js?raw";
import altCatalog from "./code/alternative/catalog.js?raw";
import altPayments from "./code/alternative/payments.js?raw";

import starterReservations from "./code/starter/reservations.js?raw";
import starterAvailability from "./code/starter/availability.js?raw";
import starterPayments from "./code/starter/payments.js?raw";
import starterCatalog from "./code/starter/catalog.js?raw";

import bugNoValidation from "./code/bugs/no-validation-reservations.js?raw";
import bugCancelKeepsSeats from "./code/bugs/cancel-keeps-seats-availability.js?raw";
import bugDedupeEmailOnly from "./code/bugs/dedupe-email-only-payments.js?raw";
import bugOrderNaive from "./code/bugs/order-naive-payments.js?raw";
import bugNoRefund from "./code/bugs/no-refund-payments.js?raw";
import bugMarkFirst from "./code/bugs/mark-first-payments.js?raw";
import bugRetryDuplicates from "./code/bugs/retry-duplicates-payments.js?raw";
import bugNoCache from "./code/bugs/no-cache-catalog.js?raw";
import bugNoopCatalogCache from "./code/bugs/noop-catalog-cache.js?raw";
import bugV1OnlyPayments from "./code/bugs/v1-only-payments.js?raw";
import bugDropSeats from "./code/bugs/drop-seats-reservations.js?raw";

import drillBaseReservations from "./code/drills/base-reservations.js?raw";
import drillBaseAvailability from "./code/drills/base-availability.js?raw";
import drillBasePayments from "./code/drills/base-payments.js?raw";
import d1Reservations from "./code/drills/d1-reservations.js?raw";
import d2Reservations from "./code/drills/d2-reservations.js?raw";
import d2Availability from "./code/drills/d2-availability.js?raw";
import d3Reservations from "./code/drills/d3-reservations.js?raw";
import d4Payments from "./code/drills/d4-payments.js?raw";
import d5Reservations from "./code/drills/d5-reservations.js?raw";
import d6Payments from "./code/drills/d6-payments.js?raw";
import d7Payments from "./code/drills/d7-payments.js?raw";
import d8Payments from "./code/drills/d8-payments.js?raw";
import d9Payments from "./code/drills/d9-payments.js?raw";
import d10Payments from "./code/drills/d10-payments.js?raw";
import d11Payments from "./code/drills/d11-payments.js?raw";
import d12Reservations from "./code/drills/d12-reservations.js?raw";
import d12Catalog from "./code/drills/d12-catalog.js?raw";
import d13Catalog from "./code/drills/d13-catalog.js?raw";
import d14Reservations from "./code/drills/d14-reservations.js?raw";
import d15Payments from "./code/drills/d15-payments.js?raw";

export const REFERENCE: ProjectFiles = {
  "src/reservations.js": refReservations,
  "src/availability.js": refAvailability,
  "src/catalog.js": refCatalog,
  "src/catalog-cache.js": refCatalogCache,
  "src/payments.js": refPayments,
};

export const ALTERNATIVE: ProjectFiles = {
  "src/reservations.js": altReservations,
  "src/availability.js": altAvailability,
  "src/catalog.js": altCatalog,
  "src/payments.js": altPayments,
};

/** Files a chapter adds to the learner's project when they are absent. Never overwrites. */
export const CHAPTER_NEW_FILES: Record<number, ProjectFiles> = {
  1: { "src/reservations.js": starterReservations, "src/availability.js": starterAvailability },
  2: { "src/payments.js": starterPayments },
  5: { "src/catalog.js": starterCatalog },
};

/** Incorrect implementations used only by content validation: overrides applied on top of REFERENCE. */
export const VARIANTS: Record<string, ProjectFiles> = {
  "ch1-starter": CHAPTER_NEW_FILES[1],
  "no-validation": { "src/reservations.js": bugNoValidation },
  "cancel-keeps-seats": { "src/availability.js": bugCancelKeepsSeats },
  "ch2-starter": CHAPTER_NEW_FILES[2],
  "dedupe-email-only": { "src/payments.js": bugDedupeEmailOnly },
  "order-naive": { "src/payments.js": bugOrderNaive },
  "no-refund": { "src/payments.js": bugNoRefund },
  "mark-first": { "src/payments.js": bugMarkFirst },
  "retry-duplicates": { "src/payments.js": bugRetryDuplicates },
  "ch5-starter": { "src/catalog.js": starterCatalog, "src/catalog-cache.js": bugNoopCatalogCache },
  "no-cache": { "src/catalog.js": bugNoCache },
  "v1-only-payments": { "src/payments.js": bugV1OnlyPayments },
  "drop-seats": { "src/reservations.js": bugDropSeats, "src/reservations-impl.js": refReservations },
};

const drillBase: ProjectFiles = {
  "src/reservations.js": drillBaseReservations,
  "src/availability.js": drillBaseAvailability,
  "src/payments.js": drillBasePayments,
};

const pick = (files: ProjectFiles, keep: string[]): ProjectFiles =>
  Object.fromEntries(Object.entries(files).filter(([k]) => keep.includes(k)));

const RA = ["src/reservations.js", "src/availability.js"];
const RAP = [...RA, "src/payments.js"];

/** Each drill's starting codebase: the Harbour Desk team's service with one planted problem. */
export const DRILL_STARTERS: Record<string, ProjectFiles> = {
  "party-limits": { ...pick(drillBase, RA), "src/reservations.js": d1Reservations },
  "double-cancel": { "src/reservations.js": d2Reservations, "src/availability.js": d2Availability },
  "confirmed-cancel": { ...pick(drillBase, RAP), "src/reservations.js": d3Reservations },
  "webhook-storm": { ...pick(drillBase, RAP), "src/payments.js": d4Payments },
  "reserve-retry": { ...pick(drillBase, RAP), "src/reservations.js": d5Reservations },
  "double-charge": { ...pick(drillBase, RAP), "src/payments.js": d6Payments },
  "stale-failure": { ...pick(drillBase, RAP), "src/payments.js": d7Payments },
  "late-payment": { ...pick(drillBase, RAP), "src/payments.js": d8Payments },
  "early-webhook": { ...pick(drillBase, RAP), "src/payments.js": d9Payments },
  "email-outage": { ...pick(drillBase, RAP), "src/payments.js": d10Payments },
  "ledger-timeout": { ...pick(drillBase, RAP), "src/payments.js": d11Payments },
  "cancel-freshness": { ...pick(drillBase, RA), "src/reservations.js": d12Reservations, "src/catalog.js": d12Catalog },
  "read-budget": { ...pick(drillBase, RA), "src/catalog.js": d13Catalog },
  "mixed-clients": { ...pick(drillBase, RA), "src/reservations.js": d14Reservations },
  "envelope-migration": { ...pick(drillBase, RAP), "src/payments.js": d15Payments },
};
