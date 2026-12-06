import { DEFAULT_ADDRESS, DEFAULT_HOME, DEFAULT_RANGE_HOURS, DEFAULT_STATION_COUNT, HISTORY_HOURS, RANGES, STATION_COUNTS } from './config.js';
import { fetchStationCatalog, fetchStationReadings, geocode } from './api.js';
import { METRICS, compassPoint, computeWeights, haversineKm, movingAverage, nearestStations, rangeStats, seriesAverage, weightedSeries } from './weather.js';

const HOUR_MS = 60 * 60 * 1000;

const els = {
  addressForm: document.querySelector('#address-form'),
  address: document.querySelector('#address'),
  clearAddress: document.querySelector('#clear-address'),
  range: document.querySelector('#range'),
  stationCount: document.querySelector('#station-count'),
  metric: document.querySelector('#metric'),
  status: document.querySelector('#status'),
  home: document.querySelector('#home'),
  periodFrom: document.querySelector('#period-from'),
  periodUntil: document.querySelector('#period-until'),
  resetPeriod: document.querySelector('#reset-period'),
  stationsBody: document.querySelector('#stations tbody'),
  minHeader: document.querySelector('#min-header'),
  maxHeader: document.querySelector('#max-header'),
  chart: document.querySelector('#chart'),
  tooltip: document.querySelector('#tooltip'),
};

const state = {
  home: DEFAULT_HOME,
  homeLabel: null,
  catalog: [],
  stations: [],
  stationCount: DEFAULT_STATION_COUNT,
  range: DEFAULT_RANGE_HOURS,
  offsetHours: 0,
  pan: null,
  metric: 'temperature',
  hidden: new Set(),
  readings: {},
  chart: null,
  axisTimes: [],
  circular: false,
};

const SETTINGS_KEY = 'my-meteo:settings';

const timeFormat = new Intl.DateTimeFormat('nl-BE', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

function setStatus(message, isError = false) {
  els.status.textContent = message;
  els.status.classList.toggle('error', isError);
}

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY));
    if (STATION_COUNTS.includes(saved.stationCount)) state.stationCount = saved.stationCount;
    if (RANGES.some((r) => r.hours === saved.range)) state.range = saved.range;
    if (saved.metric in METRICS) state.metric = saved.metric;
    if (Number.isFinite(saved.home?.lat) && Number.isFinite(saved.home?.lon)) {
      state.home = { lat: saved.home.lat, lon: saved.home.lon };
      state.homeLabel = saved.homeLabel;
    }
    if (Array.isArray(saved.hidden)) state.hidden = new Set(saved.hidden);
  } catch {
    // No or invalid settings: keep the defaults.
  }
}

function saveSettings() {
  try {
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        stationCount: state.stationCount,
        range: state.range,
        metric: state.metric,
        home: { lat: state.home.lat, lon: state.home.lon },
        homeLabel: state.homeLabel,
        hidden: [...state.hidden],
      }),
    );
  } catch {
    // Storage unavailable: selections simply won't persist.
  }
}

function populateSelects() {
  for (const count of STATION_COUNTS) {
    els.stationCount.append(new Option(String(count), String(count)));
  }
  els.stationCount.value = String(state.stationCount);
  for (const { hours, label } of RANGES) {
    els.range.append(new Option(label, String(hours)));
  }
  els.range.value = String(state.range);
  for (const [id, metric] of Object.entries(METRICS)) {
    els.metric.append(new Option(`${metric.label} (${metric.unit})`, id));
  }
  els.metric.value = state.metric;
}


async function loadReadings() {
  const selected = state.stations;
  setStatus('Meetdata ophalen…');
  try {
    const results = await Promise.allSettled(selected.map((s) => fetchStationReadings(s.id)));
    if (selected !== state.stations) return;

    const failed = results.filter((r) => r.status === 'rejected').length;
    if (failed === results.length) throw new Error('geen enkel station antwoordde');

    state.readings = Object.fromEntries(
      selected.flatMap((s, i) => (results[i].status === 'fulfilled' ? [[s.id, results[i].value]] : [])),
    );
    setStatus(failed ? `${failed} van ${results.length} stations gaven geen data.` : '');
    render();
  } catch (error) {
    setStatus(`Meetdata laden mislukt: ${error.message}`, true);
  }
}

// Recomputes the nearest stations for the current home; reloads data only when the set changed.
async function refreshStations() {
  const nearest = nearestStations(state.home, state.catalog, state.stationCount);
  const changed = nearest.map((s) => s.id).join() !== state.stations.map((s) => s.id).join();
  if (changed) {
    state.stations = nearest;
    await loadReadings();
  } else {
    render();
  }
}

function formatValue(value, metric) {
  return metric.circular ? compassPoint(value) : value.toFixed(1);
}

function renderStationTable(weights, metric, readings) {
  els.minHeader.textContent = `Min (${metric.unit})`;
  els.maxHeader.textContent = `Max (${metric.unit})`;

  const ranges = state.stations.map((station) => ({
    id: station.id,
    range: rangeStats(readings[station.id] ?? [], metric),
  }));
  const visibleRanges = ranges.filter(({ id, range }) => range && !state.hidden.has(id)).map(({ range }) => range);
  const lowest = visibleRanges.length ? Math.min(...visibleRanges.map((r) => r.min)) : null;
  const highest = visibleRanges.length ? Math.max(...visibleRanges.map((r) => r.max)) : null;

  els.stationsBody.replaceChildren(
    ...state.stations.map((station) => {
      const hidden = state.hidden.has(station.id);
      const weight = weights.find((w) => w.id === station.id);
      const range = ranges.find((r) => r.id === station.id).range;

      const row = document.createElement('tr');
      row.classList.toggle('hidden-station', hidden);

      const name = document.createElement('td');
      name.textContent = station.name;
      const distance = document.createElement('td');
      distance.textContent = `${haversineKm(state.home, station).toFixed(2)} km`;
      const share = document.createElement('td');
      share.textContent = hidden || !weight ? '–' : `${(weight.weight * 100).toFixed(1)} %`;
      const min = document.createElement('td');
      min.textContent = range ? formatValue(range.min, metric) : '–';
      min.classList.toggle('extreme', !hidden && range !== null && range.min === lowest);
      const max = document.createElement('td');
      max.textContent = range ? formatValue(range.max, metric) : '–';
      max.classList.toggle('extreme', !hidden && range !== null && range.max === highest);

      const toggleCell = document.createElement('td');
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.textContent = hidden ? 'Toon' : 'Verberg';
      toggle.setAttribute('aria-pressed', String(hidden));
      toggle.addEventListener('click', () => toggleStation(station.id));
      toggleCell.append(toggle);

      row.append(name, distance, share, min, max, toggleCell);
      return row;
    }),
  );
}

function toggleStation(id) {
  if (state.hidden.has(id)) state.hidden.delete(id);
  else state.hidden.add(id);
  saveSettings();
  render();
}

const dayFormat = new Intl.DateTimeFormat('nl-BE', { weekday: 'short', day: '2-digit', month: '2-digit' });
const hourFormat = new Intl.DateTimeFormat('nl-BE', { hour: '2-digit', minute: '2-digit' });

// Labels per periode: 1 u elk kwartier, 24 u elke 3 u op hele uren, week: elke middernacht met de dag,
// maand: elke 7 dagen (dag 7, 14, 21, 28) zodat de as leesbaar blijft.
function tickLabel(time, rangeHours) {
  const date = new Date(time);
  if (rangeHours <= 1) return date.getMinutes() % 15 === 0 ? hourFormat.format(date) : '';
  if (date.getMinutes() !== 0) return '';
  if (rangeHours > 24 * 7) return date.getHours() === 0 && date.getDate() % 7 === 0 ? dayFormat.format(date) : '';
  if (rangeHours > 24) return date.getHours() === 0 ? dayFormat.format(date) : '';
  return date.getHours() % 3 === 0 ? hourFormat.format(date) : '';
}

function applyYAxisMode(chart, circular) {
  const y = chart.options.scales.y;
  y.min = circular ? 0 : undefined;
  y.max = circular ? 360 : undefined;
  y.ticks.stepSize = circular ? 45 : undefined;
  y.ticks.maxTicksLimit = circular ? 9 : 8;
}

function roundValue(value) {
  return value === null ? null : Number(value.toFixed(2));
}

function tooltipValue(ctx) {
  return state.circular
    ? `${compassPoint(ctx.parsed.y)} (${Math.round(ctx.parsed.y)}°)`
    : `${ctx.dataset.label}: ${ctx.formattedValue}`;
}

// Toont de waarden van het aangewezen tijdstip onder de grafiek, zodat de grafiek zelf vrij blijft.
function renderTooltip({ tooltip }) {
  if (tooltip.opacity === 0) {
    els.tooltip.classList.remove('visible');
    return;
  }

  const title = document.createElement('div');
  title.className = 'chart-tooltip-title';
  title.textContent = tooltip.title.join(' ');

  const rows = tooltip.dataPoints.map((ctx) => {
    const row = document.createElement('div');
    const swatch = document.createElement('span');
    swatch.className = 'chart-tooltip-swatch';
    swatch.style.backgroundColor = ctx.dataset.borderColor;
    row.append(swatch, tooltipValue(ctx));
    return row;
  });

  els.tooltip.replaceChildren(title, ...rows);
  els.tooltip.classList.add('visible');
}

// Tekent een verticale stippellijn op het aangewezen tijdstip.
const hoverLinePlugin = {
  id: 'hoverLine',
  afterDraw(chart) {
    const active = chart.getActiveElements();
    if (active.length === 0) return;

    const { ctx, chartArea } = chart;
    const x = active[0].element.x;
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(128, 128, 128, 0.8)';
    ctx.beginPath();
    ctx.moveTo(x, chartArea.top);
    ctx.lineTo(x, chartArea.bottom);
    ctx.stroke();
    ctx.restore();
  },
};

function renderChart(series, smoothed, metric) {
  const labels = series.map(({ time }) => timeFormat.format(new Date(time)));
  const data = series.map(({ value }) => roundValue(value));
  const dataset = { label: `${metric.label} (${metric.unit})`, data, borderColor: '#2b6cb0', pointRadius: 0, borderWidth: 2, tension: 0.2 };
  const datasets = metric.rawLine === false ? [] : [dataset];
  if (smoothed) {
    datasets.push({
      label: `Voortschrijdend gemiddelde ${metric.smoothing.label} (${metric.unit})`,
      data: smoothed.map(({ value }) => roundValue(value)),
      borderColor: '#38a169',
      pointRadius: 0,
      borderWidth: 2,
      spanGaps: true,
    });
  }
  if (metric.periodAverage !== false) {
    const average = seriesAverage(series, metric);
    datasets.push({
      label: `Gemiddelde periode (${metric.unit})`,
      data: series.map(() => roundValue(average)),
      borderColor: '#d69e2e',
      borderDash: [6, 6],
      borderWidth: 2,
      pointRadius: 0,
    });
  }

  state.axisTimes = series.map(({ time }) => time);
  state.circular = Boolean(metric.circular);

  if (!state.chart) {
    state.chart = new Chart(els.chart, {
      type: 'line',
      data: { labels, datasets },
      plugins: [hoverLinePlugin],
      options: {
        animation: false,
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: { enabled: false, external: renderTooltip },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: {
              autoSkip: false,
              maxRotation: 0,
              callback: (_, index) => tickLabel(state.axisTimes[index], state.range),
            },
          },
          y: {
            ticks: { callback: (value) => (state.circular ? compassPoint(value) : value.toFixed(1)) },
            grid: { display: true, color: 'rgba(128, 128, 128, 0.4)', lineWidth: 1 },
          },
        },
      },
    });
    applyYAxisMode(state.chart, state.circular);
    return;
  }
  state.chart.data.labels = labels;
  state.chart.data.datasets = datasets;
  applyYAxisMode(state.chart, state.circular);
  state.chart.update();
}

// Het getoonde venster eindigt `offsetHours` voor nu en duurt de gekozen periode.
function currentWindow() {
  const to = Date.now() - state.offsetHours * HOUR_MS;
  return { from: to - state.range * HOUR_MS, to };
}

function clampOffset() {
  state.offsetHours = Math.min(Math.max(state.offsetHours, 0), HISTORY_HOURS - state.range);
}

function readingsInWindow({ from, to }) {
  return Object.fromEntries(
    Object.entries(state.readings).map(([id, points]) => [
      id,
      points.filter((p) => {
        const time = Date.parse(p.timestamp);
        return time >= from && time <= to;
      }),
    ]),
  );
}

function renderPeriod(period) {
  els.periodFrom.textContent = `Van ${timeFormat.format(period.from)}`;
  els.periodUntil.textContent = `Tot ${timeFormat.format(period.to)}`;
  els.resetPeriod.hidden = state.offsetHours === 0;
}

function render() {
  if (state.stations.length === 0) return;

  const visible = state.stations.filter((s) => !state.hidden.has(s.id));
  const weights = computeWeights(state.home, visible);
  const weightById = Object.fromEntries(weights.map(({ id, weight }) => [id, weight]));
  const metric = METRICS[els.metric.value];
  const period = currentWindow();
  const readings = readingsInWindow(period);
  const inPeriod = ({ time }) => time >= period.from && time <= period.to;
  // Het voortschrijdend gemiddelde gebruikt ook data vóór het venster, dus eerst over de volledige historie rekenen.
  const full = weightedSeries(state.readings, weightById, metric);
  const smoothed = metric.smoothing ? movingAverage(full, metric.smoothing.minutes * 60 * 1000, metric).filter(inPeriod) : null;

  els.home.textContent = `Adres: ${state.homeLabel ?? DEFAULT_ADDRESS}`;
  renderPeriod(period);
  renderStationTable(weights, metric, readings);
  renderChart(full.filter(inPeriod), smoothed, metric);
}

// Slepen over de grafiek verschuift de periode in de tijd (muis of vinger), zonder extra netwerkverkeer.
function setupPanning() {
  const canvas = els.chart;
  const endPan = () => {
    state.pan = null;
    canvas.classList.remove('panning');
  };

  canvas.addEventListener('pointerdown', (event) => {
    state.pan = { x: event.clientX, offsetHours: state.offsetHours };
    canvas.setPointerCapture(event.pointerId);
    canvas.classList.add('panning');
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!state.pan) return;
    const width = state.chart?.chartArea?.width || canvas.clientWidth;
    const shift = ((event.clientX - state.pan.x) / width) * state.range;
    const next = Math.min(Math.max(state.pan.offsetHours + shift, 0), HISTORY_HOURS - state.range);
    if (next === state.offsetHours) return;
    state.offsetHours = next;
    render();
  });
  canvas.addEventListener('pointerup', endPan);
  canvas.addEventListener('pointercancel', endPan);

  els.resetPeriod.addEventListener('click', () => {
    state.offsetHours = 0;
    render();
  });
}

async function handleAddressSubmit(event) {
  event.preventDefault();
  const query = els.address.value.trim();
  if (!query) return;

  setStatus('Adres zoeken…');
  try {
    const hit = await geocode(query);
    if (!hit) {
      setStatus(`Adres niet gevonden: ${query}`, true);
      return;
    }
    state.home = hit;
    state.homeLabel = hit.displayName;
    saveSettings();
    setStatus('');
    await refreshStations();
  } catch (error) {
    setStatus(`Geocoding mislukt: ${error.message}`, true);
  }
}

async function init() {
  loadSettings();
  populateSelects();
  els.address.value = state.homeLabel ?? DEFAULT_ADDRESS;
  els.addressForm.addEventListener('submit', handleAddressSubmit);
  const updateClearButton = () => {
    els.clearAddress.hidden = els.address.value === '';
  };
  els.address.addEventListener('input', updateClearButton);
  els.clearAddress.addEventListener('click', () => {
    els.address.value = '';
    updateClearButton();
    els.address.focus();
  });
  updateClearButton();
  els.range.addEventListener('change', () => {
    state.range = Number(els.range.value);
    clampOffset();
    saveSettings();
    loadReadings();
  });
  setupPanning();
  els.stationCount.addEventListener('change', () => {
    state.stationCount = Number(els.stationCount.value);
    saveSettings();
    refreshStations();
  });
  els.metric.addEventListener('change', () => {
    state.metric = els.metric.value;
    saveSettings();
    render();
  });

  setStatus('Stations laden…');
  try {
    state.catalog = await fetchStationCatalog();
  } catch (error) {
    setStatus(`Stationlijst laden mislukt: ${error.message}`, true);
    return;
  }

  if (!state.homeLabel) {
    try {
      const hit = await geocode(DEFAULT_ADDRESS);
      if (hit) {
        state.home = hit;
        state.homeLabel = hit.displayName;
      }
    } catch {
      // Geocoding is optional: fall back to the built-in coordinates.
    }
  }

  await refreshStations();
}

init();
