export const METRICS = {
  temperature: { key: 'dt', label: 'Temperatuur', unit: '°C' },
  windSpeed: { key: 'dws', label: 'Windsnelheid', unit: 'km/u' },
  windDirection: { key: 'dwd', label: 'Windrichting', unit: '°', circular: true },
  rainRate: { key: 'drr', label: 'Regenintensiteit', unit: 'mm/u' },
  rainAccumulated: { key: 'dra', label: 'Neerslag', unit: 'mm' },
  pressure: { key: 'dm', label: 'Luchtdruk', unit: 'hPa' },
  humidity: { key: 'dh', label: 'Luchtvochtigheid', unit: '%' },
  solarRadiation: { key: 'dsr', label: 'Zonnestraling', unit: 'W/m²' },
};

const EARTH_RADIUS_KM = 6371;
const MIN_DISTANCE_KM = 0.1;

const toRadians = (degrees) => (degrees * Math.PI) / 180;

export function haversineKm(a, b) {
  const dLat = toRadians(b.lat - a.lat);
  const dLon = toRadians(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a.lat)) * Math.cos(toRadians(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

export function nearestStations(home, catalog, count) {
  return catalog
    .map((station) => ({ station, distanceKm: haversineKm(home, station) }))
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, count)
    .map(({ station }) => station);
}

// Returns, per station, its distance to home and its normalized weight (sum = 1).
export function computeWeights(home, stations) {
  const raw = stations.map((station) => {
    const distanceKm = haversineKm(home, station);
    return { id: station.id, name: station.name, distanceKm, raw: 1 / Math.max(distanceKm, MIN_DISTANCE_KM) ** 2 };
  });
  const total = raw.reduce((sum, s) => sum + s.raw, 0);
  return raw
    .map(({ id, name, distanceKm, raw: r }) => ({ id, name, distanceKm, weight: r / total }))
    .sort((a, b) => a.distanceKm - b.distanceKm);
}

const normalizeDegrees = (degrees) => ((degrees % 360) + 360) % 360;

const COMPASS_POINTS = ['N', 'NNO', 'NO', 'ONO', 'O', 'OZO', 'ZO', 'ZZO', 'Z', 'ZZW', 'ZW', 'WZW', 'W', 'WNW', 'NW', 'NNW'];

// Maps degrees to the nearest of the 16 Dutch compass points (N, NNO, NO, …).
export function compassPoint(degrees) {
  return COMPASS_POINTS[Math.round(normalizeDegrees(degrees) / 22.5) % COMPASS_POINTS.length];
}

// Returns the lowest and highest numeric value of a metric in a station's readings, or null.
export function rangeStats(points, metric) {
  let min = null;
  let max = null;
  for (const point of points) {
    const value = point.primary?.[metric.key];
    if (typeof value !== 'number' || Number.isNaN(value)) continue;
    min = min === null ? value : Math.min(min, value);
    max = max === null ? value : Math.max(max, value);
  }
  return min === null ? null : { min, max };
}

// Returns the average of a series' values over the period (circular for wind direction), or null when empty.
export function seriesAverage(series, metric) {
  if (series.length === 0) return null;
  if (metric.circular) {
    const sin = series.reduce((sum, { value }) => sum + Math.sin(toRadians(value)), 0);
    const cos = series.reduce((sum, { value }) => sum + Math.cos(toRadians(value)), 0);
    return normalizeDegrees((Math.atan2(sin, cos) * 180) / Math.PI);
  }
  return series.reduce((sum, { value }) => sum + value, 0) / series.length;
}

// readings: { [stationId]: [{ timestamp, primary: { dt, dws, ... } }] }
// weights:  { [stationId]: weight }
// Returns [{ time (ms), value }] sorted by time. Stations without a value at a
// timestamp drop out of that timestamp's average.
export function weightedSeries(readings, weights, metric) {
  const byTime = new Map();

  for (const [stationId, points] of Object.entries(readings)) {
    const weight = weights[stationId];
    if (!weight) continue;

    for (const point of points) {
      const value = point.primary?.[metric.key];
      if (typeof value !== 'number' || Number.isNaN(value)) continue;

      const time = Date.parse(point.timestamp);
      const acc = byTime.get(time) ?? { weightSum: 0, valueSum: 0, sinSum: 0, cosSum: 0 };
      acc.weightSum += weight;
      if (metric.circular) {
        const radians = toRadians(value);
        acc.sinSum += weight * Math.sin(radians);
        acc.cosSum += weight * Math.cos(radians);
      } else {
        acc.valueSum += weight * value;
      }
      byTime.set(time, acc);
    }
  }

  return [...byTime.entries()]
    .sort(([a], [b]) => a - b)
    .map(([time, acc]) => ({
      time,
      value: metric.circular
        ? normalizeDegrees((Math.atan2(acc.sinSum, acc.cosSum) * 180) / Math.PI)
        : acc.valueSum / acc.weightSum,
    }));
}
