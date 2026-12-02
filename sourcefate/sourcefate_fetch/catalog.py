"""TAP schema validation and complete finite link-graph extraction."""

import json
import math
import re
from datetime import datetime, timezone
from importlib.resources import files
from pathlib import Path
from urllib.parse import urlsplit

ESA = "https://gea.esac.esa.int/tap-server/tap"
ARI = "https://gaia.ari.uni-heidelberg.de/tap"
AIP = "https://gaia.aip.de/tap"
ENDPOINTS = (ESA, ARI, AIP)
LIMIT = 40_000
BYTE_LIMIT = 6_000_000
PAD = 5 / 3600
TAP_COLUMNS = "table_name, column_name, datatype, unit, ucd, description"
ROLE_FIELDS = {
    "a": {"id", "ra", "dec"},
    "b": {"id", "ra", "dec"},
    "bAll": {"id", "ra", "dec"},
    "links": {"a_id", "b_id", "angular_distance", "magnitude_difference", "propagated"},
}
ASTROMETRY = ("parallax", "pmra", "pmdec")
SOURCE_FIELDS = ("id", "ra", "dec", "parallax", "parallax_error", "pmra", "pmra_error",
                 "pmdec", "pmdec_error", "g", "color", "ruwe", "model", "demoted")
LINK_FIELDS = ("a_id", "b_id", "angular_distance", "magnitude_difference", "propagated", "probable")


def utc():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def read_json(path):
    return json.loads(path.read_text())


def resources(name):
    return read_json(files(__package__).joinpath(name + ".json"))


def write_json(path, value):
    path.write_text(json.dumps(value, indent=2, allow_nan=False) + "\n")


def native(value):
    import numpy as np

    if np.ma.is_masked(value) or value is None:
        return None
    if hasattr(value, "item"):
        value = value.item()
    if isinstance(value, bytes):
        return value.decode()
    return None if isinstance(value, float) and not math.isfinite(value) else value


class Tap:
    def __init__(self, endpoint, synchronous=False):
        from pyvo.dal import TAPService
        from requests import Session

        class BoundedSession(Session):
            def request(self, method, url, **kwargs):
                if kwargs.get("timeout") is None:
                    kwargs["timeout"] = (12, 75)
                response = super().request(method, url, **kwargs)
                status = response.status_code
                media_type = response.headers.get("Content-Type", "").split(";", 1)[0].strip().lower()
                requested_path = urlsplit(url).path.rstrip("/")
                if status == 429:
                    response.close()
                    raise OSError("TAP returned HTTP 429 (rate or job-queue limit). Retry after the service recovers.")
                if status >= 500:
                    response.close()
                    raise OSError(f"TAP is unavailable (HTTP {status}).")
                if status == 200 and media_type == "text/html" and requested_path.endswith(("/sync", "/async")):
                    response.close()
                    raise OSError("TAP returned an HTML page in place of a query response.")
                return response

        self.endpoint = endpoint
        self.synchronous = synchronous
        self.service = TAPService(endpoint, session=BoundedSession())
        self.log = []

    def query(self, adql, purpose, *, sync=False, maxrec=2 * LIMIT + 1):
        import warnings
        from pyvo.dal.exceptions import DALOverflowWarning

        now = utc()
        with warnings.catch_warnings():
            warnings.simplefilter("error", DALOverflowWarning)
            if sync or self.synchronous:
                result = self.service.run_sync(adql, maxrec=maxrec)
            else:
                job = self.service.submit_job(adql, maxrec=maxrec)
                try:
                    job.run().wait(timeout=90).raise_if_error()
                    result = job.fetch_result()
                finally:
                    try:
                        job.delete()
                    except Exception as error:
                        print(f"Could not delete TAP job: {error}", file=__import__("sys").stderr)
            table = result.to_table()
        self.log.append({"adql": adql, "endpoint": self.endpoint, "utc": now, "rows": len(table), "purpose": purpose})
        return [{name.lower(): native(row[name]) for name in table.colnames} for row in table]


def dump_schema(pair, tap, root):
    snapshots = {}
    for schema in pair["schemas"]:
        start = len(tap.log)
        tables = tap.query(f"SELECT table_name, description FROM TAP_SCHEMA.tables WHERE schema_name = '{schema}'",
                           f"{schema} tables", sync=True)
        if not tables:
            # AIDEV-NOTE Some services qualify schema_name differently but preserve qualified table names.
            tables = tap.query(f"SELECT table_name, description FROM TAP_SCHEMA.tables WHERE table_name LIKE '{schema}.%'",
                               f"{schema} qualified tables", sync=True)
        if not tables:
            raise ValueError(f"{schema} is absent from TAP_SCHEMA at {tap.endpoint}.")
        columns = tap.query(f"SELECT {TAP_COLUMNS} FROM TAP_SCHEMA.columns WHERE table_name LIKE '{schema}.%'",
                            f"{schema} columns", sync=True, maxrec=25_000)
        if not columns:
            raise ValueError(f"{schema} returned no qualified column metadata.")
        snapshots[schema] = {"schema": schema, "tables": tables, "columns": columns, "queries": tap.log[start:]}
    root.mkdir(parents=True, exist_ok=True)
    for schema, snapshot in snapshots.items():
        write_json(root / (schema + ".json"), snapshot)


def validated_roles(pair, schema_root, bindings):
    indexes = {}
    for schema in pair["schemas"]:
        path = schema_root / (schema + ".json")
        if not path.exists():
            raise ValueError(f"Missing {path}. Run sourcefate-fetch schema --pair {pair['id']} first.")
        for col in read_json(path)["columns"]:
            indexes.setdefault(col["table_name"].lower(), {})[col["column_name"].lower()] = col
    roles = pair.get("roles")
    config = None
    if roles is None:
        if not bindings or not bindings.exists():
            raise ValueError("DR4 needs reviewed --bindings with roles and documented primary-link semantics.")
        config = read_json(bindings)
        roles = config["roles"]
        if not config.get("probable_match_reference") or not config.get("all_source_scope_reference") or "bAll" not in roles:
            raise ValueError("Document probable-match semantics and all-source coverage before enabling DR4.")
        if config.get("link_scope") != "selected":
            raise ValueError("DR4 bindings must set link_scope to selected, as documented in ESA DR4 §21.1.")
    metadata = {}
    for role in set(ROLE_FIELDS) & set(roles):
        binding = roles[role]
        table = binding["table"]
        columns = binding["columns"]
        required = ROLE_FIELDS[role] | ({"probable"} if role == "links" and pair["primary"] == "verified-probable" else set())
        if missing := required - columns.keys():
            raise ValueError(f"Missing mapped fields for {role}: {sorted(missing)}")
        if not re.fullmatch(r"[a-zA-Z_][\w]*\.[a-zA-Z_][\w]*", table) or table.lower() not in indexes:
            raise ValueError(f"Unverified TAP table {table}.")
        metadata[role] = {}
        for alias, column in columns.items():
            allowed = LINK_FIELDS if role == "links" else SOURCE_FIELDS
            if alias not in allowed or not re.fullmatch(r"[a-zA-Z_][\w]*", column) or column.lower() not in indexes[table.lower()]:
                raise ValueError(f"Unverified mapping {role}.{alias} → {table}.{column}.")
            metadata[role][alias] = indexes[table.lower()][column.lower()]
    if not {"a", "b", "links"} <= metadata.keys():
        raise ValueError("Bindings must include a, b, and links.")
    return roles, metadata, config


def source_query(binding, where):
    columns = ", ".join(f"{column} AS sf_{alias}" for alias, column in binding["columns"].items())
    return f"SELECT {columns} FROM {binding['table']} WHERE {where}"


def unpack(rows):
    for row in rows:
        result = {key.removeprefix("sf_"): val for key, val in row.items()}
        for key in ("probable", "propagated"):
            val = result.get(key)
            if val is not None:
                if str(val).lower() not in ("true", "false", "1", "0", "t", "f"):
                    raise ValueError(f"Unrecognized TAP boolean {val!r}.")
                result[key] = str(val).lower() in ("true", "1", "t")
        if result.get("model") is not None:
            result["model"] = str(result["model"])
        yield result


def batches(ids, size=500):
    values = sorted(ids)
    for i in range(0, len(values), size):
        yield ",".join(map(str, values[i:i + size]))


def by_ids(tap, binding, ids, alias, purpose, *, sync=False):
    column = binding["columns"][alias]
    for batch in batches(ids, size=75 if sync else 500):
        yield from unpack(tap.query(source_query(binding, f"{column} IN ({batch})"), purpose, sync=sync))


def cone_where(binding, cone, pad=PAD):
    col = binding["columns"]
    return (f"1 = CONTAINS(POINT('ICRS', {col['ra']}, {col['dec']}), "
            f"CIRCLE('ICRS', {cone['ra']:.10f}, {cone['dec']:.10f}, {cone['radius'] + pad:.10f}))")


def seed_cone(tap, roles, cone):
    for attempt in range(9):
        counts = {}
        for role in ("a", "b", "bAll"):
            if role not in roles:
                continue
            role_binding = roles[role]
            where = cone_where(role_binding, cone)
            rows = tap.query(f"SELECT COUNT(*) AS total FROM {role_binding['table']} WHERE {where}",
                             f"padded cone count ({role})")
            counts[role] = rows[0]["total"]
        if max(counts.get("a", 0), counts.get("b", 0), counts.get("bAll", 0)) <= LIMIT:
            break
        cone["radius"] *= 0.7
    else:
        raise ValueError("Could not fit padded cone in the row budget.")
    seed = {}
    for role, count in counts.items():
        rows = list(unpack(tap.query(source_query(roles[role], cone_where(roles[role], cone)), f"padded cone ({role})")))
        if len(rows) != count:
            raise ValueError(f"{role} COUNT(*) was {count}, received {len(rows)} rows.")
        seed[role] = {row["id"]: row for row in rows}
    return seed


def equal_ids(tap, binding, ids, purpose, *, sync=False):
    col = binding["columns"]["id"]
    for batch in batches(ids, size=75 if sync else 500):
        rows = tap.query(f"SELECT {col} AS sf_id FROM {binding['table']} WHERE {col} IN ({batch})", purpose, sync=sync)
        yield from (row["sf_id"] for row in rows)


def extract(tap, roles, seed, *, sync=False, selected_links_only=False):
    a = seed.get("a", {})
    b = seed.get("b", {})
    b_all = seed.get("bAll", {})
    # AIDEV-NOTE Expand the complete connected graph from the padded cone.
    # A link may cross both the comparison cone and its padding.
    known_a, known_b = set(a), set(b)
    if not selected_links_only:
        known_b.update(b_all)
    checked_a, checked_b = set(), set()
    links = {}
    while (todo_a := known_a - checked_a) or known_b - checked_b:
        todo_b = known_b - checked_b
        for ids, alias in ((todo_a, "a_id"), (todo_b, "b_id")):
            for edge in by_ids(tap, roles["links"], ids, alias, f"link closure ({alias})", sync=sync):
                pair = edge["a_id"], edge["b_id"]
                if pair in links and links[pair] != edge:
                    raise ValueError(f"Conflicting link rows for {pair}.")
                links[pair] = edge
                known_a.add(pair[0])
                known_b.add(pair[1])
        checked_a.update(todo_a)
        checked_b.update(todo_b)
        if max(len(known_a), len(known_b)) > LIMIT or len(links) > 2 * LIMIT:
            raise ValueError("Expanded graph exceeds the pack budget. Select a smaller field or fewer IDs.")
    a.update((row["id"], row) for row in by_ids(tap, roles["a"], known_a - a.keys(), "id", "linked older records", sync=sync))
    b.update((row["id"], row) for row in by_ids(tap, roles["b"], known_b - b.keys(), "id", "linked newer selected records", sync=sync))
    if "bAll" in roles and not selected_links_only:
        missing = known_b - b.keys() - b_all.keys()
        b_all.update((row["id"], row) for row in by_ids(tap, roles["bAll"], missing, "id", "linked newer all-source records", sync=sync))
    selected_ids = b.keys() & b_all.keys()
    if selected_links_only:
        # AIDEV-NOTE Both DR4 tables can carry the same ID at different catalog positions.
        selected_ids.update(equal_ids(tap, roles["b"], b_all.keys() - b.keys(),
                                      "selected-table membership of all-source rows", sync=sync))
    for id_ in selected_ids:
        del b_all[id_]
    available_b = b.keys() if selected_links_only else b.keys() | b_all.keys()
    if known_a - a.keys() or known_b - available_b:
        raise ValueError("A link endpoint could not be fetched in the verified link scope. Pack would be incomplete.")
    if not selected_links_only:
        for row in b_all.values():
            row["demoted"] = True
    # Equal IDs can refer to a row far outside the cone, so query equality independently.
    candidates = a.keys() - available_b
    same_ids = set()
    for role in ("b",) if selected_links_only else ("b", "bAll"):
        if role in roles:
            same_ids.update(equal_ids(tap, roles[role], candidates - same_ids, f"equal-ID existence ({role})", sync=sync))
    return {"a": list(a.values()), "b": list(b.values()), "b_all": list(b_all.values()),
            "links": list(links.values())}, sorted(map(str, same_ids))


def classifications(data, cone, same_ids, primary, *, selected_links_only=False):
    a = {row["id"]: row for row in data["a"]}
    b = {row["id"]: row for row in data["b"]}
    if not selected_links_only:
        b.update((row["id"], row) for row in data["b_all"])
    links = {}
    for edge in data["links"]:
        links.setdefault(("a", edge["a_id"]), []).append(edge)
        links.setdefault(("b", edge["b_id"]), []).append(edge)
    seen = set()
    same = set(b) | {int(value) for value in same_ids}
    for side, rows in (("a", a), ("b", b)):
        for id_ in rows:
            seed = (side, id_)
            if seed in seen:
                continue
            seen.add(seed)
            left, right, edges, pending = [], [], [], [seed]
            while pending:
                kind, key = pending.pop()
                (left if kind == "a" else right).append((a if kind == "a" else b)[key])
                for edge in links.get((kind, key), ()):
                    if kind == "a":
                        edges.append(edge)
                    other = ("b", edge["b_id"]) if kind == "a" else ("a", edge["a_id"])
                    if other not in seen:
                        seen.add(other)
                        pending.append(other)
            if cone and not in_cone(left + right, cone):
                continue
            n, m = len(left), len(right)
            if not n:
                kind = "appeared"
            elif not m:
                kind = "vanished"
            elif n == m == 1:
                kind = "kept" if left[0]["id"] == right[0]["id"] else "renumbered"
            elif n == 1:
                kind = "split"
            elif m == 1:
                kind = "merged"
            else:
                kind = "ambiguous"
            traps = set()
            for row in left:
                if row["id"] not in same:
                    continue
                candidates = links.get(("a", row["id"]), ())
                if primary == "nearest":
                    valid = [edge for edge in candidates if edge.get("angular_distance") is not None]
                    if valid:
                        closest = min(edge["angular_distance"] for edge in valid)
                        candidates = [edge for edge in valid if edge["angular_distance"] == closest]
                    else:
                        candidates = []
                    if len(candidates) > 1:
                        continue
                else:
                    candidates = [edge for edge in candidates if edge.get("probable") is True]
                    if not candidates:
                        continue
                if not any(edge["b_id"] == row["id"] for edge in candidates):
                    traps.add(row["id"])
            yield kind, left, right, edges, traps


def in_cone(rows, cone):
    def unit(ra, dec):
        ra, dec = math.radians(ra), math.radians(dec)
        return math.cos(dec) * math.cos(ra), math.cos(dec) * math.sin(ra), math.sin(dec)

    center = unit(cone["ra"], cone["dec"])
    summed = [sum(col) for col in zip(*(unit(row["ra"], row["dec"]) for row in rows))]
    dot = sum(a * b for a, b in zip(center, summed))
    return dot >= math.hypot(*summed) * math.cos(math.radians(cone["radius"]))


def summary(parts, outside_link_scope=0):
    counts = dict.fromkeys(("a", "b", "bAll", "id_trap", "kept", "renumbered", "split",
                            "merged", "ambiguous", "vanished", "appeared"), 0)
    counts["bAll"] = outside_link_scope
    for kind, left, right, _, traps in parts:
        counts[kind] += 1
        counts["a"] += len(left)
        counts["b"] += sum(not row.get("demoted", False) for row in right)
        counts["bAll"] += sum(row.get("demoted", False) for row in right)
        counts["id_trap"] += len(traps)
    return counts
