import pytest
from fastapi.testclient import TestClient
from app import engine, storage, main
from datetime import datetime, timedelta
import sqlite3


@pytest.fixture
def client(tmp_path, monkeypatch):
    main.hits.clear()
    monkeypatch.setattr(storage, "table", None)
    monkeypatch.setattr(main, "table", None)
    monkeypatch.setattr(storage, "__file__", str(tmp_path / "app" / "storage.py"))
    with TestClient(main.app) as c:
        yield c


def test_demo(client):
    assert client.get("/api/health").json()["ok"]
    assert client.get("/api/locations/search?demo=true&q=kot").json()[0]["id"] == 2
    r = client.get("/api/demo/scenario").json()
    assert (r["km"], r["minutes"]) == (270, 312)
    o = r["options"][0]
    assert (o["risk"], o["minimum"], o["dense"]) == (78, 120, 46)
    assert len(r["line"]) > 3000
    assert client.get("/api/forecast?demo_mode=true").json()["rows"][5]["vis"] < 120


def test_optimizer(client):
    r = client.post(
        "/api/route/optimize", json={"departure": "2026-12-18T03:00"}
    ).json()
    assert r["recommended"] == 11
    assert r["options"][11]["risk"] == 15
    assert r["options"][11]["minimum"] > 1200
    assert (
        client.post("/api/route/analyze", json={"start": 2, "end": 2}).status_code
        == 422
    )
    assert (
        client.post(
            "/api/route/analyze", json={"start": 6, "end": 1, "vehicle": "Truck"}
        ).json()["stops"][0]
        == 0
    )
    assert (
        client.post(
            "/api/route/analyze", json={"demo": False, "departure": "2022-01-01T01:00"}
        ).status_code
        == 422
    )


def test_reports(client, monkeypatch):
    from app import accounts

    report = {"location": 1, "condition": "Fog", "category": "<100 m"}
    assert client.post("/api/reports", json=report).status_code == 401
    main.hits.clear()
    monkeypatch.setitem(
        main.app.dependency_overrides,
        accounts.current,
        lambda: accounts.User("a", "A", "", "", False, 0, "", True),
    )
    for _ in range(5):
        assert client.post("/api/reports", json=report).status_code == 200
    assert client.post("/api/reports", json=report).status_code == 429
    assert len(client.get("/api/reports").json()) == 5
    with storage.db() as db:
        db.execute("update records set expiry=0")
    assert not client.get("/api/reports").json()


def test_unknown(client, monkeypatch):
    async def router(*args):
        return engine.raw

    async def empty(points):
        return dict(rows=[[] for _ in points], fetched=1)

    monkeypatch.setattr(engine, "request", router)
    monkeypatch.setattr(engine, "weather", empty)
    monkeypatch.setattr(main, "weather", empty)
    q = dict(
        demo=False,
        departure=(datetime.now(engine.IST) + timedelta(hours=2)).isoformat(),
    )
    r = client.post("/api/route/analyze", json=q).json()
    assert r["recommended"] is None
    assert r["options"][0]["risk"] is None and not r["options"][0]["coverage"]
    assert client.get("/api/weather").json()["vis"] is None

    async def failed(*args):
        raise TimeoutError()

    monkeypatch.setattr(engine, "request", failed)
    assert client.post("/api/route/analyze", json=q).status_code == 502


def test_risk():
    assert engine.risk(None) is None
    assert engine.risk(100) == 100 and engine.risk(2000) == 0
    assert engine.risk(180) > engine.risk(900)
    assert (
        engine.match(
            [{"time": "2026-12-18T06:00", "vis": 270}], datetime(2026, 12, 18, 5, 40)
        )["vis"]
        == 270
    )


def test_departure_window(client, monkeypatch):
    now = datetime(2026, 12, 20, 0, 15, tzinfo=engine.IST)

    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return now.astimezone(tz)

    async def router(*args):
        return engine.raw

    async def unexpected_weather(points):
        pytest.fail("No forecast request outside the provider window")

    monkeypatch.setattr(engine, "datetime", Clock)
    monkeypatch.setattr(engine, "request", router)
    monkeypatch.setattr(engine, "weather", unexpected_weather)
    limit = now + timedelta(days=45)
    for departure in (now, now - timedelta(minutes=1), limit + timedelta(seconds=1)):
        response = client.post(
            "/api/route/analyze", json=dict(demo=False, departure=departure.isoformat())
        )
        assert response.status_code == 422
        assert "45 days (IST)" in response.text

    for departure in (now + timedelta(days=16), limit):
        response = client.post(
            "/api/route/optimize",
            json=dict(
                demo=False, departure=departure.astimezone(engine.timezone.utc).isoformat()
            ),
        )
        assert response.status_code == 200
        result = response.json()
        assert result["source"].startswith("Forecast unavailable")
        assert result["recommended"] is None
        assert len(result["options"]) == (1 if departure == limit else 19)
        expected = departure.replace(tzinfo=None).isoformat()
        assert result["options"][0]["time"] == expected
        assert all(o["risk"] is None and not o["coverage"] for o in result["options"])

    for days in (6, 15, 30, 44):
        engine.Trip(demo=False, departure=now.replace(tzinfo=None) + timedelta(days=days))


def test_forecast_range(client, monkeypatch):
    async def provider(url, params):
        assert params["forecast_days"] == 16
        assert params["timezone"] == "Asia/Kolkata"
        return {"hourly": {"time": ["2027-01-04T23:00"], "visibility": [420]}}

    monkeypatch.setattr(engine, "request", provider)
    rows = client.get("/api/forecast?location=2").json()["rows"]
    assert engine.match(rows, datetime(2027, 1, 4, 23))["vis"] == 420
    assert engine.match(rows, datetime(2027, 1, 5))["vis"] is None
