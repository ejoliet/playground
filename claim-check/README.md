# Two AI reviewers caught all 12 mislabeled numbers on the first pass

[Field note and interactive test](https://ejoliet.github.io/blog/claim-check/) · 1 January 2027

Would an agent catch more numerical attribution errors if it had to write
Python on its second pass? Both agents already scored 24/24 before that
intervention. The experiment hit its ceiling. It cannot tell us which
review method would work better on harder material.

## Replay

From this directory, with Python 3.11 or newer (tested on 3.12.16),
run `python3 score.py` or `uv run --offline python score.py`. No dependencies,
network access, model calls or credentials are needed.

The scorer checks the frozen packet, protocol, instructions and key,
reconstructs the tables and 24 labels from archived inputs, validates the
timing and produces `reproduced/scores.csv` and `reproduced/decisions.csv`.
Both must match the tables in `results/` byte for byte. To separately
run the second agent's own computations from here, use
`python3 results/check.py`. It prints claim number, calculated value,
printed value and finally the 24 verdicts in packet order. It reads only
`packet.txt`. Its formulas are specific to this packet and order.

## Evidence

- [Zarr](https://github.com/ejoliet/playground/tree/37fc0a879775f3bca4be2b2126c230383fa9480a/zarr-repair/evidence) supplies `primary.csv` (five seeds, runs 1–5 in seed order) and `control.csv` (additional chunk lengths for the first seed). Restored bytes are the full rewrite column, full_bytes.
- [Gaia](https://github.com/ejoliet/playground/tree/c49ccd1a1ff481b27a8580cdf5b19a62dc4cc4a1/gaia-json/evidence) supplies `summary.json`. Four cells cross the parsed integer with the digits sent back.
- [StaticVec](https://github.com/ejoliet/playground/blob/0b1f9defe2be744154894f1facc62efd4b1c6888/staticvec/results/aggregate.json) supplies `aggregate.json`. Only delay rows are used. Times are rounded to six decimal places in the supplied table before any calculation.
- [Simon Willison's essay](https://simonwillison.net/2027/Jan/1/2026-in-llms/#agents-as-tools-in-a-loop) motivated the tool comparison. [Alfaqeeh et al.](https://arxiv.org/abs/2610.38691) studied misattributed numbers in agent-written research.

For claim 21 the [original meter](https://ejoliet.github.io/blog/zarr-repair/code/study.py) checks the write count and the complete set of keys against the distinct affected chunks. That makes 4,593 writes to 6,400 chunks a coverage of 71.766%.

The claims are new test sentences, not quotations or corrections to those
studies. In `key.json`, expected is the required value and shown is the
value in the claim. The alternate field names the source of a deliberate
substitution. See `build.py` for each formula and the fixed shuffle.
The pre-review checksums in `frozen.sha256` are a local consistency check,
not an externally timestamped registration.

## What happened

| Review | Planted errors caught / 12 | False alarms / 12 | Seconds this pass | Cumulative seconds |
| --- | ---: | ---: | ---: | ---: |
| A, read | 12 | 0 | 8.496 | 8.496 |
| A, reread | 12 | 0 | 7.376 | 15.872 |
| B, read | 12 | 0 | 6.803 | 6.803 |
| B, Python | 12 | 0 | 13.510 | 20.313 |

Each pass got 12/12 lookups and 12/12 calculations right. No fixes or
regressions. T means supported, F means flagged. The JSON Lines files
contain the two original sets of submissions. Pass 0 marks opening.
Times include scheduling and tool latency. They are single observations.
The two sessions ran concurrently. A label alone does not establish that
the reviewer could explain or correct a mistake.

## How to run a new comparison

See `protocol.md`. Give two separate fresh instances of the same model
only `packet.txt` and `desk.py` in two empty directories. Give each the
common instructions in `review.txt`, its own A or B paragraph and the
last submission instruction. Hide this README, the other arm, the key,
results and all other files. The desk logs exposure and two committed
votes in responses.jsonl. Keep new trials separate from this archive.

This pilot used two fresh Codex agent contexts with the same inherited
default model. Neither wrote the test. The runtime did not pin a model
snapshot or sampling seed for replay. Reviewers knew the second-pass
assignment before reading. File separation was by instruction in a shared
workspace. Replaying the scores is deterministic. Fresh judgments can
differ. This balanced, short exercise says nothing about the natural rate
of mistakes in drafts or how well agents check their own writing.
