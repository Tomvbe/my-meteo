export const API_BASE = 'https://wow.meteo.be/api';

// Opties voor het aantal dichtstbijzijnde stations dat per adres wordt gebruikt.
export const STATION_COUNTS = [1, 3, 5, 10];
export const DEFAULT_STATION_COUNT = 3;

export const DEFAULT_ADDRESS = 'Leefdaal 3061, België';

// Centrum van Leefdaal, gebruikt als fallback wanneer geocoding faalt.
export const DEFAULT_HOME = { lat: 50.8473, lon: 4.5912 };

export const RANGES = [
  { hours: 24, label: 'Laatste 24 u' },
  { hours: 24 * 3, label: 'Laatste 3 dagen' },
  { hours: 24 * 7, label: 'Laatste 7 dagen' },
];

// Meetdata wordt altijd voor de langste periode opgehaald en lokaal ingekort.
export const HISTORY_HOURS = 24 * 7;
export const GRAPH_CACHE_MS = 10 * 60 * 1000;
export const CATALOG_CACHE_MS = 24 * 60 * 60 * 1000;
