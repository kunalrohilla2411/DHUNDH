"""Regenerate the bundled dashboard snapshot without network access."""

import asyncio
from datetime import datetime
from pathlib import Path
from app.engine import analyze, Trip

if __name__ == "__main__":
    result = asyncio.run(analyze(Trip(departure=datetime(2026, 12, 18, 3))))
    target = Path(__file__).resolve().parents[1] / "frontend/src/demo.json"
    target.write_text(
        result.model_copy(update={"fetched": 0}).model_dump_json(), encoding="utf8"
    )
