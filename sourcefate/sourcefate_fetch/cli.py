"""Generate portable, provenance-bearing Gaia field packs."""

import argparse
import csv
import hashlib
from importlib.metadata import PackageNotFoundError, distribution
import json
import math
from pathlib import Path
import re
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

from . import catalog as cat


def arguments():
    parser = argparse.ArgumentParser(prog="sourcefate-fetch", description=__doc__)
    shared = argparse.ArgumentParser(add_help=False)
    shared.add_argument("--pair", choices=("dr2-dr3", "dr3-dr4"), default="dr3-dr4")
    shared.add_argument("--tap", choices=cat.ENDPOINTS, help="Use exactly this TAP service.")
    shared.add_argument("--schema-dir", type=Path, default=Path("schema"))
    shared.add_argument("--bindings", type=Path, help="Reviewed DR4 role mapping.")
    shared.add_argument("--sync", action="store_true", help="Use TAP sync for bounded field queries.")
    modes = parser.add_subparsers(dest="mode", required=True)
    modes.add_parser("schema", parents=[shared], help="Read TAP_SCHEMA from a released archive.")
    field = modes.add_parser("field", parents=[shared], help="Build a tour pack or custom cone.")
    field.add_argument("id")
    field.add_argument("--cone", type=float, nargs=3, metavar=("RA", "DEC", "RADIUS"))
    field.add_argument("--simbad", help="Resolve this object with IVO_SIMBADPOINT.")
    field.add_argument("--radius", type=float, default=0.05, help="Cone radius in degrees for --simbad.")
    field.add_argument("--out", type=Path)
    ids = modes.add_parser("ids", parents=[shared], help="Resolve published links for DR2 or DR3 source IDs.")
    ids.add_argument("file", type=Path)
    ids.add_argument("--out", type=Path, default=Path("id-results"))
    return parser.parse_args()


def ids_from(path):
    ids = set()
    for token in re.split(r"[\s,]+", path.read_text().strip()):
        if not re.fullmatch(r"[1-9][0-9]{0,18}", token) or int(token) > 9223372036854775807:
            raise ValueError(f"Invalid Gaia source ID: {token!r}")
        ids.add(int(token))
    if len(ids) > 200:
        raise ValueError("Use at most 200 IDs per lookup.")
    return ids


def get_cone(args, tap):
    field = next((row.copy() for row in cat.resources("tours") if row["id"] == args.id), None)
    if args.cone or args.simbad:
        if args.cone and args.simbad:
            raise ValueError("Choose either --cone or --simbad.")
        if args.simbad:
            if not re.fullmatch(r"[\w .+*()\-]{1,80}", args.simbad):
                raise ValueError("Unsupported character in SIMBAD object name.")
            point = f"IVO_SIMBADPOINT('{args.simbad}')"
            rows = tap.query(f"SELECT TOP 1 COORD1({point}) AS ra, COORD2({point}) AS dec FROM TAP_SCHEMA.schemas",
                             "SIMBAD name resolution", sync=True)
            values = (rows[0]["ra"], rows[0]["dec"], args.radius)
        else:
            values = args.cone
        field = {"id": args.id, "name": args.simbad or args.id, **dict(zip(("ra", "dec", "radius"), values))}
    if not field:
        raise ValueError("Unknown field. Use beehive, omega-cen, ngp, or supply --cone.")
    if not (0 <= field["ra"] < 360 and -90 <= field["dec"] <= 90 and 0 < field["radius"] <= 5):
        raise ValueError("Cone requires 0 ≤ RA < 360, −90 ≤ Dec ≤ 90, and 0 < radius ≤ 5 degrees.")
    return field


def parquet(path, rows, keys):
    import pyarrow as pa
    from pyarrow import parquet as pq

    integer = {"id", "a_id", "b_id"}
    boolean = {"demoted", "propagated", "probable"}
    schema = pa.schema([(key, pa.int64() if key in integer else pa.bool_() if key in boolean
                         else pa.string() if key == "model" else pa.float64()) for key in keys])
    pq.write_table(pa.Table.from_pylist(rows, schema=schema), path, compression="zstd")


def checksum(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def version():
    try:
        package = distribution("sourcefate-fetch")
        installed = json.loads(package.read_text("direct_url.json") or "{}")
        if commit := installed.get("vcs_info", {}).get("commit_id"):
            return commit
    except PackageNotFoundError:
        pass
    checkout = Path(__file__).resolve().parent.parent
    if (checkout / "pyproject.toml").is_file() and shutil.which("git"):
        result = subprocess.run(["git", "-C", str(checkout), "rev-parse", "HEAD"], capture_output=True, text=True, check=False)
        if result.returncode == 0:
            return result.stdout.strip()
    return "sourcefate-fetch-0.1.0 (package without VCS metadata)"


def uid_row(group, requested):
    kind, left, right, edges, traps = group
    flags = []
    if requested in traps:
        flags.append("id_trap")
    if edges and any(row.get("demoted") for row in right):
        flags.append("demoted")
    if any(edge.get("propagated") is False for edge in edges):
        flags.append("no_pm")
    row = {"older_id": requested, "newer_ids": " ".join(str(item["id"]) for item in right), "class": kind}
    if len(left) == len(right) == 1:
        a, b = left[0], right[0]
        if a.get("model") is not None and b.get("model") is not None and a["model"] != b["model"]:
            flags.append("model_changed")
        for key in cat.ASTROMETRY:
            if a.get(key) is not None and b.get(key) is not None:
                row["delta_" + key] = b[key] - a[key]
                err = key + "_error"
                if a.get(err) is not None and b.get(err) is not None and min(a[err], b[err]) >= 0:
                    uncertainty = math.hypot(a[err], b[err])
                    if uncertainty > 0:
                        row["z_" + key] = row["delta_" + key] / uncertainty
    return {**row, "flags": " ".join(flags)}


def write_pack(out, data, meta, parts, requested=None):
    out = out.resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix=".sourcefate-", dir=out.parent) as tmp:
        directory = Path(tmp)
        for name, rows in data.items():
            parquet(directory / f"{name}.parquet", rows, cat.LINK_FIELDS if name == "links" else cat.SOURCE_FIELDS)
        outside_scope = 0
        if meta.get("linkScope") == "selected":
            cone = meta["cone"]
            outside_scope = sum(cone is None or cat.in_cone([row], cone) for row in data["b_all"])
        cat.write_json(directory / "summary.json", cat.summary(parts, outside_scope))
        if requested is not None:
            by_id = {row["id"]: group for group in parts for row in group[1] if row["id"] in requested}
            with (directory / "ids.csv").open("w", newline="") as file:
                cols = ["older_id", "newer_ids", "class", "flags"] + [f"{prefix}_{q}" for q in cat.ASTROMETRY for prefix in ("delta", "z")]
                writer = csv.DictWriter(file, cols)
                writer.writeheader()
                for id_ in sorted(requested):
                    writer.writerow(uid_row(by_id[id_], id_) if id_ in by_id else {"older_id": id_, "class": "not found"})
        meta["sha256"] = {path.name: checksum(path) for path in sorted(directory.iterdir())}
        cat.write_json(directory / "meta.json", meta)
        if sum(path.stat().st_size for path in directory.iterdir()) > cat.BYTE_LIMIT:
            raise ValueError("Pack exceeds 6 MB. Try a smaller cone.")
        if out.exists():
            if not out.is_dir() or any(path.name not in meta["sha256"] and path.name != "meta.json" for path in out.iterdir()):
                raise ValueError(f"Output directory {out} contains unrelated files.")
        # Move the complete directory on the same filesystem. Restore the previous pack on error.
        backup = out.with_name(out.name + ".previous")
        if backup.exists():
            raise ValueError(f"Interrupted write at {backup}. Recover that pack before overwriting.")
        if out.exists():
            out.rename(backup)
        try:
            directory.rename(out)
        except Exception:
            if backup.exists():
                backup.rename(out)
            raise
        if backup.exists():
            shutil.rmtree(backup)
    print(out)


def run(args, pair, endpoint):
    tap = cat.Tap(endpoint, synchronous=args.sync)
    if args.mode == "schema":
        cat.dump_schema(pair, tap, args.schema_dir)
        print(args.schema_dir.resolve())
        return
    if args.mode == "field" and not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,60}", args.id):
        raise ValueError("Use lowercase letters, digits and hyphens for the field ID.")
    tool_commit = version()
    roles, columns, bindings = cat.validated_roles(pair, args.schema_dir, args.bindings)
    requested = None
    if args.mode == "field":
        cone = get_cone(args, tap)
        seed = cat.seed_cone(tap, roles, cone)
        out = args.out or Path("fields", pair["id"], args.id)
    else:
        requested = ids_from(args.file)
        seed = {"a": {row["id"]: row for row in cat.by_ids(tap, roles["a"], requested, "id", "requested older IDs", sync=True)}}
        cone = None
        out = args.out
    selected_links_only = bindings is not None and bindings["link_scope"] == "selected"
    data, same_ids = cat.extract(tap, roles, seed, sync=args.mode == "ids", selected_links_only=selected_links_only)
    parts = list(cat.classifications(data, cone, same_ids, pair["primary"], selected_links_only=selected_links_only))
    meta = {"format": 1, "pair": pair["id"], "field": cone or {"id": "ids", "name": "ID lookup"},
            "cone": cone, "padding_arcsec": 5, "endpoint": endpoint, "generated_at": cat.utc(), "tool_commit": tool_commit,
            "queries": tap.log, "columns": columns, "roles": roles, "sameIds": same_ids}
    if requested is not None:
        meta["requestedIds"] = sorted(map(str, requested))
    if bindings is not None:
        meta["verifiedBindings"] = bindings
    if selected_links_only:
        meta["linkScope"] = "selected"
    write_pack(out, data, meta, parts, requested)


def main():
    args = arguments()
    pair = cat.resources(args.pair)
    endpoints = (args.tap,) if args.tap else ((cat.ARI, cat.AIP, cat.ESA) if pair["id"] == "dr2-dr3" else cat.ENDPOINTS)
    for endpoint in endpoints:
        try:
            run(args, pair, endpoint)
            return 0
        except Exception as error:
            print(f"{endpoint}: {error}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
