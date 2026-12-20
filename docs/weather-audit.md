# DHUNDH weather audit — 20 December 2026 IST

## Diagnosis

The planner accepted departures through 45 days but the engine skipped requests starting beyond day 16 and supplied empty rows. It selected the horizon by departure rather than checkpoint arrival. In a direct [Open-Meteo forecast](https://open-meteo.com/en/docs) probe, 16 days succeeded and 17 returned “Allowed range 0 to 16”. Today counts as day one. The day-7 split is a product uncertainty warning, not a second provider or a guaranteed accuracy threshold.

The original engine already sent distinct longitude/latitude pairs and used local hourly strings. No evidence of a single shared route coordinate was found. The original lookup could compare an aware timestamp without normalizing it, and assumed ordered provider locations. The new matcher converts offsets to IST, requests Asia/Kolkata directly (no second offset), checks returned offsets and reorders indexed batches. Open-Meteo omits ID zero in real responses. Segment arrival and matched hour are both retained; stop arrivals are separate from reading times. OSRM edge timings take precedence over proportional distance. Sparse geometry can select the same vertex twice, and nearby coordinates may share a model cell.

Repeated visibility is not necessarily a bug. A direct Jammu archive query for 4 January 2025 returned 24,140 m for 24 consecutive hours despite changing humidity. The old visibility-only score clipped everything at or above 2 km to zero. The [new score](algorithm.md) preserves genuine repeats and considers saturation and wind without any calendar or clock bonus. A zero is still possible and does not mean safe driving.

## Evidence and limitations

- Days 1–7: hourly model forecast. Days 8–16: the same service, explicitly extended and more uncertain. No horizon extrapolation. If in-range weather fails, unaffected batches remain usable and missing evidence stays grey.
- Beyond the horizon: [Open-Meteo Historical Forecast API](https://open-meteo.com/en/docs/historical-forecast-api), archived model output, not station observations. Same coordinates and local hour, up to 14 samples across two previous seasons. High uncertainty: small correlated samples, model changes and grid resolution limit reliability. Low visibility may reflect dust, smoke or precipitation. The score is neither fog probability nor a validated safety classification. Recheck closer to departure.
- Cache identity includes endpoint, ordered coordinates, hourly variables, timezone and dates; forecast keys also include the IST issue day. Forecast TTL 15 minutes, archives seven days. Google route reuse also checks pin coordinates. Failed batches are not cached. Existing storage may skip oversized DynamoDB entries. Multiple batches add latency and provider quota usage; check commercial terms before scaling.
- Coverage is scored segment share. Historical readings omit future temperature, wind, visibility and other measurements; dense kilometres are null if any segment lacks visibility. On mixed journeys minimum visibility describes only known forecast samples. Point forecast endpoints remain forecast-only. Route analysis and optimization carry source, sample count and risk per checkpoint. Demo remains scripted.

## Jammu → Jaipur integration results

Public OSRM, car, 32.7266 N 74.8570 E to 26.9124 N 75.7873 E. 786.7 km, 615 minutes, 99 segment samples plus seven displayed stops. Each row starts 04:00 IST. All had 19 options and 100% segment risk coverage. Results are snapshots, not travel advice.

| Date | Evidence | Score /100 | Minimum visibility | Lowest mean two-hour window IST |
|---|---|---:|---:|---|
| 21 Dec 2026 | Forecast | 14 | 4,020 m | 07:00–09:00 |
| 4 Jan 2027 | Extended forecast | 0 | 16,280 m | 04:00–06:00 |
| 10 Jan 2027 | Historical estimate | 33 | unavailable | 08:30–10:30 |
| 21 Jan 2027 | Historical estimate | 21 | unavailable | 08:00–10:00 |

On 4 January the Jammu forecast at 04:00 was 12.2 °C, dew point 1.9 °C, RH 51%, wind 7.4 km/h, visibility 16,330 m. The dry spread explains a zero there. All seven historical stops had 14 valid samples each on both dates. Results change with model runs and route selection.

## Verification and release

Run python -m pytest -q and python check_winter.py from backend with TABLE and BUCKET unset. The second command is a dated public integration check, valid only while these dates are future and within the planner window. Deterministic tests cover mixed horizons, UTC rollover, missing weather, batch order, cache separation and historical optimization. From frontend run npm run build and npm test with local API and Vite running (set SKIP_SCREENSHOTS=1 to avoid updating reference images). Verified 19 backend tests, production build and Playwright dashboard checks including day 45 and five viewport widths. No AWS runtime test was performed.

The local dhundh-backend.zip contains staged app code and unchanged Python 3.12 Linux x86_64 dependencies. ZIP CRC and app contents checked; SHA-256 B6169B6F86CDE1B892D2A566929FD58A011AFDCE3400E9CEE3C5EDF61FEA3694. Generated packages are ignored by Git.

After approval only: verify runtime, architecture and app.main.handler, retain the previous Lambda version and frontend revision, then upload the ZIP as a code-only update to the existing function or follow the [SAM deployment guide](deployment.md). No schema, IAM or new services are required. Ensure outbound HTTPS to both providers. HISTORICAL_WEATHER_URL optionally overrides the archive endpoint. Release the matching frontend via the approved Amplify branch with the existing API URL. Smoke-test short, extended, historical, mixed and unavailable cases, monitor duration, provider failures and cache size, and revert both versions if validation fails.
