"""Prepare public JSONL records from an explicitly curated public event. No Git operations."""
import json
import re
import sys
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
FIELDS = {
    "runs": "day domain discovery evidence seconds iterations outcome branch commit url",
    "candidates": "day domain question discovery source_url metric title",
    "source-discoveries": "source_url found_in group reason"
}


def check_url(value):
    url = urlsplit(value)
    if url.scheme != "https" or not url.hostname or url.username or url.password or url.query:
        raise ValueError("Use a public HTTPS permalink without credentials or query parameters")


def validate(kind, row):
    if set(row) != set(FIELDS[kind].split()):
        raise ValueError("Unexpected or missing fields")
    for key, value in row.items():
        if key in {"seconds", "iterations", "evidence"}:
            continue
        if not isinstance(value, str) or not value.strip() or len(value) > 600:
            raise ValueError("Invalid field: " + key)
    if kind == "source-discoveries":
        check_url(row["source_url"])
        check_url(row["found_in"])
        return "source_url"
    day = date.fromisoformat(row["day"]).isoformat()
    if day != row["day"]:
        raise ValueError("Use YYYY-MM-DD")
    if kind == "runs":
        if row["outcome"] != "published" or not re.fullmatch(r"[0-9a-f]{40}",row["commit"]):
            raise ValueError("Only index verified posts")
        if not re.fullmatch(r"research/"+day+r"-[a-z0-9-]+",row["branch"]):
            raise ValueError("Check the evidence branch")
        if not re.fullmatch(r"https://ejoliet\.github\.io/blog/[a-z0-9-]+/",row["url"]):
            raise ValueError("Expected a live blog permalink")
        if not isinstance(row["evidence"],list) or not row["evidence"]:
            raise ValueError("Missing citations")
        for link in row["evidence"]:
            check_url(link)
        for key in ("seconds","iterations"):
            if type(row[key]) is not int or row[key] < 1:
                raise ValueError("Invalid duration or iteration count")
        if row["iterations"] > 3:
            raise ValueError("Unexpected iteration count")
    else:
        check_url(row["source_url"])
        if len(row["title"]) > 80:
            raise ValueError("Title too long")
    return "day"


def record(event, root=ROOT):
    if set(event) != {"runs","candidates","source-discoveries"}:
        raise ValueError("Use the public schema only")
    for field in ("day","domain","discovery"):
        if event["runs"][field] != event["candidates"][field]:
            raise ValueError("Inconsistent study")
    outputs = {}
    for kind in FIELDS:
        path = root / (kind + ".jsonl")
        rows = [json.loads(line) for line in path.read_text().splitlines() if line]
        new = event[kind] if kind == "source-discoveries" else [event[kind]]
        for row in new:
            key = validate(kind, row)
            existing = [item for item in rows if item[key] == row[key]]
            if existing and row != existing[0]:
                raise ValueError("Conflicting record. Reconcile without overwriting.")
            if not existing:
                rows.append(row)
        outputs[path] = "".join(json.dumps(row,ensure_ascii=False)+"\n" for row in rows)
    for path, text in outputs.items():
        if text != path.read_text():
            path.write_text(text)


if __name__ == "__main__":
    record(json.load(sys.stdin))
