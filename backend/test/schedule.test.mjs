import test from "node:test";
import assert from "node:assert/strict";
import { computeNextRun } from "../src/services/schedule.mjs";

test("computeNextRun returns same day future time", () => {
  const now = new Date("2026-05-05T08:00:00");
  const next = computeNextRun("09:30", now);
  assert.equal(next.getDate(), 5);
  assert.equal(next.getHours(), 9);
  assert.equal(next.getMinutes(), 30);
});

test("computeNextRun rolls to next day when time has passed", () => {
  const now = new Date("2026-05-05T10:00:00");
  const next = computeNextRun("09:30", now);
  assert.equal(next.getDate(), 6);
  assert.equal(next.getHours(), 9);
  assert.equal(next.getMinutes(), 30);
});
