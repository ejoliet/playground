# Archive metadata

Generate schema files from a released TAP endpoint using `uv run sourcefate-fetch schema --pair dr3-dr4`. The schema files include the query, endpoint and UTC time. The CLI checks every table and physical column in a role binding against this metadata before it submits a data query.

DR4 also requires a reviewed role file supplied via `--bindings`. Its shape is:

```json
{
  "link_scope": "selected",
  "probable_match_reference": "https://gea.esac.esa.int/archive/documentation/GDR4/Gaia_archive/chap_datamodel/sec_dm_cross_match/ssec_dm_dr3_neighbourhood.html",
  "all_source_scope_reference": "https://gea.esac.esa.int/archive/documentation/GDR4/Catalogue_consolidation/chap_cu9dr3xm/sec_cu9dr3xm_motivation/",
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

Match data types and units in both releases before adding optional measurements. Use the canonical aliases in `SOURCE_FIELDS` and `LINK_FIELDS` in `sourcefate_fetch/catalog.py`. The archive defines the magnitude difference as DR4 minus DR3 and publishes a probability flag for each candidate pair. A model comparison requires compatible model meanings on both sides.

The released neighbourhood table covers the selected catalogs. Keep all-source-only positions for the independent cone census. They do not establish a DR3 counterpart or contribute to identity event counts. Confirm each physical identifier in a fresh `TAP_SCHEMA` dump before adding bindings.
