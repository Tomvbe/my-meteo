# my-meteo: plan

Een kleine webapp die het weer op mijn locatie toont, berekend als gewogen gemiddelde van nabijgelegen weerstations van [wow.meteo.be](https://wow.meteo.be).

## Doel

- Metingen zien van **nu tot en met vier weken terug**, per uur, dag of week. Slepen over de grafiek (muis of vinger) verschuift de periode. Per station één API-aanvraag voor de volledige vier weken (startpunt: dag).
- Per meetgrootheid een grafiek kiezen: temperatuur, windsnelheid, windrichting, regen, luchtdruk, luchtvochtigheid, zonnestraling.
- De getoonde waarden zijn **gewogen gemiddelden** van de stations, met gewicht afhankelijk van de afstand tot mijn adres.
- Gratis hosten via **GitHub Pages**.

## Niet in scope (voor nu)

- Geen caching, geen eigen database, geen backend. De browser haalt de data rechtstreeks op.
- Geen handmatige stationselectie: de 10 dichtstbijzijnde stations worden per adres gekozen uit `/v2/observation`.

## Databronnen

| Doel | Endpoint | Opmerking |
| --- | --- | --- |
| Meetreeks | `GET https://wow.meteo.be/api/v1/site/{id}/graph?start=…&end=…` | ISO-tijdstempels (UTC, `Z`), 5-minuutinterval. `Access-Control-Allow-Origin: *`. |
| Stationlijst | `GET https://wow.meteo.be/api/v2/observation` | GeoJSON met alle ~1200 stations; coördinaten in `geometry.coordinates` als `[lon, lat, hoogte]`, id in `id`, naam in `properties.name`. De 10 dichtstbijzijnde stations worden per adres berekend. |
| Adres → coördinaten | `GET https://nominatim.openstreetmap.org/search?format=json&q=…` | Gratis OSM-geocoder. Lage volumes; fallback op vaste coördinaten van Leefdaal. |

Veldnamen in de meetreeks (`primary`):

| Veld | Betekenis | Eenheid (aangenomen, te bevestigen) |
| --- | --- | --- |
| `dt` | temperatuur | °C |
| `dws` | windsnelheid | km/u |
| `dwd` | windrichting | ° |
| `drr` | regenintensiteit | mm/u |
| `dra` | neerslag (accumulatie) | mm |
| `dm` | luchtdruk | hPa |
| `dh` | luchtvochtigheid | % |
| `dsr` | zonnestraling | W/m² |

## Gewichten

1. Afstand `d` (km) tussen elk station en het adres via de haversineformule.
2. Ruwe gewicht: `w = 1 / max(d, 0.1)²` (inverse-distance-weighting; dichterbij telt zwaarder, 0,1 km voorkomt delen door nul).
3. Genormaliseerd per station over de geselecteerde stations.

## Gewogen gemiddelde per tijdstip

- Per tijdstip: `Σ(wᵢ·vᵢ) / Σ(wᵢ)` over de stations die op dat tijdstip een waarde hebben. Ontbrekende stations vallen dus gewoon weg.
- Windrichting wordt via vectorgemiddelde (sin/cos) berekend, omdat een gewoon gemiddelde van 350° en 10° onzin geeft.

## Architectuur

```
public/
  index.html      UI (Chart.js via CDN)
  config.js       aantal stations (10), fallback-coördinaten, API-basis
  api.js          fetch-wrappers: metadata, meetreeks, geocoding
  weather.js      pure logica: haversine, gewichten, gewogen reeksen (getest)
  app.js          UI-logica
tests/
  weather.test.js node:test-tests voor weather.js
.github/workflows/
  ci.yml          tests draaien bij push en pull request
  pages.yml       public/ deployen naar GitHub Pages bij push naar main
```

Geen build-stap: de map `public/` is de site.

## Fasering

1. **Nu**: UI + CI/CD. De stations worden per adres gekozen: de 10 dichtstbijzijnde uit `/v2/observation`.
   - Adres: Leefdaal 3061 (ca. 50,8473 N, 4,5912 E).
   - Bij een adreswijziging worden de stations opnieuw bepaald; meetdata wordt alleen opnieuw opgehaald als de set verandert.
2. Later: meer stations, adres-autocomplete, opslaan van de gekozen locatie, eventueel caching.

## Ontwikkelen en testen

```bash
npm test                       # unit-tests (node:test, geen dependencies)
python3 -m http.server -d public 8000   # lokaal bekijken op http://localhost:8000
```

## Deployment

1. Repo-instellingen → Pages → Source: **GitHub Actions**.
2. Push naar `main` triggert `pages.yml`, die `public/` publiceert.

## Open vragen

- Eenheden van `dws` en `drr` bevestigen (aangenomen km/u en mm/u).
- Nominatim weigerde verzoeken zonder browser-User-Agent (403 vanuit Node). In de browser werkt het, maar bij problemen valt de app terug op `DEFAULT_HOME`. Eventueel later een andere geocoder kiezen.
- Is `dra` een cumulatieve teller die dagelijks reset? Dan toont een gemiddelde per tijdstip weinig zinvols; overwegen om het verschil te nemen.
