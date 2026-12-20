import logging
import json, math, os, time, asyncio, httpx, hashlib
from datetime import datetime, timedelta, timezone
from pathlib import Path
from pydantic import BaseModel, Field, model_validator
from typing import Literal
from itertools import accumulate
from .storage import get, put
from .providers import Point, Provider, providers
from bisect import bisect_left
from fastapi import HTTPException

IST = timezone(timedelta(hours=5, minutes=30))
MAX_ADVANCE = timedelta(days=45)
FORECAST_DAYS = 16  # Open-Meteo counts today as day one.
raw = json.loads((Path(__file__).parent / "data/nh.json").read_text(encoding="utf8"))
names = "Jaipur Shahpura Kotputli Behror Neemrana Gurugram Delhi".split()
coords = [w["location"] for w in raw["waypoints"]]
fields = "temperature_2m,relative_humidity_2m,dew_point_2m,wind_speed_10m,wind_direction_10m,visibility,precipitation,cloud_cover"
keys = "temp humidity dew wind direction vis rain cloud".split()


class Trip(BaseModel):
    endpoints: tuple[Point, Point] | None = None
    provider: Provider = "open"
    alternative: int = Field(0, ge=0, le=4)
    start: int = Field(0, ge=0, le=6)
    end: int = Field(6, ge=0, le=6)
    departure: datetime = datetime(2026, 12, 18, 5, 30)
    vehicle: Literal["SUV / Car", "Motorcycle", "Truck", "Bus"] = "SUV / Car"
    demo: bool = True

    @model_validator(mode="after")
    def validate_trip(self):
        if self.endpoints:
            if self.demo or any(
                p.provider not in ("pin", self.provider) for p in self.endpoints
            ):
                raise ValueError("Incompatible location provider")
            if distance(*(p.pair() for p in self.endpoints)) < 0.01:
                raise ValueError("Choose two different locations")
        elif self.provider == "google":
            raise ValueError("Google routing requires two endpoints")
        elif self.start == self.end:
            raise ValueError("Choose different stops")
        if self.departure.tzinfo:
            self.departure = self.departure.astimezone(IST).replace(tzinfo=None)
        if (
            not self.demo
            and not timedelta(0)
            < self.departure - datetime.now(IST).replace(tzinfo=None)
            <= MAX_ADVANCE
        ):
            raise ValueError("Choose a future departure within 45 days (IST)")
        return self


class Evidence(BaseModel):
    source: str = "Simulation"
    risk: int | None = None
    samples: int = 0
    low_visibility_frequency: float | None = None


class Reading(Evidence):
    time: str
    temp: float | None
    humidity: float | None
    dew: float | None
    wind: float | None
    direction: float | None
    vis: float | None
    rain: float | None
    cloud: float | None


class Segment(Evidence):
    index: int
    vis: float | None
    time: str
    arrival: str


class Option(BaseModel):
    time: str
    readings: list[Reading]
    arrival: list[str]
    segments: list[Segment]
    sources: list[str] = []
    coverage: int
    risk: int | None
    minimum: float | None
    dense: int | None


class Alternative(BaseModel):
    km: float
    minutes: int
    description: str
    line: list[list[float]]


class Analysis(BaseModel):
    corridor: str = "demo"
    provider: str = "demo"
    labels: list[str] = []
    alternatives: list[Alternative] = []
    warnings: list[str] = []
    line: list[list[float]]
    stops: list[int]
    km: float
    minutes: int
    options: list[Option]
    recommended: int | None
    fetched: float
    source: str


def distance(a, b):
    return 111.2 * math.hypot((a[0] - b[0]) * math.cos(math.radians(a[1])), a[1] - b[1])


def nearest(line, p):
    return min(range(len(line)), key=lambda i: distance(line[i], p))


def risk(v):
    if v is None:
        return None
    return max(0, min(100, 100 * math.log(2000 / max(1, v)) / math.log(20)))


def demo(i, t):
    h = t.hour + t.minute / 60
    curve = [
        45,
        36,
        25,
        12,
        28,
        94,
        65,
        48,
        22,
        12,
        12,
        19,
        31,
        25,
        19,
        14,
        12,
        18,
        24,
        30,
        35,
        38,
        42,
        46,
        45,
    ]
    r = curve[int(h)] + (curve[int(h) + 1] - curve[int(h)]) * (h % 1)
    if 8.5 <= h <= 10.5:
        r = 15
    elif 5 <= h <= 6:
        r = 94 - 32 * (h - 5)
    v = round([2500, 400, 120, 180, 320, 1200, 2100][i] * math.exp((78 - r) / 26))
    return dict(
        time=t.isoformat(),
        temp=11 + abs(i - 2) + round((78 - r) / 12),
        humidity=94 - abs(i - 2) * 3 - round((78 - r) / 5),
        dew=10,
        wind=4 + i - 2,
        direction=45,
        vis=min(12000, v),
        rain=0,
        cloud=78,
        risk=round(r),
    )


limit = asyncio.Semaphore(4)


async def request(url, params):
    async with limit:
        async with httpx.AsyncClient(
            timeout=10, headers={"User-Agent": "DHUNDH/1.0 (India route planner)"}
        ) as c:
            res = await c.get(url, params=params)
            res.raise_for_status()
            return res.json()


async def weather(points):
    return await fetch_weather(points)


async def fetch_weather(points, period=None):
    if len(points) > 40:
        parts = await asyncio.gather(
            *(
                fetch_weather(points[i : i + 40], period)
                for i in range(0, len(points), 40)
            )
        )
        return dict(
            rows=[row for part in parts for row in part["rows"]],
            fetched=min(part["fetched"] for part in parts),
        )
    params = {
        key: ",".join(f"{p[i]:.5f}" for p in points)
        for i, key in enumerate(["longitude", "latitude"])
    }
    params.update(hourly=fields, timezone="Asia/Kolkata")
    if period:
        url = os.getenv(
            "HISTORICAL_WEATHER_URL",
            "https://historical-forecast-api.open-meteo.com/v1/forecast",
        )
        params.update(start_date=str(period[0]), end_date=str(period[1]))
    else:
        url = os.getenv("WEATHER_URL", "https://api.open-meteo.com/v1/forecast")
        params.update(forecast_days=FORECAST_DAYS)
    day = None if period else str(datetime.now(IST).date())
    digest = hashlib.sha256(json.dumps([url, params, day]).encode()).hexdigest()
    k = "weather:v2:" + digest
    cached = get(k)
    if cached:
        return cached
    try:
        result = await request(url, params)
        locations = result if isinstance(result, list) else [result]
        if len(locations) != len(points):
            raise ValueError("Incomplete batch")
        if any("location_id" in loc for loc in locations):
            locations.sort(key=lambda loc: loc.get("location_id", 0))
            if [loc.get("location_id", 0) for loc in locations] != list(
                range(len(points))
            ):
                raise ValueError("Invalid location identifiers")
        rows = []
        for loc in locations:
            if loc.get("utc_offset_seconds", 19800) != 19800:
                raise ValueError("Unexpected timezone")
            h = loc["hourly"]
            series = []
            for j, stamp in enumerate(h["time"]):
                row = dict(time=stamp, source="Historical" if period else "Forecast")
                for key, field in zip(keys, fields.split(",")):
                    values = h.get(field) or []
                    value = values[j] if j < len(values) else None
                    if not isinstance(value, (int, float)) or not math.isfinite(value):
                        value = None
                    elif (key in ("vis", "wind") and value < 0) or (
                        key == "humidity" and not 0 <= value <= 100
                    ):
                        value = None
                    row[key] = value
                series.append(row)
            rows.append(series)
    except (httpx.HTTPError, KeyError, ValueError, TypeError, AttributeError) as exc:
        logging.warning(
            "%s batch unavailable: %s",
            "Archive" if period else "Forecast",
            type(exc).__name__,
        )
        return dict(rows=[[] for _ in points], fetched=time.time())
    data = dict(rows=rows, fetched=time.time())
    put(k, data, 604800 if period else 900)
    return data


def hour(t):
    if t.tzinfo:
        t = t.astimezone(IST).replace(tzinfo=None)
    return (t + timedelta(minutes=30)).replace(minute=0, second=0, microsecond=0)


def match(rows, t):
    target = hour(t).isoformat(timespec="minutes")
    return next(
        (r for r in rows if r["time"] == target),
        dict(time=target, source="Insufficient", **dict.fromkeys(keys)),
    )


def score(row):
    exposure = risk(row.get("vis"))
    if any(row.get(k) is None for k in ("humidity", "temp", "dew", "wind")):
        return exposure

    def unit(x):
        return max(0, min(1, x))

    moisture = unit((row["humidity"] - 75) / 25)
    saturation = unit(1 - (row["temp"] - row["dew"]) / 5)
    calm = unit(1 - row["wind"] / 20)
    potential = 70 * math.sqrt(moisture * saturation) * (0.25 + 0.75 * calm)
    return max(exposure or 0, potential)


def anniversary(t, years):
    try:
        return t.replace(year=t.year - years)
    except ValueError:  # 29 February
        return t.replace(year=t.year - years, day=28)


def estimate(row, t, archives, index, today):
    target = hour(t)
    value = score(row)
    if value is not None:
        source = (
            "Extended forecast" if (target.date() - today).days >= 7 else "Forecast"
        )
        return dict(row, risk=round(value), source=source)
    scores, visibility = [], []
    for years, locations in enumerate(archives, 1):
        center = anniversary(target, years)
        for offset in range(-3, 4):
            stamp = (center + timedelta(days=offset)).isoformat(timespec="minutes")
            sample = locations[index].get(stamp, {})
            value = score(sample)
            if value is not None:
                scores.append(value)
                if sample.get("vis") is not None:
                    visibility.append(sample["vis"])
    if len(scores) < 5:
        return dict(row, source="Insufficient", risk=None)
    frequency = (
        sum(v < 1000 for v in visibility) / len(visibility)
        if len(visibility) >= 5
        else None
    )
    mean = sum(scores) / len(scores)
    if frequency is not None:
        mean = 0.75 * mean + 25 * frequency
    return dict(
        time=row["time"],
        **dict.fromkeys(keys),
        source="Historical estimate",
        samples=len(scores),
        low_visibility_frequency=frequency,
        risk=round(mean),
    )


async def analyze(q: Trip):
    ids = list(
        range(
            q.start,
            q.end + (1 if q.end > q.start else -1),
            1 if q.end > q.start else -1,
        )
    )
    points = [coords[i] for i in ids]
    routes = []
    labels = [names[i] for i in ids]
    factor = {"SUV / Car": 1, "Motorcycle": 1.08, "Truck": 1.35, "Bus": 1.2}[q.vehicle]
    if q.demo:
        full = raw["routes"][0]["geometry"]["coordinates"]
        a, b = [nearest(full, p) for p in (points[0], points[-1])]
        line = full[min(a, b) : max(a, b) + 1]
        if a > b:
            line.reverse()
        legs = raw["routes"][0]["legs"]
        ratio = sum(l["distance"] for l in legs[min(ids) : max(ids)]) / sum(
            l["distance"] for l in legs
        )
        km, minutes = 270 * ratio, 312 * ratio * factor
    else:
        endpoints = q.endpoints or [
            Point(lat=coords[i][1], lng=coords[i][0], name=names[i], provider="pin")
            for i in (q.start, q.end)
        ]
        routes = (await providers[q.provider].routes(endpoints, request))[:5]
        if len(routes) <= q.alternative:
            raise HTTPException(
                422, "No driving route available. Try another endpoint or route."
            )
        route = routes[q.alternative]
        labels = [p.name for p in endpoints]
        line = route["geometry"]["coordinates"]
        km, minutes = route["distance"] / 1000, route["duration"] / 60 * factor
    if len(line) < 2 or km <= 0:
        raise HTTPException(422, "Choose distinct routable locations")
    stops = [nearest(line, p) for p in points] if q.demo else [0, len(line) - 1]
    ds = [0.0]
    for a, b in zip(line, line[1:]):
        ds.append(ds[-1] + distance(a, b))
    elapsed = ds
    if not q.demo:
        durations = [
            d
            for leg in route["legs"]
            for d in leg.get("annotation", {}).get("duration", [])
        ]
        if len(durations) == len(line) - 1 and sum(durations) > 0:
            elapsed = list(accumulate(durations, initial=0))
    n = math.ceil(km / 8)

    def at(fraction):
        target = fraction * ds[-1]
        j = min(len(ds) - 1, bisect_left(ds, target))
        return j - 1 if j and target - ds[j - 1] < ds[j] - target else j

    samples = [at((i + 0.5) / n) for i in range(n)]
    if not q.demo:
        count = min(6, max(1, round(km / 45)))
        stops = sorted(set(at(i / count) for i in range(count + 1)))
        labels = [
            labels[0],
            *[f"Km {km*ds[j]/ds[-1]:.0f}" for j in stops[1:-1]],
            labels[-1],
        ]
    now = datetime.now(IST).replace(tzinfo=None)
    outside = (q.departure.date() - now.date()).days >= FORECAST_DAYS
    locations = [line[j] for j in samples + stops]
    data = dict(fetched=time.time(), rows=[[] for _ in locations])
    archives = []
    if not q.demo:
        if not outside:
            data = await weather(locations)
        end = min(q.departure + timedelta(hours=9), now + MAX_ADVANCE) + timedelta(
            minutes=minutes
        )
        if hour(end).date() >= now.date() + timedelta(days=FORECAST_DAYS):
            periods = [
                (
                    anniversary(hour(q.departure), y).date() - timedelta(days=3),
                    anniversary(hour(end), y).date() + timedelta(days=3),
                )
                for y in (1, 2)
            ]
            history = await asyncio.gather(
                *(fetch_weather(locations, period) for period in periods)
            )
            if outside:
                data["fetched"] = min(batch["fetched"] for batch in history)
            archives = [
                [{r["time"]: r for r in series} for series in batch["rows"]]
                for batch in history
            ]
    options = []
    for k in range(19):
        t = q.departure + timedelta(minutes=30 * k)

        if not q.demo and t > now + MAX_ADVANCE:
            break

        def eta(j):
            return t + timedelta(minutes=minutes * elapsed[j] / elapsed[-1])

        if q.demo:
            readings = [demo(i, t) for i in ids]
            segments = [
                readings[
                    min(range(len(stops)), key=lambda i: abs(ds[stops[i]] - ds[j]))
                ]
                for j in samples
            ]
        else:
            evidence = []
            for i, j in enumerate(samples + stops):
                arrival = eta(j)
                row = match(data["rows"][i], arrival)
                history = (
                    archives
                    if (hour(arrival).date() - now.date()).days >= FORECAST_DAYS
                    else []
                )
                evidence.append(estimate(row, arrival, history, i, now.date()))
            segments, readings = evidence[:n], evidence[n:]
        scores = [r["risk"] for r in segments if r.get("risk") is not None]
        vs = [r["vis"] for r in segments if r["vis"] is not None]
        options.append(
            dict(
                time=t.isoformat(),
                readings=readings,
                arrival=[eta(j).isoformat() for j in stops],
                segments=[
                    dict(index=j, arrival=eta(j).isoformat(), **r)
                    for j, r in zip(samples, segments)
                ],
                sources=sorted(
                    {r.get("source", "Simulation") for r in segments + readings}
                ),
                coverage=(
                    100 if len(scores) == n else min(99, round(len(scores) * 100 / n))
                ),
                risk=(
                    readings[0]["risk"]
                    if q.demo and 2 in ids
                    else (
                        round(
                            min(
                                readings[0]["risk"],
                                max((risk(v) for v in vs), default=0) + 15,
                            )
                        )
                        if q.demo
                        else round(sum(scores) / len(scores)) if scores else None
                    )
                ),
                minimum=min(
                    vs + [r["vis"] for r in readings if r["vis"] is not None],
                    default=None,
                ),
                dense=(
                    round(km * sum(v < 200 for v in vs) / n * (0.828 if q.demo else 1))
                    if len(vs) == n
                    else None
                ),
            )
        )
    best = min(
        (
            i
            for i in range(len(options) - 4)
            if all(o["coverage"] == 100 for o in options[i : i + 5])
        ),
        key=lambda i: sum(o["risk"] for o in options[i : i + 5]),
        default=None,
    )
    return Analysis(
        corridor=(
            "demo"
            if q.demo
            else hashlib.sha256(
                str(
                    (
                        q.provider,
                        [(round(line[j][0], 3), round(line[j][1], 3)) for j in stops],
                    )
                ).encode()
            ).hexdigest()
        ),
        labels=labels,
        provider="demo" if q.demo else q.provider,
        alternatives=[
            Alternative(
                km=round(r["distance"] / 1000, 1),
                minutes=round(r["duration"] / 60 * factor),
                description=r.get("description", ""),
                line=r["geometry"]["coordinates"],
            )
            for r in routes
        ],
        warnings=[] if q.demo else route.get("warnings", []),
        line=line,
        stops=stops,
        km=round(km, 1),
        minutes=max(1, round(minutes)),
        options=options,
        recommended=best,
        fetched=data["fetched"],
        source=(
            "Simulation"
            if q.demo
            else (
                "Forecast unavailable / "
                if not any(o["coverage"] for o in options)
                else "Open-Meteo: "
                + " + ".join(
                    sorted({src for option in options for src in option["sources"]})
                )
                + " / "
            )
            + ("Google Maps" if q.provider == "google" else "OSRM")
        ),
    )
