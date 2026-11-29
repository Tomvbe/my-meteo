import { API_BASE, CATALOG_CACHE_MS, HISTORY_HOURS } from './config.js';

const CATALOG_KEY = 'my-meteo:catalog';
const DB_NAME = 'my-meteo';
const DB_VERSION = 1;
const HOUR_MS = 60 * 60 * 1000;
const SLOT_MS = 5 * 60 * 1000;
const OVERLAP_MS = 2 * SLOT_MS;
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

// Returns the readings of one station for the last `hours`. Missing data is fetched from
// the API and stored in IndexedDB, so only the uncovered part is requested on later calls.
export async function fetchStationReadings(id, hours) {
  const to = Date.now();
  const from = to - hours * HOUR_MS;

  let db;
  try {
    db = await openDb();
  } catch {
    // IndexedDB unavailable: fetch the window directly without storing it.
    const points = await fetchWindow(id, floorSlot(from), floorSlot(to));
    return points.filter((p) => Date.parse(p.timestamp) >= from);
  }

  await syncOnce(db, id);
  return readWindow(db, id, floorSlot(from), to);
}

// Decides which API window is missing for a station. Returns null when coverage is up to date.
// A gap longer than HISTORY_HOURS is not backfilled: coverage restarts at the last HISTORY_HOURS.
export function planFetch(coverage, end) {
  if (coverage && coverage.coveredTo >= end) return null;

  const historyStart = end - HISTORY_HOURS * HOUR_MS;
  if (!coverage || coverage.coveredTo < historyStart) {
    return { from: historyStart, coveredFrom: historyStart };
  }
  return { from: coverage.coveredTo - OVERLAP_MS, coveredFrom: coverage.coveredFrom };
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
  const end = floorSlot(Date.now());
  const coverage = await readCoverage(db, id);
  const plan = planFetch(coverage, end);
  if (!plan) return;

  const points = await fetchWindow(id, plan.from, end);
  await writeSync(db, points, { stationId: id, coveredFrom: plan.coveredFrom, coveredTo: end });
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
