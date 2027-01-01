# /// script
# requires-python = ">=3.11"
# dependencies = ["datasette==1.0a48", "playwright==1.62.0"]
# ///
"""Measure a browser round trip for catalog keys. CHROMIUM may point at a local binary."""
import asyncio
import csv
import hashlib
import json
import os
import platform
import sqlite3
import tempfile
from collections import Counter
from importlib.metadata import version
from pathlib import Path

from datasette.app import Datasette
from playwright.async_api import async_playwright

from fetch import read_ids

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "reproduced"
DIGEST = "219b12a1cf953fe02988ac7bc6dbce29d2f179810891d498d9cef789392a68f4"


async def export(ds, expression, expected):
    sql = f"SELECT {expression} AS source_id FROM stars ORDER BY stars.source_id"
    response = await ds.client.get("/gaia/-/query.json", params={"sql": sql, "_shape": "array"})
    response.raise_for_status()
    if [row["source_id"] for row in response.json()] != expected:
        raise ValueError("Datasette response changed or truncated")
    return response.text


def analyze(db, ids, rows):
    def lookup(source, token):
        result = db.execute("SELECT source_id FROM stars WHERE source_id=?", (int(token),)).fetchone()
        if result is None:
            return "absent"
        return "correct" if result[0] == source else "other"

    counts = Counter()
    for source, row in zip(ids, rows, strict=True):
        row["source_id"] = str(source)
        row["lookup"] = lookup(source, row["returned"])
        parsed = "exact" if int(row["stored"]) == source else "rounded"
        sent = "same" if int(row["returned"]) == source else "changed"
        counts[f"{parsed}_{sent}"] += 1
        counts["lookup_" + row["lookup"]] += 1
        counts["js_equal"] += row["js_equal"]
        for field in ("late_string", "original_token", "sql_text"):
            key = row[field]
            if not isinstance(key, str) or not key.isdecimal():
                raise ValueError(f"Unexpected {field} value")
            counts[field + "_" + lookup(source, key)] += 1
    with (OUT / "rows.csv").open("w", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    return dict(sorted(counts.items()))


async def run():
    raw = (ROOT / "source_id.csv").read_bytes()
    if hashlib.sha256(raw).hexdigest() != DIGEST:
        raise ValueError("Snapshot checksum failed")
    ids = read_ids(raw)
    OUT.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "gaia.db"
        db = sqlite3.connect(path)
        db.execute("CREATE TABLE stars(source_id INTEGER PRIMARY KEY)")
        db.executemany("INSERT INTO stars VALUES (?)", [(i,) for i in ids])
        db.commit()
        ds = Datasette([str(path)])
        numeric = await export(ds, "source_id", ids)
        strings = await export(ds, "CAST(source_id AS TEXT)", list(map(str, ids)))
        async with async_playwright() as pw:
            browser = await pw.chromium.launch(executable_path=os.getenv("CHROMIUM"), args=["--disable-gpu"])
            page = await browser.new_page()
            rows = await page.evaluate((ROOT / "client.js").read_text(), [numeric, strings])
            env = dict(python=platform.python_version(), chromium=browser.version,
                       sqlite=sqlite3.sqlite_version, datasette=version("datasette"),
                       playwright=version("playwright"), platform=platform.system(),
                       machine=platform.machine(), input_sha256=DIGEST)
            await browser.close()
        summary = analyze(db, ids, rows)
        db.close()
    for name, data in [("environment", env), ("summary", summary)]:
        (OUT / (name + ".json")).write_text(json.dumps(data, indent=2) + "\n")
    print(summary)
    for filename in ("rows.csv", "summary.json"):
        if (OUT / filename).read_bytes() != (ROOT / "evidence" / filename).read_bytes():
            raise SystemExit(f"{filename} differs from archived evidence. Inspect reproduced/.")
    print("Rows and summary match the archived files byte for byte.")


if __name__ == "__main__":
    asyncio.run(run())
