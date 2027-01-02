"""Blind packet delivery. Never reads the answer key. Run in a fresh packet directory."""
import json
import sys
import time
from pathlib import Path

root = Path(__file__).resolve().parent
log = root / "responses.jsonl"
records = [json.loads(line) for line in log.read_text().splitlines()] if log.exists() else []
action = sys.argv[1]
if action == "open" and not records:
    result = {"pass": 0}
elif action == "submit" and len(records) in (1, 2):
    votes = sys.argv[2].upper()
    if len(votes) != 24 or not set(votes) <= {"T", "F"}:
        sys.exit("Expected exactly 24 T/F characters")
    result = {"pass":len(records), "votes":votes}
else:
    sys.exit("Invalid stage. Do not overwrite existing responses.")
result["time_ns"] = time.time_ns()
if records:
    result["elapsed_s"]=round((result["time_ns"]-records[0]["time_ns"])/1e9,3)
with log.open("a") as f:
    f.write(json.dumps(result)+"\n")
if result["pass"]<2:
    print((root/"packet.txt").read_text())
else:
    print("Second pass recorded.")
