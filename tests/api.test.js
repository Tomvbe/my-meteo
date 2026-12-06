import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planFetch, splitWindow } from '../public/api.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const to = Date.parse('2026-11-29T10:30:00Z');
const from = to - 28 * DAY;

test('splitWindow fetches the full 4-week history in a single request', () => {
  assert.deepEqual(splitWindow(from, to), [{ from, to }]);
});

test('planFetch returns null when coverage already reaches the current slot', () => {
  assert.equal(planFetch({ coveredFrom: from, coveredTo: to }, from, to), null);
});

test('planFetch fetches the full history when nothing is stored', () => {
  assert.deepEqual(planFetch(undefined, from, to), {
    windows: splitWindow(from, to),
    coverage: { coveredFrom: from, coveredTo: to },
  });
});

test('planFetch only fetches the missing tail with a small overlap', () => {
  const coverage = { coveredFrom: from, coveredTo: to - 4 * HOUR };

  assert.deepEqual(planFetch(coverage, from, to), {
    windows: [{ from: to - 4 * HOUR - 10 * 60 * 1000, to }],
    coverage: { coveredFrom: from, coveredTo: to },
  });
});

test('planFetch restarts coverage when stored data ends before the history window', () => {
  const coverage = { coveredFrom: from - 30 * DAY, coveredTo: from - 2 * DAY };

  assert.deepEqual(planFetch(coverage, from, to), {
    windows: splitWindow(from, to),
    coverage: { coveredFrom: from, coveredTo: to },
  });
});
