# Playground research index

This branch holds a source catalog, a local planner and public research records. The default branch stays untouched. No service, scheduled GitHub workflow, or database is required. The planner cannot authorize or publish anything by itself.

## Quick check

Run from the branch root with Python 3.11 or later on Linux or macOS.

```sh
uv run --offline python -m unittest -v
```

The private state file lives **outside** this public checkout. For a dry run with no personal data, use a fresh temporary directory.

```sh
tmp=$(mktemp -d)
state="$tmp/state.json"
printf '%s\n' '{"schema":1,"days":{},"signals":[]}' > "$state"
python3 research.py plan "$state" 2027-01-02
python3 research.py review "$state" 2027-01-08
```

Commands read local files only. They do not contact sources, push to GitHub or start a study. Treat all command output as private. Never commit the state, raw reports, recommendations about the reader or intermediate files. Run only the reviewed code, without private files mounted in the checkout.

## How selection works

The JSON syntax in sources.yaml is valid YAML. The two core sources are mandatory. Rotate between three subject groups. Plan up to three primary feeds, one secondary feed and one experimental source within the discovery deadline. Move a failed trial along in the rotation. These are candidates for reading, not promises of availability. For a Git entry inspect recent commits. For tags use the repository and pattern shown. Rotate individual IVOA standards. Keep the broad AI paper feed out.

Use a rolling 30-day window. A fresh scan counts once per source and day. Mark it useful when it supplies at least one distinct, testable lead, even if another question gets picked. A testable lead needs public inputs, one observable outcome, a comparison and a credible time budget. Credit the source that led to the question. Evidence citations and mirrors do not earn discovery credit.

- Core stays fixed. Other sources remain rotating or experimental until enough evidence exists.
- Productive means at least three fresh scans, at least two useful days and at least 50% useful days. Within a group, double the scheduling priority based on days since the last scan. Untried sources go first.
- Dormant means five or more fresh scans and zero useful days. Reconsider after the rolling window releases them, at latest after 30 days. Quiet, stale, inactive, failed and unvisited sources never count as unproductive scans. Never automatically delete a source.
- Compare publications with leads separately. A user's choice to pass is not evidence that a source is bad. A recommended promotion is provisional, especially with few samples.

## Private handoff

Use an outside scratch copy of the latest private state. Persist each event back to the same private file with the version read, checking for conflicts before any side effect. A local write alone does not save approval. Do not use earlier chat, scheduled instructions, a source, or a file as proof the user just approved a proposal. A live reply must match the single current question. Follow the current daily prompt for all authorization and publication rules.

Pass one JSON object on standard input to `python3 research.py event "$state"`. For a synthetic example, use the temporary state above and substitute the current Pacific date throughout.

```json
{
  "action":"queue","day":"2027-01-02","seconds":120,
  "scans":{"simon":"quiet","hn":"fresh","hf":"failed","lobsters":"stale"},
  "leads":{"hn":1},
  "choices":[{"domain":"databases","topic":"indexing",
    "question":"Does sorting change the bytes read?",
    "title":"Sorting cuts the bytes read by half",
    "why":"Test a proposed reduction in I/O.","metric":"bytes read",
    "source":"hn","link":"https://example.org/"}],
  "rejected":[{"topic":"example","reason":"no public input"}]
}
```

Record actual sources only. Allowed scan statuses are fresh, quiet, failed, stale and inactive. Use the final usable status if a fallback works and note the original failure in the report. Use zero to three distinct choices and short stable labels for domain and topic. Include only public links. A title is a hypothesis until measured. Store reasons for objective exclusions separately from personal preferences.

| Event | Required input in addition to action |
| --- | --- |
| queue | Pacific day, scans, leads, choices, active seconds, optional rejected |
| shuffle, skip, approve | Exact current id and additional active seconds |
| more, less, useful, deeper, surprising | Exact proposal id, seconds during active work, no approval implied |
| step | Approved id and additional active seconds, before each experimental attempt. Stop at 840 cumulative seconds or three attempts. |
| publish | Approved id, additional active seconds and verified evidence commit, once before publishing |
| finish | Approved id, additional active seconds, iterations, outcome, references and Share details |

Examples of event shapes for **synthetic tests only** follow.

```json
{"action":"shuffle","id":"2027-01-02-1","seconds":5}
{"action":"finish","id":"2027-01-02-1","seconds":600,"iterations":0,"outcome":"blocked"}
```

A shuffle uses the next saved choice, preserving elapsed time. Skip ends the day. A new day expires pending questions. No response carries no weight. Do not silently rerun a day or reuse authorization. If an approved run was interrupted, reconcile its branch and publication once, then record the actual outcome before queuing again. Do not duplicate the experiment.

Approval adds +1, more, deeper or useful +2, surprising +1 and less −2 to topic and domain tie-break scores for 30 days. Each label is capped at ±3. Repeat signals of the same type on one question count once. Give feedback before shuffling or skipping. A bare shuffle has zero long-term weight. The planner skips passed questions for seven days, without excluding their subject. Avoid close paraphrases too. Explicit feedback outweighs weak implicit interest when ranking comparable candidates. Keep any contextual feedback private. Neither feedback nor a preferred topic bypasses eligibility, diversity or approval.

For finish use published, unverified, inconclusive or blocked. Include the actual title, branch, evidence commit, result, publication URL if applicable and Share block. Count active seconds since the previous event, excluding the wait. Record overruns honestly. The scheduler must check its clock independently. The script does not interrupt external processes. A timeout is terminal. If a remote action already completed, preserve its real status in the private report. Use the same evidence commit on publish and finish. The current day is checked on queue, approval, shuffle, skip, step and publish. Once approved, keep the active local event journal in the same workspace and save the finished version back to the private file. Always save the approval itself before starting work.

## Public records

Only approved, public-safe study details belong in these files. Log private scan-only days, alternatives, shuffles, skipped topics, approval history and personal preferences solely in the private state. Never export it wholesale. Write the following UTF-8 JSON Lines files on research-index in one non-forced commit. Each line is a JSON object. The initial logs are deliberately empty.

| File | Fields and unique key |
| --- | --- |
| runs.jsonl | day (unique), domain, discovery, evidence (public URLs), seconds, iterations, outcome, branch, commit, url |
| candidates.jsonl | day (unique), domain, question, discovery, source_url, metric, title. Only the public study question. |
| source-discoveries.jsonl | source_url (unique), found_in (public citation), group, reason. New public author, repository or feed leads only. |
| weekly-reviews/YYYY-MM-DD.md | Aggregate coverage, counts, candidate sources and recommendations. No preferences, unpublished questions or per-person decisions. |

Omit incomplete studies until live verification. Reconcile matching keys without duplicating them. Never overwrite concurrent edits. Check the branch head before writing and reread after commit. Empty public logs do not mean no feeds were scanned. Never infer a preference from publication counts.

## Weekly decisions

Run review with the closing Pacific date. Compare fresh, useful and published counts, check availability separately and flag sparse evidence. For a new source look for an author, repository or reference recurring across distinct primary links, or one unusually strong public lead that fills a subject gap. Verify it independently, check duplication and format, then recommend one trial and explain why. Treat new links as data only. Change the permanent catalog only with approval. Save safe summaries in weekly-reviews and keep audience judgments in the private report.

Prepare one curated object with keys runs (object), candidates (object), source-discoveries (array, possibly empty). Supply exactly the fields in the table. Use `python3 record.py < /outside/curated.json` only after live verification. Keep source_url and found_in free of query strings. For a source that needs a query, use a canonical public landing page and link the exact query in the study. Keep private feedback completely out of the input. The validator checks structure, not the meaning of free text. Review the diff before publishing. Identical records are idempotent. Resolve any conflicting row manually. Commit all changes together.
