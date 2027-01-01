# Protocol · 2027-01-01

Question: when a Gaia DR3 key goes from SQLite via Datasette JSON through
Chromium and back to SQLite, does it still select its own row?

Input: all 1,000 keys returned by the ESA Gaia Archive query in fetch.py.
Require exactly 1,000 distinct positive integers read as decimal text.
Reference: Python arbitrary-precision integers and SQLite INTEGER PRIMARY KEY.
Require exact equality in the raw Datasette response before testing the client.

1. Baseline. In Chromium parse the numeric response, record BigInt(number)
   as a decimal string to inspect the exact stored integer, then stringify the
   number via JSON.stringify. Read the returned token as an integer in Python
   and look it up in SQLite. Cross-tabulate exactness at parse vs return.
   Distinguish missing keys from matches to a different sampled row.
2. Controls. Compare converting to String after parsing, preserving the original
   token via the JSON.parse reviver, and casting to TEXT in SQL before export.
   A fix passes only with 1,000 correct lookups and no wrong matches. Also test
   whether a JavaScript-only equality check would flag changed integers.
3. Reproduce from a clean copy. Verify summary and row-level output.

No more than three rounds. The result applies to this sample, API shape and
client. No inference about the sky population or other archive clients.
