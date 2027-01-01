"""Verify the published row-level evidence independently, using the Python standard library."""
import csv
import hashlib
import json
from collections import Counter
from pathlib import Path

root = Path(__file__).resolve().parent
out = root / "evidence"
environment = json.loads((out / "environment.json").read_text())
if hashlib.sha256((root / "source_id.csv").read_bytes()).hexdigest() != environment["input_sha256"]:
    raise SystemExit("Snapshot digest differs")
with (root / "source_id.csv").open() as stream:
    ids = {row["source_id"] for row in csv.DictReader(stream)}
with (out / "rows.csv").open() as stream:
    rows = list(csv.DictReader(stream))
if len(ids) != 1000 or len(rows) != 1000 or {r["source_id"] for r in rows} != ids:
    raise SystemExit("Key set or cardinality differs")

counts = Counter()
for r in rows:
    key, stored, token = r["source_id"], r["stored"], r["returned"]
    if int(float(key)) != int(stored) or float(token) != float(key) or r["js_equal"] != "True":
        raise SystemExit(f"Binary64 mismatch for {key}")
    if r["sql_text"] != key or r["original_token"] != key or r["late_string"] != token:
        raise SystemExit(f"Control mismatch for {key}")
    expected = "correct" if key == token else "other" if token in ids else "absent"
    if r["lookup"] != expected:
        raise SystemExit(f"Lookup mismatch for {key}")
    counts["lookup_" + expected] += 1
    counts["late_string_" + expected] += 1
    counts["js_equal"] += 1
    counts["sql_text_correct"] += 1
    counts["original_token_correct"] += 1
    counts[("exact_" if stored == key else "rounded_") + ("same" if token == key else "changed")] += 1
if dict(counts) != json.loads((out / "summary.json").read_text()):
    raise SystemExit("Row counts differ from summary")
baseline = json.loads((out / "baseline.json").read_text())
if baseline != {k: v for k, v in counts.items() if k.startswith(("exact_", "rounded_", "lookup_", "js_"))}:
    raise SystemExit("Control run differs from the numeric baseline")
print("Verified 1,000 input keys, stored integers, returned tokens, controls and lookup counts.")
