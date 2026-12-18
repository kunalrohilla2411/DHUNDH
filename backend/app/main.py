from . import accounts
from fastapi import Depends
from fastapi import FastAPI, Request, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from mangum import Mangum
import logging, uuid
import os, time
from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field
from .engine import (
    IST,
    Analysis,
    Trip,
    Reading,
    analyze,
    coords,
    demo,
    match,
    names,
    weather,
)
from .storage import put
from .storage import reports, table

from .providers import router, providers, Search
from pathlib import Path
from dotenv import load_dotenv

# Read the private demo key on demand, including local edits after startup.
_demo_from_process = os.getenv("GOOGLE_MAPS_DEMO_KEY")
load_dotenv(Path(__file__).resolve().parents[2] / ".env")
if _demo_from_process is None:
    os.environ.pop("GOOGLE_MAPS_DEMO_KEY", None)
app = FastAPI(title="DHUNDH • India")
app.include_router(router)
app.include_router(accounts.router)
handler = Mangum(app, lifespan="off")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        origin.strip()
        for origin in os.getenv(
            "ORIGINS",
            "https://dhundh-lmnhya.amplify.app,"
            "http://localhost:5173,http://127.0.0.1:5173",
        ).split(",")
        if origin.strip()
    ],
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Content-Type", "Authorization"],
)
hits = {}


@app.middleware("http")
async def guard(req: Request, call_next):
    key = (
        req.client.host if req.client else "local",
        (
            req.url.path
            if req.url.path
            in ["/api/reports", "/api/route/analyze", "/api/route/optimize"]
            else "other"
        ),
        req.method,
    )
    now = time.time()
    if len(hits) > 2048:
        for old in [k for k, v in hits.items() if not v or v[-1] < now - 60]:
            hits.pop(old, None)
    hits[key] = [t for t in hits.get(key, []) if t > now - 60]
    if len(hits[key]) >= (5 if key[1] == "/api/reports" and key[2] == "POST" else 100):
        return JSONResponse({"detail": "Rate limit reached; retry in a minute"}, 429)
    hits[key].append(now)
    try:
        response = await call_next(req)
        if req.url.path.startswith(("/api/me", "/api/dev")):
            response.headers["Cache-Control"] = "no-store"
        return response
    except Exception:
        logging.error("Request failed: %s", key[1])
        return JSONResponse(
            {"detail": "Service unavailable. Retry or switch to Demo."}, 502
        )


@app.get("/api/health")
def health() -> dict:
    return {"ok": True, "storage": "DynamoDB" if table else "SQLite"}


@app.get("/api/locations/search")
async def search(q: str = Query("", max_length=220), demo: bool = False) -> list[dict]:
    if demo:
        return [
            dict(id=i, name=n, coordinates=coords[i])
            for i, n in enumerate(names)
            if q.lower() in n.lower()
        ]
    if len(q.strip()) < 3:
        return []
    return await providers["open"].search(
        Search(provider="open", token=uuid.uuid4(), input=q)
    )


@app.get("/api/demo/scenario")
async def scenario() -> Analysis:
    return await analyze(Trip())


@app.post("/api/route/analyze")
@app.post("/api/route/optimize")
async def route(q: Trip) -> Analysis:
    result = await analyze(q)
    if table and not q.demo and q.provider == "open":
        put(
            "analysis:" + uuid.uuid4().hex,
            dict(
                trip=q.model_dump(mode="json"),
                result=result.model_dump(exclude={"line"}),
            ),
            86400,
        )
    return result


class Forecast(BaseModel):
    rows: list[Reading]
    fetched: float | None = None
    source: str


@app.get("/api/forecast/point", response_model=Forecast)
async def point_forecast(
    lat: float = Query(ge=6, le=38), lng: float = Query(ge=68, le=98)
):
    data = await weather([[lng, lat]])
    return dict(rows=data["rows"][0], fetched=data["fetched"], source="Open-Meteo")


@app.get("/api/forecast", response_model=Forecast)
async def forecast(
    location: int = Query(2, ge=0, le=6), demo_mode: bool = False
) -> dict:
    if demo_mode:
        return dict(
            rows=[demo(location, datetime(2026, 12, 18, i)) for i in range(24)],
            source="Simulation",
        )
    data = await weather([coords[location]])
    return dict(rows=data["rows"][0], fetched=data["fetched"], source="Open-Meteo")


@app.get("/api/weather")
async def current(location: int = Query(2, ge=0, le=6)) -> Reading:
    return Reading(
        **match((await forecast(location, False))["rows"], datetime.now(IST))
    )


class Report(BaseModel):
    location: int = Field(ge=0, le=6)
    corridor: str = Field("demo", pattern=r"^(demo|[0-9a-f]{64})$")
    category: Literal["<100 m", "100–200 m", "200–500 m", "500+ m"]
    condition: Literal["Fog", "Mist", "Rain", "Clear"]
    description: str = Field("", max_length=240)


class Published(Report):
    timestamp: float
    source: str


@app.get("/api/reports")
def recent() -> list[Published]:
    return reports()


@app.post("/api/reports")
def submit(
    report: Report, user: accounts.User = Depends(accounts.current)
) -> Published:
    r = Published(
        **report.model_dump(), timestamp=time.time(), source="User • unverified"
    )
    accounts.record_report(user, r.model_dump())
    put("report:" + uuid.uuid4().hex, r.model_dump(), 7200)
    return r
