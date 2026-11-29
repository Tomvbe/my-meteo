import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planFetch } from '../public/api.js';

const HOUR = 60 * 60 * 1000;
const end = Date.parse('2026-11-29T10:30:00Z');

test('planFetch returns null when coverage already reaches the current slot', () => {
  assert.equal(planFetch({ coveredFrom: end - 7 * 24 * HOUR, coveredTo: end }, end), null);
});

test('planFetch fetches the full history when nothing is stored', () => {
  assert.deepEqual(planFetch(undefined, end), { from: end - 7 * 24 * HOUR, coveredFrom: end - 7 * 24 * HOUR });
});

test('planFetch only fetches the missing tail with a small overlap', () => {
  const coverage = { coveredFrom: end - 7 * 24 * HOUR, coveredTo: end - 4 * HOUR };

  assert.deepEqual(planFetch(coverage, end), {
    from: end - 4 * HOUR - 10 * 60 * 1000,
    coveredFrom: coverage.coveredFrom,
  });
});

test('planFetch restarts coverage after a gap longer than the history window', () => {
  const coverage = { coveredFrom: end - 30 * 24 * HOUR, coveredTo: end - 8 * 24 * HOUR };

  assert.deepEqual(planFetch(coverage, end), { from: end - 7 * 24 * HOUR, coveredFrom: end - 7 * 24 * HOUR });
});
