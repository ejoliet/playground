# I fixed 1% of a Zarr time series and rewrote every chunk

January 1, 2027 · [Blog post](https://ejoliet.github.io/blog/zarr-repair/)

A single batched assignment of 8,192 randomly placed corrections in an
819,200-value series wrote 1,572,623 compressed bytes. So did overwriting
the entire array. Moving those 8,192 corrections into one aligned interval
reduced the write to 15,743 bytes. All five scattered masks touched all 100
chunks.

## Reproduce

In this directory with [uv](https://docs.astral.sh/uv/) installed on Linux
or macOS, run the following command. It selects Python 3.12, installs the
inline dependencies and runs both suites. No external dataset or account
is required. The first run needs network access for the Python packages.

```sh
uv run study.py
```

The script writes to reproduced/ and compares every column except time
against evidence/primary.csv and evidence/control.csv. The compression
library or architecture may affect encoded lengths. A mismatch is reported,
never silently accepted. Use `python3 verify.py` to check the archived
records and compute their timings without installing Zarr. Open protocol.md
for the study design and evidence/environment.json for recorded versions.

## Measured results

| Assignment | Chunks written | Bytes written | % of complete clean payload | Median ms [min, max] |
|---|---:|---:|---:|---:|
| Aligned gap | 1 | 15,743 | 1.001 | 1.679 [1.448, 2.002] |
| Same gap, shifted halfway | 2 | 31,486 | 2.002 | 2.189 [2.027, 3.713] |
| Scattered gaps | 100 | 1,572,623 | 100 | 89.034 [68.597, 105.477] |
| Dense overwrite | 100 | 1,572,623 | 100 | 53.244 [42.247, 69.272] |

The five repetitions share one target. The two consecutive patterns are
fixed and the five scattered masks vary. The dense overwrite starts with
the matching scattered input for each seed and assigns every value. The
other scenarios assign only the corrections via Zarr coordinate selection.
Indices and replacement values are prepared outside the timer. Scenario
order rotates. Local timings include dispatch and encoding. Initialization
and verification are excluded. Timing is descriptive, with no claim of
a general speed ratio.

The clean target is a triangular signal plus seeded integer noise, scaled
to float32. A sentinel of −9999 marks gaps. Every chunk is present even
when all its values are missing. The fill value is zero. Each unsharded
Zarr v3 chunk uses Zstandard level 3, without extra filters. The store
counts successful data-key set calls and encoded buffer lengths. Each
trial checks the exact written keys and sizes against the restored store,
one write per affected chunk, then compares the complete decoded byte
sequence with the target. CSV files contain SHA-256 digests of positions
and restored data. String metadata and the storage of object names are
excluded. Reads, physical disk traffic, cloud requests and costs were not
measured.

The full denominator is the compressed payload after restoration for that
layout. At 8,192 values per chunk the matched dense write also measured
it directly. Compared with the damaged starting payload, the five random
repairs wrote 99.815–99.834%. A sentinel changes compression. The two
denominators answer different questions.

## Same mask, different chunk sizes

First scattered seed only. Each row uses its own clean payload denominator.
The smaller layouts have no separate dense timing trial.

| Values per chunk | Written / total | Compressed bytes written | % of own clean payload |
|---:|---:|---:|---:|
| 128 | 4,593 / 6,400 | 1,416,045 | 71.74 |
| 256 | 2,945 / 3,200 | 1,589,466 | 92.02 |
| 512 | 1,585 / 1,600 | 1,616,913 | 99.06 |
| 1,024 | 800 / 800 | 1,594,599 | 100 |
| 8,192 | 100 / 100 | 1,572,623 | 100 |

Reducing the chunk size to 128 saved 156,578 bytes (9.96%) against
the original layout with 45.93 times as many writes. With 256 values per
chunk the rewritten percentage fell but the absolute bytes actually rose.

For N values, K uniformly chosen distinct positions and equally sized
chunks of C values, expected chunk coverage is
`1 - choose(N-K,C) / choose(N,C)`. This predicts the fraction of chunks,
not compressed bytes. The tiny control chunks are deliberate stress tests.
Sharding, correlated failures, sparse chunks and other codecs can change
the trade-off. Next, measure actual requests and bytes on an object store
with realistic gap runs, testing sharded and unsharded layouts separately.

## Sources

- [Mutable Chunk Layouts for Time-Series Backfill](https://arxiv.org/abs/2612.49741)
  motivated the question. Its experiments concern Redis Time Series.
  This Zarr test uses a separate synthetic workload.
- [Zarr performance guide](https://zarr.readthedocs.io/en/stable/user-guide/performance/)
  and [store API](https://zarr.readthedocs.io/en/stable/api/zarr/storage/).

An AI agent ran the study and drafted the note.
