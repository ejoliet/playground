# Archive metadata

Generate schema files from a released TAP endpoint using `uv run sourcefate-fetch schema --pair dr3-dr4`. The schema files include the query, endpoint and UTC time. The CLI checks every table and physical column in a role binding against this metadata before it submits a data query.

DR4 also requires a reviewed role file supplied via `--bindings`. Its shape is:

```json
{
  "probable_match_reference": "Link to released data model and note the assignment scope",
  "all_source_scope_reference": "Link to the released documentation for the link table’s all-source coverage",
  "roles": {
    "a": {"table": "<DR3 table from schema>", "columns": {"id":"<column>", "ra":"<column>", "dec":"<column>"}},
    "b": {"table": "<DR4 selected table from schema>", "columns": {"id":"<column>", "ra":"<column>", "dec":"<column>"}},
    "bAll": {"table": "<DR4 all-source position table from schema>", "columns": {"id":"<column>", "ra":"<column>", "dec":"<column>"}},
    "links": {"table": "<released link table from schema>", "columns": {
      "a_id":"<column>", "b_id":"<column>", "angular_distance":"<column>",
      "magnitude_difference":"<column>", "propagated":"<column>", "probable":"<column>"
    }}
  }
}
```

Match data types and units in both releases before adding optional measurements. Use the canonical aliases in `SOURCE_FIELDS` and `LINK_FIELDS` in `sourcefate_fetch/catalog.py`. Confirm the magnitude-difference sign in the same review. A model comparison requires compatible model meanings on both sides. If a needed quantity lives in a separate all-source table, extend the binding and extractor to validate both tables and join on the reviewed identifier.
