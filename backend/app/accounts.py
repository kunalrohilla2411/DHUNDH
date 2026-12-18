"""Bearer-only account routes. No caller-supplied user IDs or ambient cookies."""

import os, io, json, time, re, base64
from dataclasses import dataclass
from functools import lru_cache
from typing import Literal
from contextlib import closing
import boto3, jwt
from botocore.exceptions import ClientError
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field, ConfigDict
from PIL import Image, ImageOps
from .storage import db

router = APIRouter(prefix="/api/me")
bearer = HTTPBearer(auto_error=False)


@dataclass
class User:
    sub: str
    name: str
    email: str
    phone: str
    google: bool
    auth_time: int
    token: str
    local: bool = False


@lru_cache(maxsize=4)
def keys(issuer):
    return jwt.PyJWKClient(issuer + "/.well-known/jwks.json", timeout=5)


def verify(token, pool, client):
    region = pool.split("_")[0]
    issuer = f"https://cognito-idp.{region}.amazonaws.com/{pool}"
    key = keys(issuer).get_signing_key_from_jwt(token).key
    claims = jwt.decode(
        token,
        key,
        algorithms=["RS256"],
        issuer=issuer,
        options={
            "require": [
                "exp",
                "iat",
                "auth_time",
                "sub",
                "client_id",
                "token_use",
                "iss",
            ],
            "verify_aud": False,
        },
    )
    if (
        claims["client_id"] != client
        or claims["token_use"] != "access"
        or "aws.cognito.signin.user.admin" not in claims.get("scope", "").split()
    ):
        raise jwt.InvalidTokenError()
    return claims


def cognito():
    return boto3.client(
        "cognito-idp", region_name=os.environ["COGNITO_USER_POOL_ID"].split("_")[0]
    )


def current(credentials: HTTPAuthorizationCredentials | None = Depends(bearer)) -> User:
    pool, client = os.getenv("COGNITO_USER_POOL_ID"), os.getenv("COGNITO_CLIENT_ID")
    if not credentials or not pool or not client:
        raise HTTPException(401, "Sign in required")
    token = credentials.credentials
    try:
        claims = verify(token, pool, client)
        # GetUser also checks server-side revocation, unlike offline JWT verification.
        data = cognito().get_user(AccessToken=token)
        attrs = {a["Name"]: a["Value"] for a in data["UserAttributes"]}
        if attrs.get("sub") != claims["sub"]:
            raise jwt.InvalidTokenError()
        return User(
            claims["sub"],
            attrs.get("name", "Traveller"),
            attrs.get("email", "") if attrs.get("email_verified") == "true" else "",
            (
                attrs.get("phone_number", "")
                if attrs.get("phone_number_verified") == "true"
                else ""
            ),
            data["Username"].lower().startswith("google_"),
            int(claims["auth_time"]),
            token,
        )
    except (jwt.PyJWTError, ClientError, ValueError, KeyError):
        raise HTTPException(401, "Session expired. Sign in again.") from None


def table():
    return boto3.resource("dynamodb").Table(os.environ["USER_TABLE"])


def local_key(user, kind):
    return f"account:{user.sub}:{kind}"


def read(user, kind):
    if user.local:
        with closing(db()) as c:
            row = c.execute(
                "select body from records where id=?", (local_key(user, kind),)
            ).fetchone()
            return json.loads(row[0]) if row else None
    item = (
        table()
        .get_item(Key={"owner": user.sub, "kind": kind}, ConsistentRead=True)
        .get("Item")
    )
    return json.loads(item["body"]) if item else None


def write(user, kind, value):
    body = json.dumps(value, ensure_ascii=False)
    if len(body.encode()) > 330000:
        raise HTTPException(413, "Account data is too large")
    if user.local:
        with closing(db()) as c, c:
            c.execute(
                "INSERT OR REPLACE INTO records VALUES(?,?,?)",
                (local_key(user, kind), body, 4102444800),
            )
    else:
        table().put_item(Item={"owner": user.sub, "kind": kind, "body": body})


class Profile(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    name: str = Field(min_length=1, max_length=80, pattern=r"^[^<>\x00-\x1f]+$")
    vehicle: Literal["SUV / Car", "Bus", "Truck", "Motorcycle"] = "SUV / Car"
    home: str = Field("", max_length=180, pattern=r"^[^<>\x00-\x1f]*$")
    unit: Literal["C", "F"] = "C"
    alerts: bool = True
    community: bool = True


class Collection(BaseModel):
    model_config = ConfigDict(extra="forbid")
    items: list[dict] = Field(max_length=100)


Kind = Literal[
    "journeys", "history", "open-saved", "open-recent", "google-saved", "google-recent"
]
kinds = [
    "journeys",
    "history",
    "open-saved",
    "open-recent",
    "google-saved",
    "google-recent",
    "submissions",
]


@router.get("")
def me(user: User = Depends(current)):
    profile = (
        read(user, "profile")
        or Profile(
            name=re.sub(r"[<>\x00-\x1f]", "", user.name).strip()[:80] or "Traveller"
        ).model_dump()
    )
    return dict(
        sub=user.sub,
        email=user.email,
        phone=user.phone,
        google=user.google,
        authTime=user.auth_time,
        profile=profile,
        hasPhoto=bool(read(user, "photo")),
        data={k: read(user, k) or [] for k in kinds},
    )


@router.put("/profile")
def update(profile: Profile, user: User = Depends(current)):
    write(user, "profile", profile.model_dump())
    return profile


@router.put("/data/{kind}")
def save(kind: Kind, data: Collection, user: User = Depends(current)):
    write(user, kind, data.items)
    return {"ok": True}


def record_report(user, report):
    items = read(user, "submissions") or []
    write(user, "submissions", [report, *items][:50])


@router.put("/photo")
async def photo(req: Request, user: User = Depends(current)):
    data = bytearray()
    async for chunk in req.stream():
        if len(data) + len(chunk) > 2_000_000:
            raise HTTPException(413, "Use a photo under 2 MB")
        data.extend(chunk)
    try:
        with Image.open(io.BytesIO(data), formats=["JPEG", "PNG", "WEBP"]) as img:
            if img.width * img.height > 16000000:
                raise ValueError()
            clean = ImageOps.fit(
                ImageOps.exif_transpose(img).convert("RGB"), (288, 288)
            )
            out = io.BytesIO()
            clean.save(out, format="JPEG", quality=86)
    except (ValueError, OSError, Image.DecompressionBombError):
        raise HTTPException(422, "Invalid image. Use JPEG, PNG or WebP.") from None
    if user.local:
        write(user, "photo", base64.b64encode(out.getvalue()).decode())
    else:
        boto3.client("s3").put_object(
            Bucket=os.environ["AVATAR_BUCKET"],
            Key=f"avatars/{user.sub}.jpg",
            Body=out.getvalue(),
            ContentType="image/jpeg",
        )
        write(user, "photo", True)
    return {"ok": True}


@router.get("/photo")
def get_photo(user: User = Depends(current)):
    value = read(user, "photo")
    if not value:
        raise HTTPException(404, "No profile picture")
    data = (
        base64.b64decode(value)
        if user.local
        else boto3.client("s3")
        .get_object(Bucket=os.environ["AVATAR_BUCKET"], Key=f"avatars/{user.sub}.jpg")[
            "Body"
        ]
        .read()
    )
    return Response(
        data, media_type="image/jpeg", headers={"Cache-Control": "private, no-store"}
    )


@router.delete("")
def remove(user: User = Depends(current)):
    if not 0 <= time.time() - user.auth_time <= 300:
        raise HTTPException(403, "Sign in again before deleting your account")
    if user.local:
        with closing(db()) as c, c:
            c.execute("DELETE FROM records WHERE id LIKE ?", (local_key(user, "%"),))
            c.execute("DELETE FROM dev_users WHERE id=?", (user.sub,))
            c.execute("DELETE FROM dev_sessions WHERE owner=?", (user.sub,))
    else:
        boto3.client("s3").delete_object(
            Bucket=os.environ["AVATAR_BUCKET"], Key=f"avatars/{user.sub}.jpg"
        )
        for kind in kinds + ["profile", "photo"]:
            table().delete_item(Key={"owner": user.sub, "kind": kind})
        cognito().delete_user(AccessToken=user.token)
    return {"ok": True}


@router.get("/status")
def status(user: User = Depends(current)):
    return {"sub": user.sub}
