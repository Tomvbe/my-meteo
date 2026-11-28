# my-meteo

Weer op mijn locatie: gewogen gemiddelden van nabijgelegen wow.meteo.be-stations. Zie [PLAN.md](PLAN.md).

## Gebruik

```bash
npm test          # unit-tests
npm run serve     # http://localhost:8000
```

Stations worden per adres automatisch gekozen (de dichtstbijzijnde uit `/v2/observation`; aantal kies je in de UI uit 1, 3, 5 of 10, standaard 3; opties en default staan in `public/config.js`). Deployment naar GitHub Pages gebeurt via `.github/workflows/pages.yml` bij een push naar `main`. Vereist in de repo-instellingen: Pages → Source: **GitHub Actions**.
