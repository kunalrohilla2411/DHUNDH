"""Opt-in network smoke test. Uses the free provider, never Google."""

import asyncio, uuid, sys
from datetime import datetime, timedelta
from app.providers import providers, Search, Point
from app.engine import analyze, Trip, IST


async def main():
    found = {}
    seen = set()
    when = (datetime.now(IST) + timedelta(hours=1)).replace(second=0, microsecond=0)
    journeys = [
        "Narnaul Jaipur",
        "Kotputli Delhi",
        "Jaipur Udaipur",
        "Mumbai Pune",
        "Delhi Chandigarh",
        "Bengaluru Mysuru",
    ]
    if "--quick" in sys.argv:
        journeys = journeys[:2]
    for pair in journeys:
        try:
            points = []
            for name in pair.split():
                if name not in found:
                    rows = await providers["open"].search(
                        Search(input=name, provider="open", token=uuid.uuid4())
                    )
                    print(
                        name,
                        ascii([(r["name"], r.get("state")) for r in rows[:3]]),
                        flush=True,
                    )
                    found[name] = Point(**rows[0])
                points.append(found[name])
            r = await analyze(Trip(demo=False, endpoints=points, departure=when))
            o = r.options[0]
            assert (
                len(r.line) > 10
                and r.km > 20
                and r.minutes > 0
                and o.coverage
                and r.recommended != None
                and o.risk != None
            )
            assert (
                len(o.segments) > 2
                and o.arrival[0] < o.arrival[-1]
                and len(r.options) == 19
            )
            assert r.km not in seen
            seen.add(r.km)
            print(
                pair,
                r.km,
                r.minutes,
                len(r.line),
                len(r.alternatives),
                o.coverage,
                o.minimum,
                o.risk,
                r.options[r.recommended].time,
                [v.temp for v in o.readings],
                flush=True,
            )
        except Exception as exc:
            print(pair, ascii(str(exc)), flush=True)
    assert len(seen) == len(journeys)


if __name__ == "__main__":
    asyncio.run(main())
