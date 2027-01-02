"""Local-only Playground planning and review. No network, publishing or Git writes."""
import argparse
import fcntl
import json
import os
import sys
from collections import Counter
from datetime import date, datetime
from zoneinfo import ZoneInfo
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
GROUPS = ("ai-math", "systems", "archives")
SOURCES = json.loads((ROOT / "sources.yaml").read_text())
CATALOG = {k: v for group in SOURCES.values() for k, v in group.items()}
STATES = {"fresh", "quiet", "failed", "stale", "inactive"}
COST_LIMIT = 1140  # Target 19 active minutes, including discovery and replies.


def require(test, message):
    if not test:
        raise ValueError(message)


def iso(day):
    parsed = date.fromisoformat(day)
    require(day == parsed.isoformat(), "Use YYYY-MM-DD")
    return parsed


def stats(data, day):
    counts = {k: Counter() for k in CATALOG}
    for stamp, run in data["days"].items():
        if not 0 <= (iso(day) - iso(stamp)).days < 30:
            continue
        for source, status in run["scans"].items():
            if source not in counts:
                continue
            c = counts[source]
            c[status] += 1
            if status == "fresh":
                c["useful"] += int(run["leads"].get(source, 0) > 0)
            if run["status"] == "published" and source == run["choices"][run["position"]]["source"]:
                c["published"] += 1
    result = {}
    for source, c in counts.items():
        tier = "experimental" if source in SOURCES["experimental"] else "rotating"
        if source in SOURCES["core"]:
            tier = "core"
        elif c["fresh"] >= 3 and c["useful"] >= 2 and c["useful"] * 2 >= c["fresh"]:
            tier = "productive"
        elif c["fresh"] >= 5 and not c["useful"]:
            tier = "dormant"
        result[source] = dict(c, tier=tier)
    return result


def plan(data, day):
    score = stats(data, day)
    history = sorted((k, v) for k, v in data["days"].items() if k < day)
    last = {key: stamp for stamp, run in history for key in run["scans"]}
    today = iso(day)
    def order(keys):
        def priority(k):
            age = (today - iso(last[k])).days if k in last else 10000
            weight = 2 if score[k]["tier"] == "productive" else 1
            return -age * weight
        return sorted((k for k in keys if score[k]["tier"] != "dormant"
                       or k not in last or (today - iso(last[k])).days >= 30), key=priority)
    n = len(history) % len(GROUPS)
    primary, secondary = GROUPS[n], GROUPS[(n + 1) % len(GROUPS)]
    signals = Counter()
    weights = {"approve": 1, "more": 2, "less": -2, "deeper": 2, "useful": 2, "surprising": 1}
    for item in data["signals"]:
        if 0 <= (today - iso(item["day"])).days < 30:
            for label in {item["domain"], item["topic"]}:
                signals[label] += weights[item["action"]]
    def pick(keys, size):
        return {k: CATALOG[k] for k in order(keys)[:size]}
    avoid = []
    for stamp, run in history[-7:]:
        if (today - iso(stamp)).days > 7:
            continue
        cutoff = run["position"] + int(run["status"] in {"skipped", "exhausted"})
        avoid.extend(q["question"] for q in run["choices"][:cutoff])
    return {"avoid_repeats": avoid, "core": SOURCES["core"], "primary": pick(SOURCES[primary], 3),
            "optional": pick(SOURCES[secondary], 1),
            "trial": pick(SOURCES["experimental"], 1),
            "private_tiebreaks": {k: max(-3, min(3, v)) for k, v in signals.items()}}


def proposal(run):
    if run["status"] != "pending":
        return {"status": run["status"]}
    q = run["choices"][run["position"]]
    return dict(q, id=run["id"], remaining_seconds=COST_LIMIT - run["seconds"])


def queue(data, day, event):
    iso(day)
    days = data["days"]
    require(not days or day > max(days), "Existing or older day. Do not reset.")
    scans, leads, choices = (event[k] for k in ("scans", "leads", "choices"))
    require(set(scans) <= CATALOG.keys() and set(scans.values()) <= STATES, "Invalid scans")
    require(set(leads) <= set(scans) and all(type(n) is int and n >= 0 for n in leads.values()), "Invalid leads")
    require(len(choices) <= 3, "At most three choices")
    require(len({q["question"].strip().lower() for q in choices}) == len(choices), "Duplicate question")
    avoid = {q.strip().casefold() for q in plan(data, day)["avoid_repeats"]}
    for q in choices:
        require(q["question"].strip().casefold() not in avoid, "Recently passed question")
        for k in ("domain", "topic", "question", "title", "why", "metric", "link", "source"):
            require(isinstance(q[k], str) and q[k].strip(), "Missing " + k)
        require(len(q["title"]) <= 80 and urlsplit(q["link"]).scheme == "https", "Invalid title or link")
        require(leads.get(q["source"], 0) and scans[q["source"]] == "fresh", "No fresh lead")
    require(all(run["status"] != "approved" for run in days.values()), "Reconcile unfinished approved run first")
    for run in days.values():
        if run["status"] == "pending":
            run["status"] = "expired"
    days[day] = dict(id=day+"-1", scans=scans, leads=leads, choices=choices,
                     rejected=event.get("rejected", []), position=0, seconds=0,
                     status="pending" if choices else "no-candidate")
    return days[day]


def apply(data, e, today):
    action = e["action"]
    if action == "queue":
        require(e["day"] == today, "Use current Pacific date")
        run = queue(data, e["day"], e)
    else:
        day, i = e["id"].rsplit("-", 1)
        run = data["days"][day]
        require(run["id"] == e["id"] and run["choices"], "Not the current question")
        q = run["choices"][int(i)-1]
        if action in {"more", "less", "deeper", "useful", "surprising"}:
            signal(data, run, q, e)
            if run["status"] not in {"pending", "approved"}:
                return {"feedback": action, "status": run["status"]}
        elif action == "finish":
            require(run["status"] == "approved", "No approval")
            require(e["outcome"] in {"published", "inconclusive", "blocked", "unverified"}, "Invalid outcome")
            require(type(e["iterations"]) is int and e["iterations"] == run.get("iterations", 0), "Iteration mismatch")
            if e["outcome"] == "published":
                require(run.get("publishing") and e["url"].startswith("https://ejoliet.github.io/blog/") and
                        e["commit"] and e["share"], "Missing preflight, evidence or Share block")
        else:
            require(day == today and day == max(data["days"]), "Expired proposal")
            if action in {"step", "publish"}:
                require(run["status"] == "approved" and not run.get("publishing"), "No active study")
                if action == "step":
                    require(run.get("iterations", 0) < 3, "Iteration cap")
                else:
                    require(run.get("iterations", 0) > 0 and e.get("commit"), "No experiment or evidence")
            else:
                require(run["status"] == "pending", "No active proposal")
                require(action in {"approve", "shuffle", "skip"}, "Unknown action")
    require(type(e["seconds"]) is int and e["seconds"] >= 0, "Report active seconds")
    run["seconds"] += e["seconds"]
    if run["seconds"] >= COST_LIMIT:
        run["status"] = "timeout"
        if action == "finish":
            run["result"] = e
        return {"status": "timeout"}
    if action == "approve":
        run["status"] = "approved"
        signal(data, run, q, e)
        return {"status": "approved", "id": run["id"], "remaining_seconds": COST_LIMIT - run["seconds"],
                "choice": q}
    if action == "step":
        require(run["seconds"] < 840, "Experiment cutoff")
        run["iterations"] = run.get("iterations", 0) + 1
        return {"status": "step", "iteration": run["iterations"], "max_seconds": 840-run["seconds"]}
    if action == "publish":
        run["publishing"] = e["commit"]
        return {"status": "publish", "remaining_seconds": COST_LIMIT-run["seconds"]}
    if action == "finish":
        require(not run.get("publishing") or e.get("commit") == run["publishing"], "Wrong evidence")
        run.update(status=e["outcome"], result=e)
    if action == "shuffle":
        if run["position"] + 1 < len(run["choices"]):
            run["position"] += 1
            run["id"] = f'{day}-{run["position"] + 1}'
        else:
            run["status"] = "exhausted"
    if action == "skip":
        run["status"] = "skipped"
    return proposal(run)


def signal(data, run, q, e):
    if not any(s["id"] == e["id"] and s["action"] == e["action"] for s in data["signals"]):
        data["signals"].append(dict(id=e["id"], day=e["id"][:-2], action=e["action"],
                                    domain=q["domain"], topic=q["topic"]))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["plan", "event", "review"])
    parser.add_argument("state", type=Path)
    parser.add_argument("day", nargs="?")
    args = parser.parse_args()
    path = args.state.resolve()
    require(not path.is_relative_to(ROOT), "Keep state outside the checkout")
    event = json.load(sys.stdin) if args.command == "event" else None
    with path.with_name(path.name + ".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        data = json.loads(path.read_text())
        require(data["schema"] == 1, "Unexpected private schema")
        if args.command == "event":
            today = datetime.now(ZoneInfo("America/Los_Angeles")).date().isoformat()
            result = apply(data, event, today)
            tmp = path.with_name("." + path.name + ".tmp")
            with tmp.open("x") as f:
                os.fchmod(f.fileno(), 0o600)
                json.dump(data, f, indent=2, ensure_ascii=False)
                f.write("\n")
            os.replace(tmp, path)
        else:
            iso(args.day)
            result = (plan if args.command == "plan" else stats)(data, args.day)
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, KeyError, IndexError, TypeError) as exc:
        sys.exit(f"Stopped: {exc}")
