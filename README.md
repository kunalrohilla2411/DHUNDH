# DHUNDH

**Fog-Aware Route Intelligence Platform**

AWS Winter Hackathon 2026 · 20 December 2026 · Kunal Rohilla

![React](https://img.shields.io/badge/React-19-087EA4) ![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6) ![FastAPI](https://img.shields.io/badge/API-FastAPI-009688) ![Python](https://img.shields.io/badge/Python-3.12-3776AB) ![AWS Lambda](https://img.shields.io/badge/AWS-Lambda-FF9900)

[Open the live app](https://dhundh-lmnhya.amplify.app) · [API health](https://2kpxlx0hxc.execute-api.ap-southeast-2.amazonaws.com/api/health) · [Three-minute walkthrough](docs/hackathon.md)

**Try it as a guest.** Select **Continue as Guest**, then drag the departure timeline from 05:30 to 08:30. Compare the highlighted road sections and the distance below 200 m visibility. Switch **Demo Mode** to **Live Mode** to request a forecast-based analysis. The opening Jaipur–Delhi scenario is scripted, not current weather.

![Deployed DHUNDH demo dashboard with route markers, analysis and departure timeline](docs/screenshots/dashboard.png)

## Contents

[Overview](#overview) · [Features](#features) · [Workflow](#workflow) · [Screenshots](#screenshots) · [Technology](#technology) · [Architecture](#architecture) · [Repository](#repository) · [API](#api) · [Local setup](#local-setup) · [Configuration](#configuration) · [AWS deployment](#aws-deployment) · [Limitations](#limitations) · [Future work](#future-work) · [Developer](#developer)

## Overview

**Problem.** A driver leaving Jaipur at dawn may reach Kotputli hours later. Weather at the start and destination says little about visibility on that stretch at the time the driver gets there.

**Solution.** DHUNDH combines driving directions with hourly visibility forecasts along the road. It compares the same journey at different departure times so a traveller can see where visibility may be low, how long the journey takes and whether waiting could reduce exposure.

> Forecasts are estimates, not road sensors or a safety clearance. A low score does not mean a road is safe. Follow official advisories and actual road conditions.

## Features

- **Plan a trip in India:** search in English or Hindi, select a map point, use browser location with permission, swap endpoints or compare alternatives when the routing provider returns them.
- **Inspect the route:** select a marker for arrival time and weather, switch between fog, visibility and thermal views, or play the journey simulation. Animation illustrates travel; it does not track a vehicle.
- **Compare departures:** review the exposure score, minimum visibility, dense-fog distance and risk coverage. The dashboard distinguishes scripted demo confidence from live data coverage.
- **Explore forecasts and reports:** compare hourly forecasts and filter community observations by location. Reports are unverified, expire after two hours and do not change the forecast score.
- **Save and revisit trips:** guests can keep routes in their browser. Account profiles, photos, synchronized collections and report submission require configured authentication. The public site currently offers guest access, not configured sign-in.

## Workflow

1. Choose endpoints, a vehicle and a departure in the future, up to 45 days ahead. Times are shown in India Standard Time.
2. For live trips, the backend requests road geometry and travel time, then samples roughly every 8 km. It estimates arrival at each sample and matches it to the closest hourly forecast.
3. The engine compares **up to 19 departures at 30-minute intervals**. It averages arrival-time risk scores across known segments. Coverage is the share scored, not confidence. Dense exposure requires complete segment visibility.
4. The recommended two-hour window has the lowest mean score across five consecutive departures with complete coverage. Without a complete window, there is no recommendation.

The 0–100 index is **not a crash probability**. See [scoring, missing data and demo calibration](docs/algorithm.md).

## Screenshots

Captured in Chromium on the deployed Amplify site on 18 December 2026. The dashboard above and forecast below use the demo scenario.

![Hourly forecast comparison in demo mode](docs/screenshots/forecast.png)

**Live route analysis:** Jaipur to Delhi, with two route options. This is a historical snapshot of forecast output, not a current road report.

![Live Jaipur to Delhi analysis with alternative routes, coverage and departure comparison](docs/screenshots/live-route.png)

## Technology

| Layer | Implementation |
| --- | --- |
| Browser | React 19, TypeScript, Vite, Tailwind CSS, TanStack Query, Zustand, Framer Motion |
| Mapping | MapLibre GL JS, canvas overlays, bundled demo tiles and OpenFreeMap; optional Google Maps integration |
| Backend | Python 3.12 on Lambda, FastAPI, Pydantic, HTTPX, Mangum; Uvicorn locally |
| Open providers | Photon for geocoding, OSRM for driving directions, Open-Meteo for forecasts |
| Storage and identity | SQLite by default; optional boto3 integrations with DynamoDB, S3 and Cognito, plus AWS Amplify Auth |
| Verification | pytest, Playwright Chromium, TypeScript compiler, Vite and CloudFormation lint |

## Architecture

Solid lines show the guest application path. Dashed lines show monitoring defined in the template or optional integrations implemented in code, not proof of active resources. Proposed work is listed separately under [Future work](#future-work).

```mermaid
flowchart TD
    U["User / browser"] -->|Loads site| A["AWS Amplify Hosting"]
    A -->|HTML, JS and assets| R["React app in browser"]
    R -->|Map tiles| M["OpenFreeMap"]
    R -->|HTTPS /api| G["Amazon API Gateway HTTP API"]
    G --> L["AWS Lambda: dhundh-backend"]
    L -->|Mangum| F["FastAPI route engine"]
    F --> DB[("SQLite in Lambda /tmp")]
    F --> P["Photon: search"]
    F --> O["OSRM: directions"]
    F --> W["Open-Meteo: hourly forecasts"]
    L -.->|Logs and error metric| C["Amazon CloudWatch"]
    subgraph Optional["Optional integrations"]
        D[("DynamoDB")]
        S["Amazon S3"]
        I["Amazon Cognito"]
        X["Google Places and Routes"]
    end
    F -.-> D
    F -.-> S
    R -.->|Sign-in| I
    F -.->|Validate identity| I
    F -.-> X
    classDef aws fill:#fff3dd,stroke:#b76600,color:#372200
    classDef app fill:#e1f5f3,stroke:#13756d,color:#063c38
    class A,G,L,C aws
    class R,F,DB app
```

Amplify serves the static app; it does not proxy production API calls. The browser calls API Gateway directly. The default demo analysis is bundled, while new analyses, reports and forecasts use the API. [Architecture and request examples](docs/architecture.md)

## Repository

```text
backend/
  app/              FastAPI routes, account handling, providers, scoring and storage
    data/nh.json    Reference corridor geometry and waypoints
  tests/            API, account, provider and storage tests
frontend/
  src/              React dashboard, auth, API client, map and bundled demo
  public/           Static assets and demo map tiles
infrastructure/     SAM template, staging script, Lambda builder, pins and smoke test
docs/               Method, deployment guides, walkthrough and screenshots
amplify.yml         Amplify build and artifact settings
start.ps1           Windows development launcher
```

## API

[Deployed OpenAPI schema](https://2kpxlx0hxc.execute-api.ap-southeast-2.amazonaws.com/openapi.json) · [Local interactive docs](http://127.0.0.1:8000/docs)

All paths below are relative to the API origin. Account routes and report writes require a bearer access token.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Liveness and storage mode |
| GET | `/api/demo/scenario` | Scripted reference trip |
| GET | `/api/locations/search` | Search by `q`; `demo=true` restricts results to demo stops |
| GET | `/api/places/config` | Provider availability flags, not credentials |
| POST | `/api/places/autocomplete`, `/api/places/details` | Place suggestions and detail lookup |
| POST | `/api/route/analyze`, `/api/route/optimize` | Same comparison of road geometry, exposure and departure windows |
| GET | `/api/forecast`, `/api/forecast/point` | Hourly series by stop or coordinates |
| GET | `/api/weather` | Nearest forecast hour at a reference stop |
| GET / POST | `/api/reports` | Read recent reports / publish an authenticated observation |
| GET / DELETE | `/api/me` | Read or delete account |
| GET | `/api/me/status` | Confirm authenticated identity |
| PUT | `/api/me/profile`, `/api/me/data/{kind}` | Update profile or a saved collection |
| GET / PUT | `/api/me/photo` | Retrieve or upload a profile image |

## Local setup

Use Node.js 24, npm and Python 3.12. From a clean checkout on Windows:

```powershell
git clone https://github.com/kunalrohilla2411/DHUNDH.git
Set-Location DHUNDH
powershell -NoProfile -ExecutionPolicy Bypass -File .\start.ps1
```

Open [localhost:5173](http://localhost:5173), choose guest access and stop with Ctrl+C. No AWS account or provider key is needed for the default open providers. Live data requires network access and the map requires WebGL2.

Alternatively, start the backend from the repository root:

```sh
python -m venv .venv
# macOS/Linux: source .venv/bin/activate
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
python -m pip install -r backend/requirements-dev.txt
python -m uvicorn app.main:app --app-dir backend --port 8000
```

In another terminal run `cd frontend`, `npm ci` and `npm run dev`. Run `npm run build` there for the production build. Run `python -m pytest -q` from `backend/` in the activated environment. See [verification notes](docs/testing.md) and [local mock authentication](docs/AUTH.md).

## Configuration

For optional settings, copy the [backend example](.env.example) to the root `.env` and the [browser example](frontend/.env.example) to `frontend/.env.local`. Neither is required for guest mode. Set storage and identity variables in the process before starting FastAPI. Restart Vite after editing browser settings.

| Location | Settings |
| --- | --- |
| Frontend `.env.local` or Amplify build settings | `VITE_API_URL` is the API origin, without `/api` or a trailing slash. Blank uses the Vite proxy in development and the configured fallback URL in production. |
| Backend process or Lambda environment | `ORIGINS` overrides the comma-separated CORS list. `PHOTON_URL`, `ROUTER_URL` and `WEATHER_URL` override open providers. Omit unused overrides rather than setting empty URLs. |
| Optional maps | See [Maps configuration](docs/google-maps.md). Keep server credentials on the backend. The deployed API reported Google disabled during verification. |
| Optional cloud storage | `TABLE` and `BUCKET` select DynamoDB reports/cache and S3 snapshots. `USER_TABLE` and `AVATAR_BUCKET` support profiles and photos. Grant the execution role matching permissions. |
| Optional identity | `COGNITO_USER_POOL_ID` and `COGNITO_CLIENT_ID` on Lambda; matching public pool, client, domain and redirect settings on the frontend. See [authentication guide](docs/AUTH.md). |

Everything prefixed `VITE_` is browser-visible. Never put private keys, OAuth secrets or AWS credentials there. Use the Lambda execution role, not embedded AWS keys.

## AWS deployment

### Current configuration and evidence

| Component | Configuration | Evidence as of 18 December 2026 |
| --- | --- | --- |
| AWS Amplify Hosting | [Production website](https://dhundh-lmnhya.amplify.app), Node 24 build, `frontend/dist` | Website tested; build settings in [amplify.yml](amplify.yml) |
| Amazon API Gateway | HTTP API in `ap-southeast-2` (Sydney) | Regional endpoint tested; HTTP API type matches the SAM template |
| AWS Lambda | `dhundh-backend`, Python 3.12, x86_64, `app.main.handler` | Project configuration and handler test; live console settings not independently inspected |
| Memory and timeout | **512 MB / 30 seconds** reported for the deployed function | [SAM template](infrastructure/template.yaml) specifies **768 MB / 28 seconds**. These are different configurations, not verified live values. |
| Storage | SQLite in Lambda temporary storage | Health returned `{"ok":true,"storage":"SQLite"}`. The file location follows the backend code. |
| Amazon CloudWatch | Template specifies a 14-day log group and a Lambda Errors alarm | Live log delivery, retention and alarm status not independently verified |

**CORS:** FastAPI defaults to the Amplify origin plus `http://localhost:5173` and `http://127.0.0.1:5173`. The deployed preflight returned the matching allow-origin header for Amplify but not the two local origins. Use the local Vite proxy for development. For direct cross-origin access, check both the HTTP API CORS policy and Lambda `ORIGINS`; allow the intended origins, GET/POST/PUT/DELETE, OPTIONS preflight, Content-Type and Authorization.

### Update the existing deployment

1. **Build and test locally.** With uv installed, run from the repository root in PowerShell:

```powershell
uv venv --python 3.12 .lambda-test
uv pip install --python .lambda-test/Scripts/python.exe -r backend/requirements-dev.txt -c infrastructure/lambda-requirements.txt
.\.lambda-test\Scripts\python.exe infrastructure/build_lambda.py
.\.lambda-test\Scripts\python.exe infrastructure/smoke_lambda.py
```

2. **Backend releases only:** the [builder](infrastructure/build_lambda.py) packages allowlisted source, route data and Linux x86_64 wheels into `dhundh-backend.zip`. The smoke test runs packaged source with host dependencies, not Linux binaries. To release a backend change, upload that ZIP to the existing Sydney function, confirm its handler and runtime, and retain the existing HTTP API integration. A documentation update needs no Lambda upload.
3. **Frontend:** connect the repository root and `main` branch in Amplify Hosting. Set this public build variable, then rebuild the frontend after any change to it:

```dotenv
VITE_API_URL=https://2kpxlx0hxc.execute-api.ap-southeast-2.amazonaws.com
```

4. **Verify:** check health, open the hosted guest dashboard and request a live route. Inspect CloudWatch logs for request failures and metrics for errors, duration and throttling. Handled HTTP errors may not count as Lambda invocation errors.

**Separate provisioning path:** the [SAM guide](docs/deployment.md) covers the optional stack, including DynamoDB, private S3 buckets, Cognito and monitoring. These resources can incur charges. A new stack cannot automatically adopt the existing same-named function and log group.

## Limitations

- Lambda SQLite is **temporary and isolated per execution environment**. Reports and cached forecasts may disappear or differ between instances. Local development uses `backend/local.db`.
- The public site reported sign-in unconfigured. Guest analysis works; Google login, account synchronization and authenticated report submission were not verified end to end.
- [Open-Meteo](https://open-meteo.com/en/docs) provides up to 16 calendar days including today (IST). Later arrivals use same-hour historical model estimates where available, never simulated weather. See the [45-day audit and route results](docs/weather-audit.md). Forecasts are hourly and may be cached for 15 minutes. Low visibility may have causes other than fog. Vehicle multipliers are estimates, not traffic predictions or vehicle-specific routing restrictions.
- Public routing, search, map and weather services can be unavailable or rate-limited. No satellite imagery provider is configured. The demo's scripted values and animation are not observations.

## Future work

- Enable and validate the existing DynamoDB and S3 paths for shared persistence, including expiry and access controls.
- Configure and test Cognito sign-in and report submission on the hosted origin.
- Add report moderation and shared rate limiting, and validate the visibility index against independent observations.

## Developer

**[Kunal Rohilla](https://github.com/kunalrohilla2411)** · [DHUNDH repository](https://github.com/kunalrohilla2411/DHUNDH) · AWS Winter Hackathon 2026

### Data credits

Road and vector data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL), via [OSRM](https://project-osrm.org/), [OpenFreeMap](https://openfreemap.org/) and [OpenMapTiles](https://openmaptiles.org/). Weather data by [Open-Meteo](https://open-meteo.com/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); visibility is transformed into an application index. Bundled data remains subject to its respective licences.
