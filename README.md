# DHUNDH — Hyperlocal Highway Fog Intelligence

**AWS Winter Hackathon 2026 · WeMakeDevs · Kunal Rohilla**

DHUNDH compares when a driver will reach each part of a driving route in India with the visibility forecast for that hour. It answers a practical question: *Would leaving later reduce the distance I spend in dense fog?*

![DHUNDH route intelligence, rendered in Chromium](docs/dashboard.png)

## Accounts and sign-in

[Local mock, AWS Cognito, Google OAuth, costs and deployment](docs/AUTH.md). Choose **Continue as Guest** for the existing planner. Use the staged deployment instructions in this guide instead of deploying the working backend folder.

## Run on Windows

Install Node.js 24 and Python 3.13 or 3.14. From PowerShell in this directory:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\start.ps1
```

Open http://localhost:5173. API docs: http://127.0.0.1:8000/docs. Stop with Ctrl+C. The first run downloads dependencies. No AWS account, API key or cloud resources are required. Use a WebGL2-capable browser. If the ports are already in use, check for a running copy first.

For separate terminals, run from the repository root:

```powershell
python -m venv .venv
.\.venv\Scripts\python -m pip install -r backend/requirements.txt
.\.venv\Scripts\python -m uvicorn app.main:app --app-dir backend
# In a second terminal
Set-Location frontend
npm.cmd ci
npm.cmd run dev
```

## Search and routing across India

Focus **Source** or **Destination**, type an address, landmark or city (English or Hindi), and choose a result with the mouse or ↑ / ↓ and Enter. Escape cancels. Selecting a real place starts a live journey and recalculates the map, forecast, alerts and timeline. The mode badge restores the separate demo. The star saves a place; the arrows swap endpoints. Focus a field to access recent searches, current location or map picking. When the routing provider returns alternatives, select one below the fields.

The default live stack is **Photon + OSRM + MapLibre**. For no-billing Google Places (New) + Compute Routes, paste your Maps Demo Key after `GOOGLE_MAPS_DEMO_KEY=` in the root `.env`, then refresh. See [private key setup and map options](docs/google-maps.md). No key is needed to try [Narnaul search](docs/search.png) or [Narnaul → Jaipur](docs/live-route.png) through the open provider.

## Try it

- **Demo** opens on 18 December at 05:30 IST. Drag the chart to 08:30, select a location and start the simulated journey. The reference scenario uses a scripted score, 86% illustrative confidence, 270 km, 5h 12m and a fixed sunrise. It is not a measured forecast. The page bundles the default analysis, route and regional vector tiles. The local API handles new analyses, forecasts and reports.
- **Live** (click the mode badge) starts an hour ahead in IST. The active routing provider supplies road geometry and travel times. Open-Meteo supplies hourly weather. If a request fails, the previous analysis retains its original mode and a visible error appears. No simulated weather is substituted.
- **Explore** hides the planner and optimizer and shows report counts on the active corridor. **Forecast** compares two stops for 24 hours. **Community Reports** accepts public, unverified observations that expire in two hours. A bookmark saves the analyzed route in this browser. Saved live trips with past departures are moved an hour ahead when reanalyzed.
- **Visibility** hides fog; **Thermal** colours the route by forecast air temperature, not satellite surface measurements. Satellite imagery is not configured.

## How to read the numbers

The live index is the distance-weighted average of `clamp(100 × ln(2000 / max(1, visibility_metres)) / ln(20), 0, 100)` over known equal-length segments. It is **not an accident probability**. Coverage shows how much of the route had a visibility value. Read the [method and assumptions](docs/algorithm.md) before interpreting missing or partial data.

**Forecast estimates only. Actual road visibility may vary. Follow official advisories and road conditions.**

## Development and checks

```powershell
.\.venv\Scripts\python -m pip install pytest
Push-Location backend
..\.venv\Scripts\python -m pytest -q
# Optional: regenerate bundled demo after changing the engine
..\.venv\Scripts\python export_demo.py
Pop-Location
Set-Location frontend
npm.cmd run build
npx.cmd playwright install chromium
# With both servers running, an empty local reports store and network access:
npm.cmd test
npm.cmd run test:places
```

[Architecture & API](docs/architecture.md) · [AWS deployment](docs/deployment.md) · [Three-minute demo & submission](docs/hackathon.md) · [Verification](docs/testing.md)

## Scope and limitations

Only the separate demo is limited to seven NH48 waypoints. Search coverage depends on provider data; Hindi transliteration in open mode is approximate. The bundled demo map covers the Jaipur–Delhi region at zooms 5–8; higher zooms enlarge those tiles. Geometry is real, but the reference artwork is schematic, so bends and marker spacing differ. The animation illustrates travel, not GPS tracking. Forecasts are model estimates, not road sensors. No live traffic, calibrated confidence, official report verification or vehicle-specific restrictions. A low score does not establish safe driving conditions.

The public services are suitable for small demonstrations only. Check usage policies, attribution, quotas and availability before public use. Add moderation, shared rate limiting and load testing before opening submissions to a large audience. The local limiter is per process, not distributed across Lambda instances.

### Data credits

Road and vector data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL), via [OSRM](https://project-osrm.org/), [OpenFreeMap](https://openfreemap.org/) and [OpenMapTiles](https://openmaptiles.org/). Weather data by [Open-Meteo](https://open-meteo.com/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); visibility is transformed into an application index. Bundled data remains subject to its respective licences.