import os, json, time, sqlite3, uuid, zlib, base64
from pathlib import Path
from tempfile import gettempdir

table = None
if os.getenv("TABLE"):
    import boto3

    table = boto3.resource("dynamodb").Table(os.environ["TABLE"])
    s3 = boto3.client("s3")


def db():
    # Lambda's writable temp directory is private to one execution environment.
    directory = (
        Path(gettempdir())
        if os.getenv("AWS_LAMBDA_FUNCTION_NAME")
        else Path(__file__).parent.parent
    )
    c = sqlite3.connect(directory / "local.db")
    c.execute(
        "CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY, body TEXT, expiry INTEGER)"
    )
    return c


def put(k, value, ttl):
    body = json.dumps(value)
    expiry = int(time.time() + ttl)
    if table:
        packed = (
            base64.b64encode(zlib.compress(body.encode())).decode()
            if k.startswith("weather:")
            else body
        )
        if len(packed.encode()) < 395000:
            table.put_item(Item=dict(id=k, body=packed, expiry=expiry))
        if k.startswith(("weather:", "analysis:")):
            s3.put_object(
                Bucket=os.environ["BUCKET"],
                Key=k.split(":")[0] + "/" + uuid.uuid4().hex + ".json",
                Body=body,
                ContentType="application/json",
            )
    else:
        with db() as c:
            c.execute("DELETE FROM records WHERE expiry<=?", (time.time(),))
            c.execute("INSERT OR REPLACE INTO records VALUES(?,?,?)", (k, body, expiry))


def get(k):
    if table:
        item = table.get_item(Key={"id": k}).get("Item")
        if item and int(item["expiry"]) > time.time():
            return json.loads(
                zlib.decompress(base64.b64decode(item["body"]))
                if k.startswith("weather:")
                else item["body"]
            )
    else:
        with db() as c:
            r = c.execute(
                "SELECT body FROM records WHERE id=? AND expiry>?", (k, time.time())
            ).fetchone()
            if r:
                return json.loads(r[0])


def reports():
    if table:
        args = dict(
            FilterExpression="begins_with(id,:p) AND expiry>:t",
            ExpressionAttributeValues={":p": "report:", ":t": int(time.time())},
        )
        rows = []
        while True:
            page = table.scan(**args)
            rows.extend(json.loads(i["body"]) for i in page["Items"])
            if not page.get("LastEvaluatedKey"):
                break
            args["ExclusiveStartKey"] = page["LastEvaluatedKey"]
    else:
        with db() as c:
            rows = [
                json.loads(r[0])
                for r in c.execute(
                    "SELECT body FROM records WHERE id LIKE 'report:%' AND expiry>?",
                    (time.time(),),
                )
            ]
    return sorted(rows, key=lambda r: -r["timestamp"])[:100]
