"""Smoke-test the ZIP's source with matching host dependencies on Python 3.12."""
import json
import os
from pathlib import Path
import sys
import tempfile
from zipfile import ZipFile

with tempfile.TemporaryDirectory() as temp:
    with ZipFile(Path(__file__).resolve().parents[1] / "dhundh-backend.zip") as archive:
        archive.extractall(temp, [n for n in archive.namelist() if n.startswith("app/")])
    sys.path.insert(0, temp)
    tempfile.tempdir = temp
    os.environ.update(AWS_LAMBDA_FUNCTION_NAME="dhundh-backend", AWS_DEFAULT_REGION="ap-southeast-2")
    for key in ("TABLE", "ORIGINS"):
        os.environ.pop(key, None)
    from app.main import handler

    def invoke(path, method="GET", **headers):
        return handler({
            "version": "2.0", "rawPath": path, "rawQueryString": "",
            "headers": {"host": "example.test", **headers},
            "requestContext": {"http": {"method": method, "path": path, "sourceIp": "127.0.0.1"}},
        }, {})

    assert json.loads(invoke("/api/health")["body"]) == {"ok": True, "storage": "SQLite"}
    assert invoke("/api/reports")["statusCode"] == 200
    assert Path(temp, "local.db").exists()
    assert invoke("/api/me")["statusCode"] == 401
    for origin in ("https://dhundh-lmnhya.amplify.app", "http://localhost:5173", "http://127.0.0.1:5173", "https://invalid.example"):
        result = invoke("/api/reports", "OPTIONS", origin=origin, **{"access-control-request-method": "POST"})
        assert result["statusCode"] == (400 if "invalid" in origin else 200)
        assert result["headers"].get("access-control-allow-origin") == (None if "invalid" in origin else origin)
    import gc
    gc.collect()
    print(sys.version, "Handler smoke tests passed")
