"""Keep place search, route geometry and map provenance paired."""

import asyncio, os, re, time
from typing import Literal
from uuid import UUID
from urllib.parse import quote
import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, ConfigDict
from datetime import datetime, timezone
from contextlib import closing
from .storage import db
from pathlib import Path
from dotenv import dotenv_values

router = APIRouter(prefix="/api/places")
Provider = Literal["open", "google"]


class Point(BaseModel):
    lat: float = Field(ge=6, le=38)
    lng: float = Field(ge=68, le=98)
    name: str = Field(min_length=1, max_length=300)
    provider: Literal["open", "google", "pin"]
    id: str = Field("", max_length=512, pattern=r"^[\w.:-]*$")

    def pair(self):
        return [self.lng, self.lat]


class Search(BaseModel):
    provider: Provider
    token: UUID
    model_config = ConfigDict(str_strip_whitespace=True)
    input: str = Field(min_length=3, max_length=220)


class Details(BaseModel):
    id: str = Field(min_length=1, max_length=512, pattern=r"^[\w-]+$")
    token: UUID | None = None
    language: Literal["hi", "en"] = "en"


def demo_key():
    key = os.getenv("GOOGLE_MAPS_DEMO_KEY")
    if key is None:
        key = dotenv_values(
            Path(__file__).resolve().parents[2] / ".env", interpolate=False
        ).get("GOOGLE_MAPS_DEMO_KEY")
    return (key or "").strip()


@router.get("/config")
def config():
    if demo_key():
        return {"google": True, "demoKey": True}
    return {"google": bool(os.getenv("GOOGLE_MAPS_SERVER_API_KEY", "").strip())}


def reserve(service):
    # Per-installation guard; no API keys, search strings or Google results stored.
    day = datetime.now(timezone.utc).date().isoformat()
    with closing(db()) as conn, conn:
        conn.execute(
            "CREATE TABLE IF NOT EXISTS demo_usage(day TEXT,service TEXT,used INTEGER,PRIMARY KEY(day,service))"
        )
        cursor = conn.execute(
            "INSERT INTO demo_usage VALUES(?,?,1) ON CONFLICT(day,service) DO UPDATE SET used=used+1 WHERE used<100",
            (day, service),
        )
        if not cursor.rowcount:
            raise HTTPException(
                429,
                f"Daily {service} demo limit reached. Use the open map or try tomorrow.",
            )


async def google(url, mask, body=None, params=None):
    demo = demo_key()
    key = demo or os.getenv("GOOGLE_MAPS_SERVER_API_KEY", "").strip()
    if demo:
        reserve(
            "Routes" if url.startswith("https://routes.googleapis.com/") else "Places"
        )
    if not key:
        raise HTTPException(
            503, "Google server key unavailable. Check provider configuration."
        )
    async with httpx.AsyncClient(timeout=10) as client:
        res = await client.request(
            "POST" if body else "GET",
            url,
            headers={"X-Goog-Api-Key": key, "X-Goog-FieldMask": mask},
            json=body,
            params=params,
        )
        if res.status_code == 429:
            raise HTTPException(
                429, "Google quota reached. Use the open map or try tomorrow."
            )
        if res.status_code >= 400:
            raise HTTPException(
                502,
                f"Google Maps request failed ({res.status_code}). Check the key, supported features and quota.",
            )
        return res.json()


class Google:
    async def search(self, q):
        language = "hi" if re.search("[ऀ-ॿ]", q.input) else "en"
        data = await google(
            "https://places.googleapis.com/v1/places:autocomplete",
            "suggestions.placePrediction.placeId,suggestions.placePrediction.structuredFormat,suggestions.placePrediction.types,suggestions.placePrediction.text",
            dict(
                input=q.input,
                languageCode=language,
                regionCode="in",
                includedRegionCodes=["in"],
                sessionToken=str(q.token),
            ),
        )
        out = []
        for item in data.get("suggestions", []):
            p = item.get("placePrediction")
            if not p:
                continue
            f = p.get("structuredFormat", {})
            out.append(
                dict(
                    provider="google",
                    id=p["placeId"],
                    name=f.get("mainText", p["text"])["text"],
                    address=f.get("secondaryText", {}).get("text", ""),
                    kind=" ".join(p.get("types", [])),
                    language=language,
                )
            )
        return out

    async def routes(self, points, request):
        def waypoint(p):
            if p.provider == "google" and p.id:
                return {"placeId": p.id}
            return {"location": {"latLng": {"latitude": p.lat, "longitude": p.lng}}}

        data = await google(
            "https://routes.googleapis.com/directions/v2:computeRoutes",
            "routes.distanceMeters,routes.duration,routes.polyline.geoJsonLinestring,routes.description,routes.warnings",
            dict(
                origin=waypoint(points[0]),
                destination=waypoint(points[1]),
                travelMode="DRIVE",
                routingPreference="TRAFFIC_UNAWARE",
                computeAlternativeRoutes=True,
                polylineQuality="HIGH_QUALITY",
                polylineEncoding="GEO_JSON_LINESTRING",
                regionCode="in",
            ),
        )
        return [
            dict(
                distance=r["distanceMeters"],
                duration=float(r["duration"].rstrip("s")),
                geometry=r["polyline"]["geoJsonLinestring"],
                legs=[],
                description=r.get("description", ""),
                warnings=r.get("warnings", []),
            )
            for r in data.get("routes", [])
        ]


@router.post("/details")
async def details(q: Details):
    params = {"languageCode": q.language}
    if q.token:
        params["sessionToken"] = str(q.token)
    p = await google(
        "https://places.googleapis.com/v1/places/" + quote(q.id, safe=""),
        "id,formattedAddress,location,addressComponents,attributions",
        params=params,
    )
    parts = {
        t: c["longText"] for c in p.get("addressComponents", []) for t in c["types"]
    }
    return dict(
        provider="google",
        id=p["id"],
        address=p["formattedAddress"],
        name=p["formattedAddress"].split(",")[0],
        lat=p["location"]["latitude"],
        lng=p["location"]["longitude"],
        city=parts.get("locality") or parts.get("administrative_area_level_3"),
        state=parts.get("administrative_area_level_1"),
        country=parts.get("country"),
        attributions=p.get("attributions", []),
        language=q.language,
    )


# Romanize Devanagari where an OSM index lacks native-language names.
def romanize(text):
    cons = dict(
        zip(
            "कखगघङचछजझञटठडढणतथदधनपफबभमयरलवशषसह",
            "k kh g gh n ch chh j jh n t th d dh n t th d dh n p ph b bh m y r l v sh sh s h".split(),
        )
    )
    vowels = dict(
        zip(
            "अआइईउऊएऐओऔािीुूेैोौंँ",
            "a a i i u u e ai o au a i i u u e ai o au n n".split(),
        )
    )
    result = ""
    for i, c in enumerate(text):
        following = text[i + 1 : i + 2]
        if c in cons:
            result += cons[c]
            if following in cons and (i == 0 or text[i - 1] not in vowels):
                result += "a"
        elif c not in "़्":
            result += vowels.get(c, c)
    return re.sub(r"aya(?=[^aeiou])", "ai", result)


class Gate:
    def __init__(self):
        self.lock = asyncio.Lock()
        self.last = 0

    async def wait(self):
        async with self.lock:
            await asyncio.sleep(max(0, 1.05 + self.last - time.monotonic()))
            self.last = time.monotonic()


class Open:
    def __init__(self):
        self.geocode = Gate()
        self.route = Gate()
        self.cache = {}

    async def search(self, q):
        text = q.input.strip()
        if text in self.cache and self.cache[text][0] > time.time():
            return self.cache[text][1]
        async with httpx.AsyncClient(
            timeout=9, headers={"User-Agent": "DHUNDH/1.0 (India route planner)"}
        ) as client:

            async def fetch(query, **params):
                await self.geocode.wait()
                r = await client.get(
                    os.getenv("PHOTON_URL", "https://photon.komoot.io/api/"),
                    params=dict(q=query, countrycode="IN", limit=7, **params),
                )
                r.raise_for_status()
                return r.json()["features"]

            features = []
            # Station and airport names often differ from the municipality.
            match = re.fullmatch(
                r"(.+?)\s+(airport|railway station|train station)", text, re.I
            )
            if match:
                city = match.group(1)
                if match.group(2).lower() == "airport":
                    nearby = await fetch(city)
                    if nearby:
                        x, y = nearby[0]["geometry"]["coordinates"]
                        features = await fetch(
                            "Airport",
                            osm_tag="aeroway:aerodrome",
                            lat=y,
                            lon=x,
                            location_bias_scale=0.9,
                            bbox=f"{x-1},{y-1},{x+1},{y+1}",
                        )
                else:
                    features = await fetch(city, osm_tag="railway:station")
            if not features:
                for query in dict.fromkeys([text, romanize(text)]):
                    features = await fetch(query)
                    if features:
                        break
        out = []
        for f in features:
            p = f["properties"]
            if p.get("countrycode", "").upper() != "IN":
                continue
            lng, lat = f["geometry"]["coordinates"]
            name = (
                p.get("name")
                or " ".join(filter(None, [p.get("housenumber"), p.get("street")]))
                or p.get("city")
            )
            if not name:
                continue
            address = ", ".join(
                dict.fromkeys(
                    x
                    for x in [
                        p.get(k)
                        for k in (
                            "street",
                            "district",
                            "city",
                            "county",
                            "state",
                            "postcode",
                            "country",
                        )
                    ]
                    if x and x != name
                )
            )
            out.append(
                dict(
                    provider="open",
                    id=str(p["osm_type"]) + str(p["osm_id"]),
                    name=name,
                    address=address,
                    lat=lat,
                    lng=lng,
                    city=p.get("city", name if p.get("type") == "city" else None),
                    state=p.get("state"),
                    country=p.get("country"),
                    kind=p.get("osm_value", ""),
                )
            )
        first = text.split(",")[0].strip().casefold()
        out.sort(
            key=lambda p: (
                p["name"].casefold() != first,
                p["kind"] not in ("city", "town", "village"),
            )
        )
        if len(self.cache) >= 256:
            self.cache.pop(next(iter(self.cache)))
        self.cache[text] = (time.time() + 600, out)
        return out

    async def routes(self, points, request):
        await self.route.wait()
        url = os.getenv(
            "ROUTER_URL", "https://router.project-osrm.org/route/v1/driving/"
        ) + ";".join(f"{p.lng:.6f},{p.lat:.6f}" for p in points)
        return (
            await request(
                url,
                dict(
                    overview="full",
                    geometries="geojson",
                    annotations="duration",
                    alternatives="true",
                ),
            )
        )["routes"]


providers = {"open": Open(), "google": Google()}


@router.post("/autocomplete")
async def autocomplete(q: Search):
    return await providers[q.provider].search(q)
