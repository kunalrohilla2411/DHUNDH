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
        if not self.demo and not timedelta(0) < self.departure - datetime.now(
            IST
        ).replace(tzinfo=None) <= MAX_ADVANCE:
            raise ValueError("Choose a future departure within 45 days (IST)")
        return self


class Reading(BaseModel):
    time: str
    temp: float | None
    humidity: float | None
    dew: float | None
    wind: float | None
    direction: float | None
    vis: float | None
    rain: float | None
    cloud: float | None


class Segment(BaseModel):
    index: int
    vis: float | None
    time: str


class Option(BaseModel):
    time: str
    readings: list[Reading]
    arrival: list[str]
    segments: list[Segment]
    coverage: int
    risk: int | None
    minimum: float | None
    dense: int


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
    if len(points) > 40:
        batches = [points[i : i + 40] for i in range(0, len(points), 40)]
        results = await asyncio.gather(*(weather(b) for b in batches))
        return dict(
            rows=[row for part in results for row in part["rows"]],
            fetched=min(r["fetched"] for r in results),
        )
    digest = hashlib.sha256(str(points).encode()).hexdigest()
    k = f"weather:{FORECAST_DAYS}:{datetime.now(IST).date()}:{digest}"
    cached = get(k)
    if cached:
        return cached
    params = {
        key: ",".join(f"{p[i]:.4f}" for p in points)
        for i, key in enumerate(["longitude", "latitude"])
    }
    result = await request(
        os.getenv("WEATHER_URL", "https://api.open-meteo.com/v1/forecast"),
        dict(
            **params, hourly=fields, timezone="Asia/Kolkata", forecast_days=FORECAST_DAYS
        ),
    )
    rows = []
    for loc in result if isinstance(result, list) else [result]:
        h = loc["hourly"]
        rows.append(
            [
                dict(
                    time=t,
                    **{
                        k: h[f][j] if f in h and j < len(h[f]) else None
                        for k, f in zip(keys, fields.split(","))
                    },
                )
                for j, t in enumerate(h["time"])
            ]
        )
    if len(rows) != len(points):
        raise ValueError("Incomplete forecast")
    data = dict(rows=rows, fetched=time.time())
    put(k, data, 900)
    return data


def match(rows, t):
    target = (t + timedelta(minutes=30)).strftime("%Y-%m-%dT%H:00")
    return next(
        (r for r in rows if r["time"] == target),
        dict(time=target, **dict.fromkeys(keys)),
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
    if q.demo or outside:
        data = dict(fetched=time.time(), rows=[[] for _ in samples + stops])
    else:
        data = await weather([line[j] for j in samples + stops])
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
            readings = [match(row, eta(j)) for row, j in zip(data["rows"][n:], stops)]
            segments = [match(row, eta(j)) for row, j in zip(data["rows"], samples)]
        vs = [r["vis"] for r in segments if r["vis"] is not None]
        options.append(
            dict(
                time=t.isoformat(),
                readings=readings,
                arrival=[eta(j).isoformat() for j in stops],
                segments=[
                    dict(index=j, vis=r["vis"], time=r["time"])
                    for j, r in zip(samples, segments)
                ],
                coverage=round(len(vs) * 100 / n),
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
                        else round(sum(risk(v) for v in vs) / len(vs)) if vs else None
                    )
                ),
                minimum=min(
                    vs + [r["vis"] for r in readings if r["vis"] is not None],
                    default=None,
                ),
                dense=round(
                    km * sum(v < 200 for v in vs) / n * (0.828 if q.demo else 1)
                ),
            )
        )
    best = min(
        (
            i for i in range(len(options) - 4)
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
            else ("Forecast unavailable / " if outside else "Open-Meteo / ")
            + ("Google Maps" if q.provider == "google" else "OSRM")
        ),
    )
