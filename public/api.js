import { API_BASE, CATALOG_CACHE_MS, HISTORY_HOURS, MAX_REQUEST_HOURS } from './config.js';

const CATALOG_KEY = 'my-meteo:catalog';
const DB_NAME = 'my-meteo';
const DB_VERSION = 1;
const HOUR_MS = 60 * 60 * 1000;
const SLOT_MS = 5 * 60 * 1000;
const OVERLAP_MS = 2 * SLOT_MS;
const HISTORY_MS = HISTORY_HOURS * HOUR_MS;
const MAX_REQUEST_MS = MAX_REQUEST_HOURS * HOUR_MS;
const pendingSyncs = new Map();
let dbPromise = null;

// Returns every station with its coordinates. Cached in localStorage for CATALOG_CACHE_MS.
export async function fetchStationCatalog() {
  const cached = readCatalogCache();
  if (cached) return cached;

  const response = await fetch(`${API_BASE}/v2/observation`);
  if (!response.ok) throw new Error(`Stationlijst: HTTP ${response.status}`);
  const { features } = await response.json();
  const catalog = features.map((feature) => {
    const [lon, lat] = feature.geometry.coordinates;
    return { id: feature.id, name: feature.properties.name, lat, lon };
  });
  writeCatalogCache(catalog);
  return catalog;
}

function readCatalogCache() {
  try {
    const { savedAt, data } = JSON.parse(localStorage.getItem(CATALOG_KEY));
    return Date.now() - savedAt < CATALOG_CACHE_MS ? data : null;
  } catch {
    return null;
  }
}

function writeCatalogCache(data) {
  try {
    localStorage.setItem(CATALOG_KEY, JSON.stringify({ savedAt: Date.now(), data }));
  } catch {
    // Storage full or disabled: the catalog is simply fetched again next time.
  }
}

// Returns the readings of one station for the last HISTORY_HOURS. Missing data is fetched from
// the API in chunks of at most MAX_REQUEST_HOURS and stored in IndexedDB, so only the uncovered
// part is requested on later calls.
export async function fetchStationReadings(id) {
  const to = floorSlot(Date.now());
  const from = to - HISTORY_MS;

  let db;
  try {
    db = await openDb();
  } catch {
    // IndexedDB unavailable: fetch the history directly without storing it.
    return fetchWindows(id, splitWindow(from, to));
  }

  await syncOnce(db, id);
  return readWindow(db, id, from, Date.now());
}

// Splits a period into consecutive windows of at most MAX_REQUEST_HOURS.
export function splitWindow(from, to) {
  const windows = [];
  for (let start = from; start < to; start += MAX_REQUEST_MS) {
    windows.push({ from: start, to: Math.min(start + MAX_REQUEST_MS, to) });
  }
  return windows;
}

// Decides which API windows are missing for a station over [from, to]. Returns null when
// coverage is up to date. Coverage is one contiguous interval: a window that does not
// overlap it restarts coverage, so no gap is ever recorded as covered.
export function planFetch(coverage, from, to) {
  if (!coverage || coverage.coveredTo < from || coverage.coveredFrom > from) {
    return { windows: splitWindow(from, to), coverage: { coveredFrom: from, coveredTo: to } };
  }
  if (coverage.coveredTo >= to) return null;

  return {
    windows: splitWindow(coverage.coveredTo - OVERLAP_MS, to),
    coverage: { coveredFrom: coverage.coveredFrom, coveredTo: to },
  };
}

function floorSlot(ms) {
  return Math.floor(ms / SLOT_MS) * SLOT_MS;
}

function syncOnce(db, id) {
  if (!pendingSyncs.has(id)) {
    pendingSyncs.set(id, syncStation(db, id).finally(() => pendingSyncs.delete(id)));
  }
  return pendingSyncs.get(id);
}

async function syncStation(db, id) {
  const to = floorSlot(Date.now());
  const from = to - HISTORY_MS;
  const coverage = await readCoverage(db, id);
  const plan = planFetch(coverage, from, to);
  if (!plan) return;

  const points = await fetchWindows(id, plan.windows);
  await writeSync(db, points, { stationId: id, ...plan.coverage });
}

async function fetchWindows(id, windows) {
  const results = await Promise.all(windows.map((w) => fetchWindow(id, w.from, w.to)));
  return results.flat();
}

async function fetchWindow(id, from, to) {
  const query = `start=${encodeURIComponent(new Date(from).toISOString())}&end=${encodeURIComponent(new Date(to).toISOString())}`;
  const response = await fetch(`${API_BASE}/v1/site/${id}/graph?${query}`);
  if (!response.ok) throw new Error(`Meetreeks station ${id}: HTTP ${response.status}`);
  return response.json();
}

function openDb() {
  dbPromise ??= new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, DB_VERSION);
    open.onupgradeneeded = () => {
      open.result.createObjectStore('readings', { keyPath: ['stationId', 'time'] });
      open.result.createObjectStore('coverage', { keyPath: 'stationId' });
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  return dbPromise;
}

function toPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function readCoverage(db, id) {
  const tx = db.transaction('coverage', 'readonly');
  return toPromise(tx.objectStore('coverage').get(id));
}

function readWindow(db, id, from, to) {
  const tx = db.transaction('readings', 'readonly');
  const range = IDBKeyRange.bound([id, from], [id, to]);
  return toPromise(tx.objectStore('readings').getAll(range)).then((rows) =>
    rows.map(({ timestamp, primary }) => ({ timestamp, primary })),
  );
}

// Writes readings and the new coverage in one transaction, so a failure leaves coverage unchanged.
async function writeSync(db, points, coverage) {
  const tx = db.transaction(['readings', 'coverage'], 'readwrite');
  const readings = tx.objectStore('readings');
  for (const { timestamp, primary } of points) {
    readings.put({ stationId: coverage.stationId, time: Date.parse(timestamp), timestamp, primary });
  }
  tx.objectStore('coverage').put(coverage);
  await transactionDone(tx);
}

// Returns { lat, lon, displayName } or null when the address is not found.
export async function geocode(address) {
  const query = new URLSearchParams({ format: 'json', limit: '1', countrycodes: 'be', q: address });
  const response = await fetch(`https://nominatim.openstreetmap.org/search?${query}`);
  if (!response.ok) throw new Error(`Geocoding: HTTP ${response.status}`);
  const [hit] = await response.json();
  if (!hit) return null;
  return { lat: Number(hit.lat), lon: Number(hit.lon), displayName: hit.display_name };
}
