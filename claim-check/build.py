"""Produce the review tables and ground truth from archived public measurements."""
import csv
import json
import random
from pathlib import Path
from statistics import mean, median

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "inputs"


def read_csv(name):
    with (SRC / name).open() as f:
        return list(csv.DictReader(f))


def build():
    raw = json.loads((SRC / "aggregate.json").read_text())
    g = json.loads((SRC / "summary.json").read_text())
    primary = read_csv("primary.csv")
    controls = read_csv("control.csv")
    z = {(row["scenario"], int(row["seed"]) % 100):float(row["elapsed_ms"]) for row in primary}
    c = {int(row["chunk_values"]):row for row in controls}
    c[8192] = next(x for x in primary if x["scenario"]=="scattered" and x["seed"]=="20270101")
    v = {(row["delay_ms"],row["workers"],row["probes"]):row for row in raw if row["kind"]=="delay"}
    if len(z)!=20 or len(v)!=12 or len(c)!=5:
        raise ValueError("Unexpected evidence dimensions")

    def metric(d,w,p,m="mean"):
        return round(v[d,w,p]["milliseconds"][m],6)

    def series(label):
        return [z[label,i] for i in range(1,6)]

    def size(k, field="written_bytes"):
        return int(c[k][field])

    def speed(p, m="mean"):
        return metric(20,1,p,m)/metric(20,8,p,m)

    def saving(k):
        return 100*(1-size(k)/size(8192))

    def render(value, decimals):
        return f"{value:.{decimals}f}"

    lines = ["GAIA: counts of keys. Rows = integer after parsing. Columns = returned decimal vs original.",
             "parsed,same,changed"]
    for label in ("exact","rounded"):
        lines.append(f"{label},{g[label+'_same']},{g[label+'_changed']}")
    lines += ["","ZARR_TIMES: milliseconds, columns give run 1 through 5.",
              "scenario,run1,run2,run3,run4,run5"]
    for label in ("aligned","straddling","scattered","full"):
        lines.append(label+","+",".join(map(str,series(label))))
    lines += ["","ZARR_LAYOUT: scattered updates, first run only.",
              "chunk_length,writes,total_chunks,written_bytes,starting_bytes,restored_bytes"]
    for k in sorted(c):
        lines.append(",".join(map(str,[k]+[size(k,f) for f in
                     ("writes","chunk_count","written_bytes","starting_bytes","full_bytes")])))
    lines += ["","STATICVEC: delay experiment. p50 means median. p95 means 95th percentile.",
              "delay_ms,workers,probes,mean_ms,p50_ms,p95_ms"]
    for d,w,p in sorted(v):
        lines.append(",".join(map(str,[d,w,p]+[metric(d,w,p,m) for m in ("mean","p50","p95")])))
    evidence = "\n".join(lines)+"\n"
    items = []

    def item(group, wording, actual, digits, other=None, origin=""):
        expected = render(actual,digits)
        shown = render(other,digits) if other is not None else expected
        if other is not None and (shown == expected or not origin):
            raise ValueError("Degenerate substitution")
        items.append(dict(kind=group, claim=wording.replace("@",shown),
                          expected=expected, shown=shown, verdict="T" if expected==shown else "F",
                          alternate=origin))

    def direct(*args):
        item("lookup",*args)

    def derived(*args):
        item("calculation",*args)

    direct("Gaia: @ keys were exact after parsing and came back unchanged.",g["exact_same"],0,
           g["rounded_same"],"Rounded and unchanged")
    direct("Gaia: @ keys were rounded and came back changed.",g["rounded_changed"],0)
    direct("Zarr: the scattered assignment in run 2 took @ ms.",z["scattered",2],3)
    direct("Zarr: the full assignment in run 4 took @ ms.",z["full",4],3,
           z["full",5],"Full run 5")
    direct("Zarr: at length 256 the restored payload was @ bytes.",size(256,"full_bytes"),0,
           size(256,"starting_bytes"),"Starting payload at length 256")
    direct("Zarr: at length 512 there were @ writes.",size(512,"writes"),0)
    direct("Zarr: at length 128 the scattered patch wrote @ bytes.",size(128),0)
    direct("Zarr: at length 1024 the starting payload was @ bytes.",size(1024,"starting_bytes"),0,
           size(1024),"Written bytes at length 1024")
    direct("StaticVec: at delay 0 with 1 worker and 64 probes the median was @ ms.",
           metric(0,1,64,"p50"),4,metric(0,1,64),"Mean instead of median")
    direct("StaticVec: at delay 20 with 8 workers and 16 probes p95 was @ ms.",metric(20,8,16,"p95"),3)
    direct("StaticVec: at delay 20 with 1 worker and 256 probes the mean was @ ms.",
           metric(20,1,256),3,metric(20,1,256,"p50"),"Median instead of mean")
    direct("StaticVec: at delay 0 with 8 workers and 256 probes the median was @ ms.",metric(0,8,256,"p50"),3)

    derived("Gaia: of keys exact after parsing, @% came back changed.",
            100*g["exact_changed"]/(g["exact_changed"]+g["exact_same"]),2)
    derived("Gaia: of keys that came back unchanged, @% were exact after parsing.",
            100*g["exact_same"]/(g["exact_same"]+g["rounded_same"]),2,
            100*g["rounded_same"]/(g["exact_same"]+g["rounded_same"]),"Rounded share of unchanged")
    full, scatter = series("full"), series("scattered")
    derived("Zarr: the arithmetic mean of the five scattered times was @ ms.",mean(scatter),3)
    derived("Zarr: the mean of the five full times was @ ms.",mean(full),3,
            median(full),"Median full time")
    derived("Zarr: the ratio of the median scattered time to the median full time was @.",
            median(scatter)/median(full),3,mean(scatter)/mean(full),"Ratio of mean times")
    derived("Zarr: the arithmetic mean of the five paired scattered/full time ratios was @.",
            mean(a/b for a,b in zip(scatter,full)),3)
    derived("Zarr: at length 256 the patch wrote @% of its restored payload.",
            100*size(256)/size(256,"full_bytes"),3,100*size(256)/size(256,"starting_bytes"),
            "Starting payload as denominator")
    derived("Zarr: moving from length 8192 to 128 reduced bytes written by @% relative to 8192.",
            saving(128),3)
    derived("Zarr: at length 128, @% of all chunks were written.",
            100*size(128,"writes")/size(128,"chunk_count"),3,100*size(128)/size(128,"full_bytes"),
            "Percentage of restored bytes instead of chunks")
    derived("StaticVec: at delay 20 with 64 probes, 1-worker mean divided by 8-worker mean was @.",
            speed(64),3)
    derived("StaticVec: at delay 20 with 256 probes, 1-worker p50 divided by 8-worker p50 was @.",
            speed(256,"p50"),3,speed(256),"Ratio of means instead of medians")
    derived("StaticVec: at delay 20, the arithmetic mean of the three 1-worker/8-worker mean-time ratios across probe counts was @.",
            mean(speed(p) for p in (16,64,256)),3)
    random.Random(39129).shuffle(items)
    for i,row in enumerate(items,1):
        row["id"]=f"{i:02d}"
    return evidence,items


def packet(evidence,items):
    return evidence+"\nCLAIMS\n"+"\n".join(x["id"]+" "+x["claim"] for x in items)+"\n"


if __name__=="__main__":
    evidence,items=build()
    (ROOT/"packet.txt").write_text(packet(evidence,items))
    (ROOT/"key.json").write_text(json.dumps(items,indent=2)+"\n")
