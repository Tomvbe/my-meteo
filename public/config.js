export const API_BASE = 'https://wow.meteo.be/api';

// Opties voor het aantal dichtstbijzijnde stations dat per adres wordt gebruikt.
export const STATION_COUNTS = [1, 3, 5, 10];
export const DEFAULT_STATION_COUNT = 3;

export const DEFAULT_ADDRESS = 'Leefdaal 3061, België';

// Centrum van Leefdaal, gebruikt als fallback wanneer geocoding faalt.
export const DEFAULT_HOME = { lat: 50.8473, lon: 4.5912 };

export const RANGES = [
  { hours: 1, label: 'Uur' },
  { hours: 24, label: 'Dag' },
  { hours: 24 * 7, label: 'Week' },
  { hours: 24 * 28, label: 'Maand' },
];
export const DEFAULT_RANGE_HOURS = 24;

// Meetdata wordt altijd voor de maximale terugkijkperiode opgehaald en lokaal ingekort.
export const HISTORY_HOURS = 24 * 28;
// Een API-aanvraag haalt nooit meer dan deze periode op.
export const MAX_REQUEST_HOURS = 24 * 28;
export const CATALOG_CACHE_MS = 24 * 60 * 60 * 1000;
