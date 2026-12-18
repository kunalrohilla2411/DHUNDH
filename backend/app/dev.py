"""Explicit loopback-only UI simulator. Never imported by the Lambda handler."""

import sqlite3, os, time, secrets, hashlib, re
from contextlib import closing
from fastapi import Request, Depends, HTTPException
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from .main import app
from .accounts import current, bearer, User, db

if os.getenv("DHUNDH_MOCK_AUTH") != "1" or any(
    os.getenv(k)
    for k in (
        "AWS_LAMBDA_FUNCTION_NAME",
        "TABLE",
        "BUCKET",
        "USER_TABLE",
        "COGNITO_USER_POOL_ID",
        "AVATAR_BUCKET",
    )
):
    raise RuntimeError("Mock authentication is local only")
ph = PasswordHasher()


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


with closing(db()) as c:
    c.executescript("""
    CREATE TABLE IF NOT EXISTS dev_users(id TEXT PRIMARY KEY,contact TEXT UNIQUE,name TEXT,password TEXT,verified INTEGER,code TEXT,sent INTEGER,attempts INTEGER,purpose TEXT);
    CREATE TABLE IF NOT EXISTS dev_sessions(owner TEXT,hash TEXT PRIMARY KEY,created INTEGER,expiry INTEGER);
    """)


def local(req: Request):
    if (
        not req.client
        or req.client.host not in ("127.0.0.1", "::1")
        or req.headers.get("host", "").split(":")[0] not in ("localhost", "127.0.0.1")
        or req.headers.get("origin")
        not in (None, "http://localhost:5173", "http://127.0.0.1:5173")
    ):
        raise HTTPException(403, "Local development only")


def session(credentials=Depends(bearer), _=Depends(local)):
    token = credentials.credentials if credentials else ""
    with closing(db()) as c:
        row = c.execute(
            "SELECT id,name,contact,created FROM dev_users JOIN dev_sessions ON owner=id WHERE hash=? AND expiry>?",
            (digest(token), time.time()),
        ).fetchone()
    if not row:
        raise HTTPException(401, "Session expired")
    uid, name, a, t = row
    return User(
        uid,
        name,
        a if "@" in a else "",
        a if a.startswith("+") else "",
        a == "google",
        t,
        token,
        True,
    )


app.dependency_overrides[current] = session


def matches(hashed, password):
    try:
        return bool(hashed and ph.verify(hashed, password))
    except VerifyMismatchError:
        return False


@app.post("/api/dev/{action}")
def dev(action: str, body: dict, req: Request, _=Depends(local)):
    now = int(time.time())
    contact = str(body.get("contact", "")).strip().lower()
    password = str(body.get("password", ""))
    if len(password) > 128:
        raise HTTPException(400, "Password too long")
    if action in ("register", "reset", "change") and (
        len(password) < 10
        or not all(
            re.search(pattern, password) for pattern in ("[a-z]", "[A-Z]", "[0-9]")
        )
    ):
        raise HTTPException(400, "Check password requirements")
    with closing(db()) as c, c:
        c.execute("BEGIN IMMEDIATE")
        c.execute("DELETE FROM dev_sessions WHERE expiry<=?", (now,))
        if action in ("logout", "all", "change"):
            who = session(bearer_token(req), None)
            if action == "change":
                old = c.execute(
                    "SELECT password FROM dev_users WHERE id=?", (who.sub,)
                ).fetchone()[0]
                if not matches(old, str(body.get("old", ""))):
                    raise HTTPException(400, "Check current password")
                c.execute(
                    "UPDATE dev_users SET password=? WHERE id=?",
                    (ph.hash(password), who.sub),
                )
            elif action == "all":
                c.execute("DELETE FROM dev_sessions WHERE owner=?", (who.sub,))
            else:
                c.execute("DELETE FROM dev_sessions WHERE hash=?", (digest(who.token),))
            return {}
        if action == "google":
            contact = "google"
            c.execute(
                "INSERT OR IGNORE INTO dev_users VALUES(?,?,?,NULL,1,NULL,0,0,NULL)",
                (secrets.token_hex(16), contact, "Demo Google user"),
            )
        elif not re.fullmatch(r"[^@\s]+@[^@\s]+[.][^@\s]+|\+[1-9]\d{7,14}", contact):
            raise HTTPException(400, "Check contact")
        c.row_factory = sqlite3.Row
        row = c.execute(
            "SELECT * FROM dev_users WHERE contact=?", (contact,)
        ).fetchone()
        if action == "register":
            if row and row["verified"]:
                raise HTTPException(
                    400,
                    "Unable to register. Try signing in or recovering your account.",
                )
            if row and now - row["sent"] < 60:
                raise HTTPException(429, "Please wait before requesting another code")
            name = str(body.get("name", "")).strip()
            if not re.fullmatch(r"[^<>\x00-\x1f]{1,80}", name):
                raise HTTPException(400, "Check name")
            c.execute(
                "INSERT OR REPLACE INTO dev_users VALUES(?,?,?,?,0,NULL,0,0,NULL)",
                (secrets.token_hex(16), contact, name, ph.hash(password)),
            )
        if action in ("register", "resend", "forgot"):
            if action != "register" and (
                not row or bool(row["verified"]) != (action == "forgot")
            ):
                return {}
            if row and now - row["sent"] < 60 and row["purpose"]:
                raise HTTPException(429, "Please wait before requesting another code")
            code = f"{secrets.randbelow(1000000):06d}"
            c.execute(
                "UPDATE dev_users SET code=?,sent=?,attempts=0,purpose=? WHERE contact=?",
                (
                    ph.hash(code),
                    now,
                    "reset" if action == "forgot" else "verify",
                    contact,
                ),
            )
            return {"testCode": code}
        if action in ("verify", "reset"):
            if (
                not row
                or row["purpose"] != action
                or row["attempts"] >= 5
                or now - row["sent"] >= 300
            ):
                raise HTTPException(400, "Invalid or expired code. Request a new one.")
            if not matches(row["code"], str(body.get("code", ""))):
                c.execute(
                    "UPDATE dev_users SET attempts=attempts+1 WHERE contact=?",
                    (contact,),
                )
                c.commit()
                raise HTTPException(400, "Incorrect verification code")
            c.execute(
                "UPDATE dev_users SET verified=1,code=NULL,purpose=NULL WHERE contact=?",
                (contact,),
            )
            if action == "reset":
                c.execute(
                    "UPDATE dev_users SET password=? WHERE contact=?",
                    (ph.hash(password), contact),
                )
                c.execute("DELETE FROM dev_sessions WHERE owner=?", (row["id"],))
            return {}
        if action == "google" or (
            action == "login"
            and row
            and row["verified"]
            and matches(row["password"], password)
        ):
            token = secrets.token_urlsafe(32)
            c.execute(
                "INSERT INTO dev_sessions VALUES(?,?,?,?)",
                (
                    row["id"],
                    digest(token),
                    now,
                    now + (604800 if body.get("remember") else 3600),
                ),
            )
            return {"token": token}
        raise HTTPException(400, "Check your sign-in details")


def bearer_token(req):
    from fastapi.security import HTTPAuthorizationCredentials

    scheme, _, token = req.headers.get("authorization", "").partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise HTTPException(401, "Sign in required")
    return HTTPAuthorizationCredentials(scheme=scheme, credentials=token)
