import { API_BASE } from './config.js';

// Returns every station with its coordinates and latest observation.
export async function fetchStationCatalog() {
  const response = await fetch(`${API_BASE}/v2/observation`);
  if (!response.ok) throw new Error(`Stationlijst: HTTP ${response.status}`);
  const { features } = await response.json();
  return features.map((feature) => {
    const [lon, lat] = feature.geometry.coordinates;
    return { id: feature.id, name: feature.properties.name, lat, lon };
  });
}

export async function fetchGraph(id, start, end) {
  const query = `start=${encodeURIComponent(start.toISOString())}&end=${encodeURIComponent(end.toISOString())}`;
  const response = await fetch(`${API_BASE}/v1/site/${id}/graph?${query}`);
  if (!response.ok) throw new Error(`Meetreeks station ${id}: HTTP ${response.status}`);
  return response.json();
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
