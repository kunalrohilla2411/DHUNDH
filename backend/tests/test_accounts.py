import time
from types import SimpleNamespace
import jwt, pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from app import main, accounts, storage


def test_verify(monkeypatch):
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    monkeypatch.setattr(
        accounts,
        "keys",
        lambda issuer: SimpleNamespace(
            get_signing_key_from_jwt=lambda token: SimpleNamespace(key=key.public_key())
        ),
    )
    now = int(time.time())
    claims = dict(
        sub="abc",
        exp=now + 60,
        iat=now,
        auth_time=now,
        token_use="access",
        client_id="app",
        scope="aws.cognito.signin.user.admin",
        iss="https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_test",
    )

    def verify(changes, signer=key):
        return accounts.verify(
            jwt.encode({**claims, **changes}, signer, algorithm="RS256"),
            "ap-south-1_test",
            "app",
        )

    assert verify({})["sub"] == "abc"
    for change in [
        dict(iss="bad"),
        dict(exp=now - 5),
        dict(client_id="bad"),
        dict(token_use="id"),
        dict(scope=""),
    ]:
        with pytest.raises(jwt.InvalidTokenError):
            verify(change)
    with pytest.raises(jwt.InvalidSignatureError):
        verify({}, rsa.generate_private_key(public_exponent=65537, key_size=2048))


def test_isolation(tmp_path, monkeypatch):
    monkeypatch.setattr(storage, "__file__", str(tmp_path / "app" / "storage.py"))
    main.hits.clear()
    with TestClient(main.app) as c:
        assert c.get("/api/me").status_code == 401
        assert c.get("/api/dev/login").status_code == 404

        def login(sub):
            monkeypatch.setitem(
                main.app.dependency_overrides,
                accounts.current,
                lambda: accounts.User(sub, "Name", "", "", False, 0, "", True),
            )

        login("first")
        assert c.put("/api/me/profile", json={"name": "First"}).is_success
        assert c.put("/api/me/photo", content=b"fake").status_code == 422
        assert c.put(
            "/api/me/data/history", json={"items": [{"label": "test"}]}
        ).is_success
        assert (
            c.put(
                "/api/me/data/history", json={"owner": "other", "items": []}
            ).status_code
            == 422
        )
        assert c.delete("/api/me").status_code == 403
        login("second")
        result = c.get("/api/me?sub=first").json()
        assert result["profile"]["name"] == "Name" and result["data"]["history"] == []
        login("first")
        assert c.get("/api/me").json()["data"]["history"] == [{"label": "test"}]
