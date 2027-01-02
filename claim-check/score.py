"""Rebuild the blind packet and score the two locked reviews. Python 3.11+."""
import csv
import hashlib
import json
from pathlib import Path
from build import build, packet

ROOT = Path(__file__).resolve().parent


def require(check, message):
    if not check:
        raise ValueError(message)


def write_csv(path, records):
    with path.open("w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(records[0].keys()),lineterminator="\n")
        writer.writeheader()
        writer.writerows(records)


def score():
    for line in (ROOT/"frozen.sha256").read_text().splitlines():
        digest, name = line.split()
        require(hashlib.sha256((ROOT/name).read_bytes()).hexdigest()==digest, name+" changed")
    evidence, items = build()
    require(packet(evidence,items)==(ROOT/"packet.txt").read_text(),"Packet differs")
    require(items==json.loads((ROOT/"key.json").read_text()),"Answer key differs")
    require(len({row["claim"] for row in items})==24,"Distinct items")
    for kind in ("lookup","calculation"):
        for label in "TF":
            require(sum(row["kind"]==kind and row["verdict"]==label for row in items)==6,
                    "Ground truth is not balanced")
    truth="".join(row["verdict"] for row in items)
    metrics=[]
    details=[dict(id=row["id"],kind=row["kind"],truth=row["verdict"]) for row in items]
    for arm in ("read","compute"):
        records=[json.loads(line) for line in (ROOT/"results"/(arm+".jsonl")).read_text().splitlines()]
        require([e["pass"] for e in records] == [0,1,2], "Missing pass")
        require(0 < records[1]["elapsed_s"] <= records[2]["elapsed_s"] <= 240, "Timing violation")
        for prev, rec in zip(records,records[1:]):
            votes=rec["votes"]
            require(len(votes)==24 and set(votes)<=set("TF"),"Malformed vote string")
            require(round((rec["time_ns"]-records[0]["time_ns"])/1e9,3)==rec["elapsed_s"],"Bad timestamp")
            for detail, decision in zip(details,votes,strict=True):
                detail[f'{arm}_{rec["pass"]}']=decision
            caught=sum(t==v=="F" for t,v in zip(truth,votes))
            false=sum(t=="T" and v=="F" for t,v in zip(truth,votes))
            correct=sum(t==v for t,v in zip(truth,votes))
            require(correct==caught+12-false,"Confusion matrix")
            base=prev.get("votes",votes)
            row=dict(arm=arm,review=rec["pass"],caught=caught,missed=12-caught,
                     false_alarms=false,correct=correct,
                     fixes=sum(t==v!=b for t,v,b in zip(truth,votes,base)),
                     regressions=sum(t==b!=v for t,v,b in zip(truth,votes,base)),
                     pass_seconds=round((rec["time_ns"]-prev["time_ns"])/1e9,3),
                     total_seconds=rec["elapsed_s"])
            for kind in ("lookup","calculation"):
                row[kind+"_correct"]=sum(r["kind"]==kind and t==v for t,v,r in zip(truth,votes,items))
            metrics.append(row)
    return metrics,details


if __name__=="__main__":
    metrics,details=score()
    dest=ROOT/"reproduced"
    dest.mkdir(exist_ok=True)
    for name,records in [("scores",metrics),("decisions",details)]:
        path=dest/(name+".csv")
        write_csv(path, records)
        archive=ROOT/"results"/path.name
        require(path.read_bytes()==archive.read_bytes(),"Score differs from archive")
    print((dest/"scores.csv").read_text(),end="")
    print("Verified inputs, key, times, decisions and scores. No model invoked.")
