# Architecture

See the [deployment diagram](../README.md#architecture) for the active guest path and optional cloud integrations. During local development Vite proxies /api to Uvicorn, which uses SQLite unless TABLE is configured.

The map projects the actual highway polyline through the matching provider map. Live routes fit their full geometry with dashboard padding. Google data is not drawn on MapLibre. A transparent canvas draws the route passes and layered noise; HTML markers remain clickable. The optimizer changes the selected precomputed option without a network round trip. TanStack Query refreshes reports; Zustand holds layer state. Saved routes use browser local storage.

## API

See the running [OpenAPI explorer](http://127.0.0.1:8000/docs). Times without offsets are IST. Demo stop IDs 0–6: Jaipur, Shahpura, Kotputli, Behror, Neemrana, Gurugram, Delhi.

| Method | Path | Purpose |
|---|---|---|
| GET | /api/health | Storage mode and liveness |
| GET | /api/locations/search?q=kot | Photon search; add demo=true for the original list |
| GET | /api/places/config | Server key presence only |
| POST | /api/places/autocomplete | provider, input and per-field UUID token |
| POST | /api/places/details | Google place id, language and optional session token |
| GET | /api/forecast/point?lat=28.04&lng=76.11 | Hourly forecast at a live stop |
| GET | /api/demo/scenario | Default scenario starting 05:30 |
| GET | /api/weather?location=2 | Nearest current hourly forecast |
| GET | /api/forecast?location=2 | Hourly series; demo_mode=true for samples |
| POST | /api/route/analyze | Geometry, time options, segment evidence, arrival times and summary |
| POST | /api/route/optimize | Same full comparison and recommended start index |
| GET / POST | /api/reports | Read recent reports or authenticate to submit location, category, condition and description |

Example request for either route endpoint:

```json
{"start":0,"end":6,"departure":"2026-12-18T03:00","vehicle":"SUV / Car","demo":true}
```

For live analysis set demo=false, supply a future ISO departure up to 45 days ahead (IST; historical estimates beyond the 16-day forecast including today), provider (open or google), a zero-based alternative index and two endpoints. Each endpoint has name, id, lat, lng and provider (open, google or pin). A provider mismatch is rejected. Labels are endpoints and distance markers; stops index the actual route line. Reports use the returned corridor hash to isolate stop numbers. The cloud analysis archive excludes Google trips.

Reports are server-timestamped and unverified. No client can self-assign verified status. Reports expire after two hours, forecasts after 15 minutes, archive batches after seven days, cloud analysis metadata after one day. The small-scale cloud implementation scans and filters records; partition reports and add a time index before scaling. Cache bodies are compressed for DynamoDB, skipping oversized entries. Error responses include 422 validation, 429 throttling and 502 service failures.