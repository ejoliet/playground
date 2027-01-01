# I sent 1,000 Gaia IDs through JavaScript. Seven still found the same row.

On 1 January 2027 I tested an integer lookup after a trip through a browser.
Of 1,000 Gaia Data Release 3 (DR3) source identifiers, 993 no longer selected
their original SQLite row. The ordinary JavaScript equality check passed 1,000
times. Sending identifiers as text preserved all 1,000.

## Reproduce

From this directory on macOS or Linux, with [uv](https://docs.astral.sh/uv/) installed, run

```sh
uvx --from playwright==1.62.0 playwright install chromium && uv run study.py && uv run --no-project verify.py
```

Alternatively set CHROMIUM to the path of an existing Chromium executable and
skip the browser installation. The recorded run used Chromium 158.0.8127.0 from
@sparticuz/chromium 158.0.1 on Linux. A recent engine implementing the JSON.parse
reviver's context.source is required for that control. See evidence/environment.json.
The browser needs its system libraries installed.
The rerun writes to reproduced/ and compares the new CSV and summary byte for
byte with evidence/. The published files stay unchanged. The input is included. The first
run needs network access to install dependencies. The scripts use no account.

To check the archived evidence alone, run `python3 verify.py`. To compare the
input with a fresh download, run `python3 fetch.py`. The latter ignores row
order and never replaces the snapshot. Treat identifier columns as text when
opening the CSV files. Spreadsheet auto-formatting may alter them.

## Data and method

[ESA Gaia Archive](https://gea.esac.esa.int/archive/) query on 1 January 2027,
returned as CSV. The snapshot is source_id.csv. The study checks the digest
and the presence of 1,000 distinct positive signed 64-bit keys.

```sql
SELECT TOP 1000 source_id FROM gaiadr3.gaia_source WHERE random_index<1000
```

I made the keys an INTEGER PRIMARY KEY in a local SQLite table. Two ordered
queries used the [Datasette JSON API](https://docs.datasette.io/en/latest/json_api.html)
through its in-process test client with _shape=array. A Python exact-integer
check verified the numeric response before Playwright passed the raw JSON text
to a Chromium page. The text query used CAST(source_id AS TEXT) and the same
numeric ordering. No browser request went to the Gaia Archive.

client.js inspects the parsed Number with BigInt(id).toString(), then captures
JSON.stringify(id) as a string. Python parses the emitted decimal token as an
integer and binds it to a parameterized SQLite lookup. The JavaScript self-check
compares JSON.parse(JSON.stringify(id)) with the already parsed Number.

| Stored Number vs input | Same decimal key returned | Different key returned |
|---|---:|---:|
| Exact | 4 | 260 |
| Rounded | 3 | 733 |

| Key passed back to SQLite | Original row | Missing | Different sampled row |
|---|---:|---:|---:|
| JSON.stringify(number) | 7 | 993 | 0 |
| String(number) after parsing | 7 | 993 | 0 |
| Original token via JSON.parse context.source | 1,000 | 0 | 0 |
| SQL cast to text before export | 1,000 | 0 | 0 |

The three rounded values that returned the original decimal spelling are
especially easy to miss. An exact decimal round trip does not prove the
intermediate Number held the right integer. Conversely, 260 exact Numbers
were printed as different integers. In this range more than one decimal
integer can map to a single binary64 value. The formatter needs only enough
significant digits to recover that value.

The sample covers one export shape and one client. A miss is relative to this
1,000-row table only. The study did not search the full archive for false matches.
It tests a client pipeline, not the behavior of the Gaia web interface.

## Files and prior work

- protocol.md describes the question, controls and three-round limit.
- evidence/baseline.json records the first numeric-only run. The control run
  preserved every baseline result. evidence/summary.json and evidence/rows.csv
  contain aggregate and individual results. "stored" is the exact integer
  represented by the browser Number. "returned" is the emitted JSON token.
- [Simon Willison's retrospective](https://simonwillison.net/2026/Dec/29/advent-calendar-retrospective/)
  and [JSON example](https://simonwillison.net/2026/Dec/8/the-datasette-json-api/)
  prompted this experiment. [RFC 8259 §6](https://www.rfc-editor.org/rfc/rfc8259#section-6)
  documents the interoperability limit. See also [JavaScript number formatting](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Number/toString)
  and [recovering the original token](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/JSON/parse).
- A useful follow-up would send the same keys through an actual catalog viewer
  and check its exported selection against the original keys.

Data credit goes to the European Space Agency's [Gaia mission](https://www.cosmos.esa.int/gaia)
and the Gaia Data Processing and Analysis Consortium (DPAC), supported by
national institutions participating in the Gaia Multilateral Agreement.
[Gaia Collaboration et al. 2023](https://doi.org/10.1051/0004-6361/202243940)
and [Gaia DR3 table metadata](https://gaia.aip.de/metadata/gaiadr3/gaia_source/).
