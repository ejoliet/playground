"""Audit the recorded rows and compute statistics without third-party packages."""
import csv
import json
import math
from pathlib import Path
from statistics import median

directory = Path(__file__).resolve().parent / "evidence"


def require(ok, what):
    if not ok:
        raise ValueError(what)


def read(name):
    with (directory / name).open() as f:
        return list(csv.DictReader(f))


def check():
    meta = json.loads((directory / "environment.json").read_text())
    primary = read("primary.csv")
    controls = read("control.csv")
    require(len(primary) == 20 and len(controls) == 4, "Unexpected row count")
    for row in primary + controls:
        require(row["restored_sha256"] == meta["target_sha256"], "Target digest")
        n, c, w = (int(row[k]) for k in ("chunk_count", "chunk_values", "writes"))
        require(n*c == meta["n"] and 0 < w <= n, "Chunk count")
        require(100 * int(row["corrected"]) == meta["n"], "Correction fraction")
        want = meta["n"] if row["scenario"] == "full" else meta["corrections"]
        require(int(row["assigned"]) == want, "Assignment count")
        for size, percent in [("full_bytes","percent_full"), ("starting_bytes","percent_start")]:
            ratio = 100 * int(row["written_bytes"]) / int(row[size])
            require(abs(ratio - float(row[percent])) <= 0.00000051, "Ratio")
        require(float(row["elapsed_ms"]) > 0, "Clock")
    masks = set()
    for seed in range(20270101, 20270106):
        cases = {x["scenario"]:x for x in primary if int(x["seed"]) == seed}
        a, b, s, f = (cases[k] for k in ("aligned","straddling","scattered","full"))
        require(len({x["full_bytes"] for x in cases.values()}) == 1, "Full payload")
        require(s["positions_sha256"] == f["positions_sha256"] and
                s["starting_bytes"] == f["starting_bytes"], "Matched start")
        require(a["writes"] == "1" and b["writes"] == "2", "Contiguous chunks")
        require(s["writes"] == f["writes"] == "100", "Coverage")
        require(s["written_bytes"] == f["written_bytes"] == f["full_bytes"], "Payload")
        require(min(float(s[k]) for k in ("percent_full","percent_start")) > 90 and
                max(float(x["percent_full"]) for x in (a,b)) < 90, "Threshold")
        masks.add(s["positions_sha256"])
        if seed == 20270101:
            mask = s["positions_sha256"]
    require(len(masks) == 5, "Independent mask seeds")
    require({int(x["chunk_values"]) for x in controls} == {128,256,512,1024}, "Control layouts")
    for x in controls:
        require(x["positions_sha256"] == mask, "Control mask")
        n, k, c = meta["n"], meta["corrections"], int(x["chunk_values"])
        # Compute the same probability with integer combinations.
        pct = 100 * (1 - math.comb(n-k, c)/math.comb(n, c))
        require(abs(pct - float(x["expected_coverage_pct"])) < 0.000001, "Control expectation")
    for case in ("aligned","straddling","scattered","full"):
        rows = [r for r in primary if r["scenario"] == case]
        t = [float(r["elapsed_ms"]) for r in rows]
        print(f"{case:12s} {rows[0]['written_bytes']:>8} bytes. "
              f"Median {median(t):.3f} ms, range {min(t):.3f} to {max(t):.3f} ms")
    print("PASS: 20 main rows, 4 layout controls. All match the recorded target.")


if __name__ == "__main__":
    check()
