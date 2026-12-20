"""Run from backend against public OSRM and Open-Meteo, using local storage."""

import asyncio
import time
from datetime import datetime
from app import engine


async def check():
    endpoints = [
        engine.Point(name="Jammu", lat=32.7266, lng=74.857, provider="pin"),
        engine.Point(name="Jaipur", lat=26.9124, lng=75.7873, provider="pin"),
    ]
    for date in ("2026-12-21", "2027-01-04", "2027-01-10", "2027-01-21"):
        start = time.monotonic()
        result = await engine.analyze(
            engine.Trip(
                demo=False,
                endpoints=endpoints,
                departure=datetime.fromisoformat(date + "T04:00:00+05:30"),
            )
        )
        option = result.options[0]
        assert len(result.options) == 19 and option.coverage == 100
        assert result.recommended is not None
        assert all(
            engine.hour(datetime.fromisoformat(s.arrival)).isoformat(timespec="minutes")
            == s.time
            for s in option.segments
        )
        if "Historical estimate" in option.sources:
            assert option.minimum is None and option.dense is None
        print(
            date,
            result.km,
            result.minutes,
            option.sources,
            option.coverage,
            option.risk,
            option.minimum,
            result.recommended,
            [(r.time, r.vis, r.risk, r.samples) for r in option.readings],
            round(time.monotonic() - start, 2),
            flush=True,
        )


if __name__ == "__main__":
    asyncio.run(check())
