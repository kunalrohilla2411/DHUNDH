from datetime import datetime, timedelta
from uuid import uuid4
import pytest
from fastapi.testclient import TestClient
from app import engine, providers, main
from app.providers import Point
from pydantic import ValidationError


def test_google_contract(monkeypatch):
    token = str(uuid4())
    calls = []

    async def fake(url, mask, body=None, params=None):
        calls.append((url, mask, body, params))
        if url.endswith("autocomplete"):
            return {
                "suggestions": [
                    {
                        "placePrediction": {
                            "placeId": "ChIJ123",
                            "text": {"text": "जयपुर, राजस्थान"},
                            "structuredFormat": {
                                "mainText": {"text": "जयपुर"},
                                "secondaryText": {"text": "राजस्थान"},
                            },
                            "types": ["locality"],
                        }
                    }
                ]
            }
        if "places/" in url:
            return dict(
                id="ChIJ123",
                formattedAddress="Jaipur, Rajasthan, India",
                location=dict(latitude=26.92, longitude=75.8),
                addressComponents=[
                    dict(longText=value, types=[key])
                    for key, value in zip(
                        ["locality", "administrative_area_level_1", "country"],
                        ["Jaipur", "Rajasthan", "India"],
                    )
                ],
            )
        return {
            "routes": [
                dict(
                    distanceMeters=150000 + i * 1000,
                    duration="7200s",
                    polyline={
                        "geoJsonLinestring": {
                            "coordinates": [[75.8, 26.92], [76.1, 27.5], [76.11, 28.04]]
                        }
                    },
                )
                for i in range(2)
            ]
        }

    monkeypatch.setattr(providers, "google", fake)
    monkeypatch.setattr(main, "table", None)
    monkeypatch.setattr(engine, "weather", fixture_weather)
    with TestClient(main.app) as c:
        s = c.post(
            "/api/places/autocomplete",
            json=dict(input="जयपुर", provider="google", token=token),
        ).json()[0]
        assert s["name"] == "जयपुर" and s["address"] == "राजस्थान"
        d = c.post(
            "/api/places/details", json=dict(id=s["id"], token=token, language="hi")
        ).json()
        assert (d["city"], d["state"], d["country"], d["lat"]) == (
            "Jaipur",
            "Rajasthan",
            "India",
            26.92,
        )
        assert calls[0][2]["sessionToken"] == calls[1][3]["sessionToken"] == token
        assert (
            calls[0][2]["includedRegionCodes"] == ["in"]
            and calls[0][2]["languageCode"] == "hi"
        )
        r = c.post(
            "/api/route/analyze",
            json=dict(
                demo=False,
                provider="google",
                departure=when.isoformat(),
                endpoints=[d, dict(name="Pin", provider="pin", lat=28.04, lng=76.11)],
                alternative=1,
            ),
        ).json()
        assert (
            calls[-1][2]["origin"] == {"placeId": "ChIJ123"}
            and calls[-1][2]["computeAlternativeRoutes"]
        )
        assert (
            r["provider"] == "google" and r["km"] == 151 and len(r["alternatives"]) == 2
        )
        assert r["options"][0]["risk"] > r["options"][-1]["risk"]
        assert r["options"][0]["dense"] > 0 and r["options"][-1]["dense"] == 0
        assert r["recommended"] > 0


when = (datetime.now(engine.IST) + timedelta(hours=2)).replace(
    tzinfo=None, minute=0, second=0, microsecond=0
)


async def fixture_weather(points):
    return dict(
        fetched=1,
        rows=[
            [
                dict(
                    time=(when + timedelta(hours=h)).isoformat(timespec="minutes"),
                    temp=10 + h,
                    humidity=90,
                    dew=9,
                    wind=5,
                    direction=45,
                    vis=100 if h < 4 else 3500,
                    rain=0,
                    cloud=20,
                )
                for h in range(20)
            ]
            for p in points
        ],
    )


def test_reject_mixed_providers():
    a = Point(provider="google", name="A", id="abc", lat=25, lng=75)
    b = Point(provider="open", name="B", id="def", lat=28, lng=76)
    for provider in ["google", "open"]:
        with pytest.raises(ValidationError):
            engine.Trip(demo=False, provider=provider, departure=when, endpoints=[a, b])


def test_missing_google_key(monkeypatch):
    monkeypatch.setenv("GOOGLE_MAPS_DEMO_KEY", "")
    monkeypatch.delenv("GOOGLE_MAPS_SERVER_API_KEY", raising=False)
    with TestClient(main.app) as c:
        assert c.get("/api/places/config").json() == {"google": False}
        assert (
            c.post(
                "/api/places/autocomplete",
                json=dict(provider="google", input="Narnaul", token=str(uuid4())),
            ).status_code
            == 503
        )


def test_hindi():
    assert providers.romanize("नारनौल") == "narnaul"
    assert providers.romanize("जयपुर") == "jaipur"


def test_demo_key_budget_and_redaction(monkeypatch, tmp_path):
    import sqlite3

    secret = uuid4().hex
    monkeypatch.setenv("GOOGLE_MAPS_DEMO_KEY", secret)
    monkeypatch.setattr(
        providers, "db", lambda: sqlite3.connect(tmp_path / "budget.db")
    )
    assert providers.config() == {"google": True, "demoKey": True}
    for _ in range(100):
        providers.reserve("Places")
    with pytest.raises(providers.HTTPException) as error:
        providers.reserve("Places")
    assert error.value.status_code == 429
    providers.reserve("Routes")
    with TestClient(main.app) as client:
        for text in ["ab", " a "]:
            response = client.post(
                "/api/places/autocomplete",
                json=dict(provider="google", input=text, token=str(uuid4())),
            )
            assert response.status_code == 422
        response = client.post(
            "/api/places/autocomplete",
            json=dict(provider="google", input="Delhi", token=str(uuid4())),
        )
        assert response.status_code == 429
        assert secret not in response.text


def test_secret_header_only(monkeypatch):
    import asyncio, httpx

    secret = uuid4().hex
    monkeypatch.setenv("GOOGLE_MAPS_DEMO_KEY", secret)
    monkeypatch.setattr(providers, "reserve", lambda service: None)

    async def capture(self, method, url, **kwargs):
        assert kwargs.pop("headers")["X-Goog-Api-Key"] == secret
        assert secret not in str(kwargs) and secret not in url
        return httpx.Response(200, json={"routes": []})

    monkeypatch.setattr(httpx.AsyncClient, "request", capture)
    assert asyncio.run(
        providers.google(
            "https://routes.googleapis.com/directions/v2:computeRoutes",
            "routes.duration",
            {"travelMode": "DRIVE"},
        )
    ) == {"routes": []}
