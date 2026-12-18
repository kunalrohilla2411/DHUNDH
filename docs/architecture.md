# Architecture

```mermaid
flowchart TD
  Browser[React / MapLibre or Google Maps JS / Canvas / SVG] --> Static[Amplify Hosting or local Vite]
  Browser --> Gateway[API Gateway HTTP API]
  Gateway --> Lambda[Lambda / Mangum / FastAPI]
  Browser -->|local proxy| Local[Uvicorn / FastAPI]
  Local --> SQLite[(SQLite)]
  Local --> Engine[Python route engine]
  Lambda --> Engine
  Engine --> OSRM[Open: Photon and OSRM]
  Engine --> Google[Google: Places New and Routes]
  Browser -->|Google mode| JS[Google Maps JavaScript API]
  Engine --> Forecast[Open-Meteo hourly data]
  Lambda --> Store[(DynamoDB reports / cache / metadata)]
  Lambda --> Bucket[(Private S3 snapshots and analysis JSON)]
  Lambda --> Logs[CloudWatch logs and alarms]
```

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
| POST | /api/route/analyze | Geometry, time options, segment visibility and summary |
| POST | /api/route/optimize | Same full comparison and recommended start index |
| GET / POST | /api/reports | Recent reports or submit location, category, condition and description |

Example request for either route endpoint:

```json
{"start":0,"end":6,"departure":"2026-12-18T03:00","vehicle":"SUV / Car","demo":true}
```

For live analysis set demo=false, supply a future ISO departure, provider (open or google), a zero-based alternative index and two endpoints. Each endpoint has name, id, lat, lng and provider (open, google or pin). A provider mismatch is rejected. Labels are endpoints and distance markers; stops index the actual route line. Reports use the returned corridor hash to isolate stop numbers. The cloud analysis archive excludes Google trips.

Reports are server-timestamped and unverified. No client can self-assign verified status. Reports expire after two hours, weather after 15 minutes, cloud analysis metadata after one day. The small-scale cloud implementation scans and filters records; partition reports and add a time index before scaling. Cache bodies are compressed for DynamoDB, skipping oversized entries. Error responses include 422 validation, 429 throttling and 502 service failures.