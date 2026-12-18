# Verification · 18 December 2026

## Submission verification

Python 3.12: 14 backend tests passed. The deployed guest flow returned HTTP 200 for route analysis, reports and the demo forecast. The live Jaipur to Delhi request displayed two options. The hosted sign-in screen reported authentication unconfigured. See [deployed screenshots](../README.md#screenshots).

## Earlier local checks

- Windows, Node 24.21, Python 3.14.8, Playwright Chromium. TypeScript and Vite production build passed. Build warnings: chunk size (notably MapLibre) and package-level “use client” directives ignored by Vite.
- Ten pytest tests passed: demo API, optimizer and input validation, report validation/rate limit/expiry, unavailable forecasts and failed provider, score boundaries and time matching, mocked DynamoDB and S3 round trip. One Starlette TestClient dependency deprecation warning.
- Real OSRM and Open-Meteo requests succeeded locally. Earlier waypoint-constrained corridor test before dynamic routing: 279.3 km, 3 h 53 min, 100% sampled visibility coverage. This is a historical integration check, not current travel advice.
- Playwright ran against dev and production preview. Checked marker details, timeline drag, simulation playback/pause, zoom, fit, 3D/reset, layer switching, forecast comparison, report filtering, saving/reanalyzing and switching live/demo. Seven labels visible without horizontal document overflow at 2048×1152, 1920×1080, 1536×864, 1440×900 and 390×844. Inspected rendered screenshots; corrected worker loading, low-zoom vector coverage, hidden labels and mobile tooltip overlap.
- [1366 desktop](dashboard.png) · [2048 desktop](view-2048.png) · [390 mobile](view-390.png).
- CloudFormation lint with SAM transform passed. Cloud storage tests use mocks; no deployment, cloud end-to-end test, load test or physical mobile device test was performed. No satellite imagery provider is configured.
## Dynamic provider verification · 18 December 2026

The live test used Photon, OSRM and Open-Meteo for a 14:24 IST departure. Values are one observed run, not travel advice. Endpoints were the top-ranked city suggestions; a map pin or a different municipal centre can produce different distances.

| Journey | Distance | Duration | Route vertices | Minimum visibility |
|---|---:|---:|---:|---:|
| Narnaul → Jaipur | 154.8 km | 115 min | 1,855 | 9,720 m |
| Kotputli → Delhi | 168.3 km | 134 min | 2,157 | 7,500 m |
| Jaipur → Udaipur | 398.6 km | 294 min | 4,320 | 11,040 m |
| Mumbai → Pune | 147.0 km | 121 min | 2,591 | 14,640 m |
| Delhi → Chandigarh | 259.5 km | 192 min | 1,936 | 6,820 m |
| Bengaluru → Mysuru | 141.5 km | 117 min | 1,948 | 20,360 m |

All six had complete segment visibility, different geometry, arrival times and weather, and 19 departure comparisons. Visibility stayed above the 2 km score threshold at the selected departure. All six scored zero and selected the first equally low-risk window; the system does not force different recommendations. A deterministic changing-weather test verifies a later recommendation and a fall in dense exposure.

- Backend: run pytest from backend. Additional cases verify Google autocomplete/Details session continuity, Hindi, route alternatives, mixed-provider rejection, absent-key errors and transliteration. Google HTTP responses are mocked. No billed Google request or authenticated Maps JavaScript rendering was tested.
- Run check_journeys.py and check_search.py from backend with the virtual environment for opt-in, paced live tests. The ten English examples returned suggestions, as did नारनौल and जयपुर. Category-aware search returned Jaipur Junction and Indira Gandhi International Airport.
- Production Playwright checks: dashboard regression, keyboard selection, recent/saved list, swapped route, click-to-pick, permission-granted geolocation, Hindi results, no horizontal overflow. Run npm run test:places and node check-alternative.mjs from frontend against the local servers. In the 390 px alternative test, the original demo Jaipur pin to Udaipur returned 396.4 km; selecting the alternative returned 400.1 km with a different polyline and refreshed weather. Public route availability can change.
- [Search suggestions](search.png) · [Live route](live-route.png) · [Google configuration](google-maps.md).
