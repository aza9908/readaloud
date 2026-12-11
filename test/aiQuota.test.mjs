// Daily AI quota logic used by the Cloud Functions (functions/aiQuotaLogic.js).
import assert from "node:assert/strict";
import { nextCount, refundedCount, utcDay } from "../functions/aiQuotaLogic.js";

assert.equal(utcDay(new Date(Date.UTC(2026, 0, 5, 23, 59))), "2026-01-05");

// First call of the day starts at 1, even if yesterday was at the limit.
assert.deepEqual(nextCount(undefined, "2026-01-05", 3), { ok: true, used: 1 });
assert.deepEqual(nextCount({ day: "2026-01-04", count: 3 }, "2026-01-05", 3), { ok: true, used: 1 });

// Counts up to the limit, then refuses.
assert.deepEqual(nextCount({ day: "2026-01-05", count: 2 }, "2026-01-05", 3), { ok: true, used: 3 });
assert.deepEqual(nextCount({ day: "2026-01-05", count: 3 }, "2026-01-05", 3), { ok: false, used: 3 });

// Refund never goes below zero and never touches another day.
assert.equal(refundedCount({ day: "2026-01-05", count: 2 }, "2026-01-05"), 1);
assert.equal(refundedCount({ day: "2026-01-05", count: 0 }, "2026-01-05"), 0);
assert.equal(refundedCount({ day: "2026-01-04", count: 2 }, "2026-01-05"), null);
assert.equal(refundedCount(undefined, "2026-01-05"), null);

console.log("aiQuota: ok");
