# Pre-run protocol · 2027-01-01 Pacific

Can a single batched correction of 1% of the values in a time series write
over 90% of the compressed data bytes of a complete rewrite?

Generate 819,200 deterministic float32 sensor readings. Treat 8,192 values as
missing by setting them to a sentinel. Keep chunks materialized (the sentinel
differs from the fill value). Compare one aligned gap, the same gap offset by
half a chunk, 8,192 distinct uniformly scattered gaps, and a full-array
overwrite of the scattered input. All four must restore the same bitwise target.
Use Zarr v3, unsharded, one-dimensional, 8,192 values per chunk, Zstandard
level 3. For both 1% patterns use a single coordinate assignment with sorted
unique indices. Require one write per affected chunk. The full control uses
a single dense slice. Count real chunk payload bytes and object writes at the
in-memory store after initialization. Exclude metadata and verification.
Record wall time for assignment only, with values and indices prepared.

Primary metric = written compressed bytes / full clean compressed payload.
Also report bytes relative to each damaged starting payload (which can compress
differently). Hypothesis passes if every scattered primary trial exceeds 90%
and both contiguous patterns stay below 90%. Do not infer speed from byte counts.
Run five seeds 20270101 through 20270105 for the primary comparison, varying
scenario order. Report median time, range and individual rows.

Control: patch identical scattered indices at 128, 256, 512 and 1,024 values
per chunk for the first seed. Compare the measured coverage with exact
sampling-without-replacement expectations. Smaller chunks may add storage
and operation overhead. Interpret this as a sensitivity check, not tuning advice.
Repeat the suite in a clean directory and compare all deterministic columns.
Use three experimental rounds at most. No cloud resources or billed traffic.
