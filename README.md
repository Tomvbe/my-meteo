# my-meteo

Weer op mijn locatie: gewogen gemiddelden van nabijgelegen wow.meteo.be-stations. Zie [PLAN.md](PLAN.md).

## Gebruik

```bash
npm test          # unit-tests
npm run serve     # http://localhost:8000
```

Stations worden per adres automatisch gekozen (de 10 dichtstbijzijnde uit `/v2/observation`, aantal instelbaar via `STATION_COUNT` in `public/config.js`). Deployment naar GitHub Pages gebeurt via `.github/workflows/pages.yml` bij een push naar `main`. Vereist in de repo-instellingen: Pages → Source: **GitHub Actions**.
