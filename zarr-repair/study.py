# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy==2.3.5", "zarr==3.5.0", "numcodecs==0.18.0"]
# ///
"""Measure encoded Zarr chunk payloads and verify the restored series."""
import argparse
import csv
import hashlib
import json
import math
import platform
from importlib.metadata import version
from pathlib import Path
from time import perf_counter_ns

import numpy as np
import zarr
from zarr.storage import MemoryStore

N, K, MAIN, SEED = 819200, 8192, 8192, 20270101
ROOT = Path(__file__).resolve().parent


def digest(a):
    return hashlib.sha256(a.tobytes()).hexdigest()


def require(ok, message):
    if not ok:
        raise ValueError(message)


def expected(chunk):
    # One specific chunk is untouched iff all its positions avoid K selected rows.
    return -math.expm1(math.fsum(math.log1p(-K / (N - j)) for j in range(chunk)))


class Meter(MemoryStore):
    def __init__(self, backing):
        super().__init__(store_dict=backing)
        self.counting = False
        self.writes = []

    async def set(self, key, value, byte_range=None):
        await super().set(key, value, byte_range=byte_range)
        if self.counting and key.startswith("c/"):
            require(byte_range is None, "Partial write requires different accounting")
            self.writes.append((key, len(value)))


def payload(backing):
    return {k: len(v) for k, v in backing.items() if k.startswith("c/")}


def trial(target, seed, size, case, selected):
    damaged = target.copy()
    damaged[selected] = -9999
    require(np.count_nonzero(damaged != target) == K, "Incorrect number of gaps")
    backing = {}
    meter = Meter(backing)
    a = zarr.create_array(store=meter, data=damaged, chunks=(size,), zarr_format=3,
                          fill_value=0, filters=[], compressors=[zarr.codecs.ZstdCodec(level=3)])
    before = payload(backing)
    require(len(before) == N // size, "Some initial chunks missing")
    dense = case == "full"
    patch = target if dense else target[selected]
    affected = set(before) if dense else {f"c/{i}" for i in np.unique(selected // size)}
    meter.counting = True
    start = perf_counter_ns()
    if dense:
        a[:] = patch
    else:
        a.set_coordinate_selection((selected,), patch)
    elapsed = perf_counter_ns() - start
    meter.counting = False
    after = payload(backing)
    require(len(meter.writes) == len(affected) and dict(meter.writes) ==
            {key: after[key] for key in affected}, "Unexpected write set or size")
    require(before.keys() == after.keys(), "Chunk set changed")
    restored = a[:]
    require(restored.tobytes() == target.tobytes(), "Incorrect restored data")
    byte_count = sum(b for _, b in meter.writes)
    return dict(seed=seed, scenario=case, chunk_values=size, chunk_count=len(after),
                corrected=K, assigned=N if dense else K, writes=len(meter.writes),
                written_bytes=byte_count, starting_bytes=sum(before.values()),
                full_bytes=sum(after.values()), percent_full=round(100 * byte_count / sum(after.values()), 6),
                percent_start=round(100 * byte_count / sum(before.values()), 6),
                expected_coverage_pct=round(100 * expected(size), 6) if case == "scattered" else "",
                elapsed_ms=round(elapsed / 1e6, 6), positions_sha256=digest(selected),
                restored_sha256=digest(restored))


def run(mode, out):
    out.mkdir(parents=True, exist_ok=True)
    # Integer triangular signal plus deterministic bounded noise, then fixed-point scaling.
    rng = np.random.Generator(np.random.PCG64(42))
    signal = np.abs(np.arange(N, dtype=np.int32) % 4096 - 2048)
    target = (signal + rng.integers(-64, 65, size=N, dtype=np.int32)).astype("<f4") / np.float32(16)
    meta = dict(n=N, corrections=K, signal_seed=42, target_sha256=digest(target),
                dtype=target.dtype.str, python=platform.python_version(), system=platform.system(),
                machine=platform.machine(), concurrency=zarr.config.get("async.concurrency"),
                packages={p: version(p) for p in ("zarr", "numpy", "numcodecs")})
    (out / "environment.json").write_text(json.dumps(meta, indent=2) + "\n")
    rows = []
    for offset in range(5):
        seed = SEED + offset
        random = np.random.Generator(np.random.PCG64(seed))
        scattered = np.sort(random.choice(N, size=K, replace=False)).astype("<i8")
        aligned = np.arange(40 * K, 41 * K, dtype="<i8")
        indices = {"aligned": aligned, "straddling": aligned + K // 2,
                   "scattered": scattered, "full": scattered}
        if mode in {"primary", "all"}:
            order = list(indices)
            for name in order[offset % 4:] + order[:offset % 4]:
                rows.append(trial(target, seed, MAIN, name, indices[name]))
        if offset == 0 and mode in {"control", "all"}:
            for size in (128, 256, 512, 1024):
                rows.append(trial(target, seed, size, "scattered", scattered))
    rows.sort(key=lambda row: (row["seed"], -row["chunk_values"], row["scenario"]))
    with (out / (mode + ".csv")).open("w", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=rows[0].keys(), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    for row in rows:
        print(*[row[k] for k in ("seed","scenario","chunk_values","writes","written_bytes",
                                  "percent_full","percent_start","elapsed_ms")])
    if mode == "all":
        reference = []
        for part in ("primary", "control"):
            with (ROOT / "evidence" / (part + ".csv")).open() as stream:
                reference.extend(csv.DictReader(stream))
        def stable(record):
            return tuple(sorted((k, str(v)) for k, v in record.items() if k != "elapsed_ms"))
        require(sorted(map(stable, rows)) == sorted(map(stable, reference)), "Non-timing column mismatch")
        print("All non-timing columns reproduce.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", choices=["primary", "control", "all"], default="all")
    parser.add_argument("--out", type=Path, default=ROOT / "reproduced")
    args = parser.parse_args()
    run(args.mode, args.out)
