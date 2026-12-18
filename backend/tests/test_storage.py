from unittest.mock import Mock
from app import storage
import json


def test_cloud_cache_and_exports(monkeypatch):
    table, s3 = Mock(), Mock()
    monkeypatch.setattr(storage, "table", table)
    monkeypatch.setattr(storage, "s3", s3, raising=False)
    monkeypatch.setenv("BUCKET", "unit-test")
    payload = {"rows": [{"vis": 400, "temp": 8}] * 30000}
    storage.put("weather:key", payload, 900)
    item = table.put_item.call_args.kwargs["Item"]
    assert len(item["body"]) < 395000
    table.get_item.return_value = {"Item": item}
    assert storage.get("weather:key") == payload
    snapshot = s3.put_object.call_args.kwargs
    assert (
        snapshot["Key"].startswith("weather/")
        and json.loads(snapshot["Body"]) == payload
    )
    storage.put("analysis:test", {"km": 279}, 60)
    assert s3.put_object.call_args.kwargs["Key"].startswith("analysis/")
    item["expiry"] = 0
    assert storage.get("weather:key") is None
    storage.put("report:key", {"timestamp": 1}, 7200)
    assert s3.put_object.call_count == 2
    table.scan.return_value = {"Items": [table.put_item.call_args.kwargs["Item"]]}
    assert storage.reports() == [{"timestamp": 1}]
