# 🌦️ My Meteo

> Het weer op jouw adres, berekend als gewogen gemiddelde van de dichtstbijzijnde [wow.meteo.be](https://wow.meteo.be)-stations.

![Vanilla JS](https://img.shields.io/badge/vanilla-JS-f7df1e?logo=javascript&logoColor=black)
![Chart.js](https://img.shields.io/badge/chart-Chart.js-ff6384?logo=chartdotjs&logoColor=white)
![Tests](https://img.shields.io/badge/tests-node%3Atest-339933?logo=nodedotjs&logoColor=white)
![Hosting](https://img.shields.io/badge/hosting-GitHub%20Pages-222?logo=githubpages&logoColor=white)

---

## ✨ Wat kan het?

- 📍 **Adres invullen**, en de dichtstbijzijnde weerstations worden automatisch gekozen
- 🔢 **1, 3, 5 of 10 stations** meenemen in het gewogen gemiddelde
- 🕒 **Periode kiezen**: laatste 24 u, 3 dagen of 7 dagen
- 🌡️ **Grootheden**: temperatuur, wind, windrichting (N, NNO, NO, …), regen, luchtdruk, luchtvochtigheid, zonnestraling
- 🏆 **Min/max per station**, met de laagste en hoogste waarde in het groen uitgelicht
- 🙈 **Stations verbergen** met één klik; ze tellen dan niet meer mee in het gemiddelde
- 📱 **Mobielvriendelijk**

## 🧮 Hoe werkt het?

Elk station krijgt een gewicht op basis van de afstand tot jouw adres (inverse-distance weighting):

$$
w_i = \frac{1 / d_i^2}{\sum_j 1 / d_j^2}
$$

Per tijdstip is de waarde dan:

$$
\bar{v} = \sum_i w_i \cdot v_i
$$

Stations zonder meting op een tijdstip vallen op dat moment weg. Windrichting wordt via een vectorgemiddelde berekend, zodat 350° en 10° samen 0° geven en niet 180°.

Zie [PLAN.md](PLAN.md) voor de volledige opzet.

## 🚀 Lokaal draaien

```bash
npm test          # unit-tests
npm run serve     # http://localhost:8000
```

Geen build-stap en geen dependencies: `public/` is de site.

## 🗂️ Structuur

| Pad | Inhoud |
| --- | --- |
| `public/config.js` | Opties voor stationaantal, periodes en fallback-locatie |
| `public/api.js` | Calls naar wow.meteo.be en Nominatim (geocoding) |
| `public/weather.js` | Pure logica: afstanden, gewichten, gemiddelden (getest) |
| `public/app.js` | UI, tabel en grafiek |
| `tests/` | `node:test`-tests voor `weather.js` |
| `.github/workflows/` | `ci.yml` (tests) en `pages.yml` (deploy) |

## 🛰️ Deployment

Pushen naar `main` deployt de site automatisch naar GitHub Pages via `.github/workflows/pages.yml`.

**Eenmalig instellen:** Settings → Pages → Source: **GitHub Actions**.

## 📡 Databronnen

- `wow.meteo.be/api/v1/site/{id}/graph`: meetreeksen (5 min)
- `wow.meteo.be/api/v2/observation`: alle stations met coördinaten
- `nominatim.openstreetmap.org`: adres naar coördinaten

Alle bronnen worden direct vanuit de browser opgehaald; er is geen backend. Meetdata wordt in IndexedDB per station bewaard (incrementeel: alleen het ontbrekende stuk wordt opgehaald), de stationlijst 24 u in localStorage.
