import { test } from 'node:test';
import assert from 'node:assert/strict';
import { METRICS, computeWeights, compassPoint, haversineKm, nearestStations, rangeStats, seriesAverage, weightedSeries, movingAverage } from '../public/weather.js';

const leefdaal = { lat: 50.8473, lon: 4.5912 };
const near = { id: 'near', name: 'Near', lat: 50.85, lon: 4.59 };
const far = { id: 'far', name: 'Far', lat: 50.9, lon: 4.7 };

test('haversineKm returns roughly 1 degree of latitude as 111 km', () => {
  const distance = haversineKm({ lat: 50, lon: 4 }, { lat: 51, lon: 4 });
  assert.ok(Math.abs(distance - 111.2) < 0.2, `got ${distance}`);
});

test('computeWeights gives closer stations a higher weight and sums to 1', () => {
  const weights = computeWeights(leefdaal, [far, near]);

  assert.equal(weights[0].id, 'near');
  assert.ok(weights[0].weight > weights[1].weight);
  assert.ok(Math.abs(weights.reduce((sum, w) => sum + w.weight, 0) - 1) < 1e-9);
});

test('computeWeights does not divide by zero for a station at the home location', () => {
  const weights = computeWeights(leefdaal, [{ id: 'home', name: 'Home', ...leefdaal }, far]);

  assert.ok(Number.isFinite(weights[0].weight));
  assert.ok(weights[0].weight > 0.99);
});

test('weightedSeries averages over stations present at each timestamp only', () => {
  const readings = {
    a: [
      { timestamp: '2026-11-27T10:00:00+00:00', primary: { dt: 10 } },
      { timestamp: '2026-11-27T10:05:00+00:00', primary: { dt: 12 } },
    ],
    b: [{ timestamp: '2026-11-27T10:00:00+00:00', primary: { dt: 20 } }],
  };
  const weights = { a: 0.75, b: 0.25 };

  const series = weightedSeries(readings, weights, METRICS.temperature);

  assert.equal(series.length, 2);
  assert.ok(Math.abs(series[0].value - 12.5) < 1e-9);
  assert.equal(series[1].value, 12);
});

test('weightedSeries skips null values', () => {
  const readings = {
    a: [{ timestamp: '2026-11-27T10:00:00+00:00', primary: { dt: null } }],
    b: [{ timestamp: '2026-11-27T10:00:00+00:00', primary: { dt: 7 } }],
  };

  const series = weightedSeries(readings, { a: 0.5, b: 0.5 }, METRICS.temperature);

  assert.equal(series[0].value, 7);
});

test('rangeStats returns the lowest and highest numeric value, skipping nulls', () => {
  const points = [
    { timestamp: '2026-11-27T10:00:00+00:00', primary: { dt: 5 } },
    { timestamp: '2026-11-27T10:05:00+00:00', primary: { dt: null } },
    { timestamp: '2026-11-27T10:10:00+00:00', primary: { dt: -2 } },
    { timestamp: '2026-11-27T10:15:00+00:00', primary: { dt: 9 } },
  ];

  assert.deepEqual(rangeStats(points, METRICS.temperature), { min: -2, max: 9 });
  assert.equal(rangeStats([], METRICS.temperature), null);
});

test('compassPoint maps degrees to Dutch compass points', () => {
  assert.equal(compassPoint(0), 'N');
  assert.equal(compassPoint(350), 'N');
  assert.equal(compassPoint(45), 'NO');
  assert.equal(compassPoint(100), 'O');
  assert.equal(compassPoint(185), 'Z');
  assert.equal(compassPoint(-90), 'W');
});

test('weightedSeries averages wind direction circularly across 0°', () => {
  const readings = {
    a: [{ timestamp: '2026-11-27T10:00:00+00:00', primary: { dwd: 350 } }],
    b: [{ timestamp: '2026-11-27T10:00:00+00:00', primary: { dwd: 10 } }],
  };

  const [{ value }] = weightedSeries(readings, { a: 0.5, b: 0.5 }, METRICS.windDirection);

  assert.ok(Math.min(value, 360 - value) < 1e-6, `got ${value}`);
});

test('nearestStations returns the requested count sorted by distance', () => {
  const catalog = [far, near, { id: 'mid', name: 'Mid', lat: 50.86, lon: 4.6 }];

  const selected = nearestStations(leefdaal, catalog, 2);

  assert.deepEqual(selected.map((s) => s.id), ['near', 'mid']);
});

test('seriesAverage averages the values over the period', () => {
  const series = [...Array(12).fill(0), ...Array(12).fill(10)].map((value, i) => ({ time: i, value }));
  assert.equal(seriesAverage(series, METRICS.temperature), 5);
});

test('seriesAverage averages wind direction circularly across 0°', () => {
  const average = seriesAverage([{ value: 350 }, { value: 10 }], METRICS.windDirection);
  assert.ok(Math.abs(((average + 180) % 360) - 180) < 1e-9, `got ${average}`);
});

test('seriesAverage returns null for an empty series', () => {
  assert.equal(seriesAverage([], METRICS.temperature), null);
});

test('movingAverage averages the trailing window and stays null until it is full', () => {
  const minute = 60 * 1000;
  const series = Array.from({ length: 10 }, (_, i) => ({ time: i * minute, value: i * 10 }));
  const result = movingAverage(series, 4 * minute, METRICS.temperature);

  assert.equal(result[3].value, null);
  assert.equal(result[4].value, 25);
  assert.equal(result[9].value, 75);
});

test('movingAverage averages wind direction circularly across 0°', () => {
  const minute = 60 * 1000;
  const series = [
    { time: -2 * minute, value: 0 },
    { time: -minute, value: 350 },
    { time: 0, value: 10 },
  ];
  const average = movingAverage(series, 2 * minute, METRICS.windDirection)[2].value;

  assert.ok(Math.abs(((average + 180) % 360) - 180) < 1e-9, `got ${average}`);
});
