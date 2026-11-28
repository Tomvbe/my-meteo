import { API_BASE, CATALOG_CACHE_MS, GRAPH_CACHE_MS, HISTORY_HOURS } from './config.js';

const CATALOG_KEY = 'my-meteo:catalog';
const GRAPH_KEY_PREFIX = 'my-meteo:graph:';
const pendingGraphs = new Map();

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

// Returns the last HISTORY_HOURS of readings for one station. Results are cached in
// localStorage for GRAPH_CACHE_MS (so they survive refreshes); concurrent calls share one
// request; failures are not cached.
export function fetchStationGraph(id) {
  const cached = readGraphCache(id);
  if (cached) return Promise.resolve(cached);
  if (pendingGraphs.has(id)) return pendingGraphs.get(id);

  const end = new Date();
  const start = new Date(end.getTime() - HISTORY_HOURS * 60 * 60 * 1000);
  const query = `start=${encodeURIComponent(start.toISOString())}&end=${encodeURIComponent(end.toISOString())}`;
  const promise = fetch(`${API_BASE}/v1/site/${id}/graph?${query}`)
    .then((response) => {
      if (!response.ok) throw new Error(`Meetreeks station ${id}: HTTP ${response.status}`);
      return response.json();
    })
    .then((data) => {
      writeGraphCache(id, data);
      return data;
    })
    .finally(() => pendingGraphs.delete(id));

  pendingGraphs.set(id, promise);
  return promise;
}

function readGraphCache(id) {
  try {
    const { savedAt, data } = JSON.parse(localStorage.getItem(GRAPH_KEY_PREFIX + id));
    return Date.now() - savedAt < GRAPH_CACHE_MS ? data : null;
  } catch {
    return null;
  }
}

function writeGraphCache(id, data) {
  try {
    localStorage.setItem(GRAPH_KEY_PREFIX + id, JSON.stringify({ savedAt: Date.now(), data }));
  } catch {
    // Quota exceeded or storage disabled: data is fetched again on the next load.
  }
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
