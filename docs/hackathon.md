# AWS Winter Hackathon 2026 · WeMakeDevs

## Submission description

DHUNDH helps travellers on India's Jaipur–Delhi NH48 corridor compare departures by forecast visibility along the journey, rather than relying on the weather at either endpoint. It combines OSRM road geometry, arrival-time matching and hourly Open-Meteo forecasts. A map, animated fog and a draggable timeline show where low visibility is expected and how the route changes with departure. An explainable exposure index, coverage and unverified community observations keep evidence separate from simulation. The project includes a reproducible offline-weather demo and an AWS SAM architecture for Lambda, API Gateway, DynamoDB, S3 and CloudWatch with Amplify hosting.

## Three-minute walkthrough

**0:00–0:25 — The problem.** Open Route Intelligence. “Jaipur and Delhi can both be clear while a driver encounters dense fog halfway along NH48. Checking only the endpoints misses that stretch.” Point out the demo badge and 05:30 departure.

**0:25–0:55 — The corridor.** Click Kotputli. “This is a simulated winter morning. The minimum is 120 metres and 46 km of the journey are in dense fog.” Show humidity, ETA and the source. Switch to Visibility, then Fog Density.

**0:55–1:30 — Change one decision.** Drag the optimizer to 08:30. Pause while the fog clears and colours change. “In this scenario the exposure score falls from 78 to 15. It is an index, not a crash probability. We compare consecutive departures rather than promising one safe instant.”

**1:30–1:55 — Travel the route.** Return to 05:30. Play the simulated journey, choose 4×, enable Follow and pause near the fog. End the simulation and fit the route.

**1:55–2:20 — Local context.** Compare two hourly forecasts. Open Community Reports and filter to Kotputli. Explain that user reports are unverified, expire after two hours and do not override model forecasts. Bookmark the trip.

**2:20–2:45 — Live evidence.** Click Demo Mode to request a live analysis. Point out provider distance, timestamp and data coverage. If offline, explain the visible failure and explicitly stay in demo. Never present simulated values as current.

**2:45–3:00 — Architecture.** Show the architecture diagram. Explain that Amplify serves React and API Gateway invokes FastAPI on Lambda. The active store is temporary SQLite. DynamoDB, S3 and CloudWatch alarms are defined in the optional SAM stack, not verified as active. Close with the advisory: “Forecast estimates only. Actual road visibility may vary. Follow official advisories and road conditions.”