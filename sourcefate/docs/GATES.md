# Release gates and sandbox evidence

This log records the work done on `codex/sourcefate` in the `ejoliet/playground` checkout on 2026-12-02 UTC. The intended Pages route is `/playground/sourcefate/`.

## Phase 0 · Core and CLI

**Passed.** `node --test tests/` passed. Running `node tests/core.test.js` separately exposed all six subtests, covering every class and flag, a tied nearest match, a cone-edge component across RA = 0°, null and zero uncertainties, adapters, exports, and decimal-string and BigInt round trips above 2⁵³. `uv run sourcefate-fetch --help` built the package and listed `schema`, `field` and `ids`.

ARI and AIP returned real DR2 → DR3 neighbourhood rows. ARI's binary VOTable contained non-ASCII metadata in an ASCII field and failed PyVO parsing. The AIP sync schema dump succeeded for both releases. ARI sync field extraction succeeded for the three packs. Anonymous UWS extraction, AIP sync, and a smaller Omega Centauri cone were also exercised as alternatives. The final Omega pack uses the original 0.06° radius because it completed within the pack budget.

## Phase 1 · Bundled DR2 → DR3 tour

**Passed in Chromium.** The three packs open through the normal static route. The browser verifies their file hashes and compares the ticker with the DuckDB event rollup. All 13 Beehive ADQL queries were replayed against ARI using PyVO and returned their recorded row counts.

| Cone | DR2 sources | DR3 sources | Kept | ID traps |
| --- | ---: | ---: | ---: | ---: |
| Beehive | 1,785 | 1,868 | 1,679 | 0 |
| Omega Centauri | 5,204 | 11,015 | 2,505 | 6 |
| North Galactic Pole | 1,861 | 2,052 | 1,737 | 0 |

The counts include the nodes of components whose spherical centroid lies inside the unpadded cone. The underlying Parquet tables also hold the padded cone and connected endpoints beyond it. The counts can therefore differ from a count of raw Parquet rows.

The visual gate exercised a desktop WebGL2 blink, linked class and pull selection, a 390 px phone viewport and light theme. A separate Chromium run disabled WebGL, WebGPU, View Transitions and CSS anchor positioning and enabled reduced motion. The canvas fallback worked and the release label updated. Rapid toggle sampling confirmed at least 500 ms between rendered flips. Mosaic rendered all three pull charts from counts checked in DuckDB. Blocking the Mosaic CDN entry exercised three Observable Plot charts with the same selection controls.

The successful baseline browser run showed the ticker in 108–424 ms. Cold online explorer loads measured 3.6–4.4 s through the sandbox proxy, above the 3 s budget. A second browser context measured 2.7 s and the offline fields took 1.5–2.1 s. The pre-DuckDB JavaScript is 6.6 KB before compression. Recheck the cold budget from the Pages route on a laptop. Compare a warmed engine with a cold HTTP cache and profile engine, extension and dependency transfers independently.

## Phase 2 · Released DR4 schema and field packs

**2026-12-03 retry at 05:52 UTC.** The ESA anonymous queue still rejected the three-row GET and the CLI schema query with HTTP 429 and reported a 50-job limit. ARI and CDS returned proxy timeouts. AIP published capabilities, but its sync endpoint returned an HTML page to GET and HTTP 405 to POST. ESA served VOSI table metadata. The CLI still needs a successful `TAP_SCHEMA` query before enabling the released pair.

**Bulk download checked.** The official index exposed 1,788 published neighbourhood Parquet files totalling 27.8 GB. The smallest file was 1.74 MB and contained 141,308 rows. I verified it against ESA’s manifest and decoded a sample with exact 64-bit IDs and boolean link flags. The file covers one DR4 partition. A full field pack would still need links touching both release populations and complete components across partition boundaries. The DR4 manifest and Pages release gate remain on hold. [Archive bulk-download documentation](https://gea.esac.esa.int/archive/documentation/GDR4/Gaia_archive/chap_archive/sec_cu9arch_changes_compared_with_previous_version/ssec_cu9arch_bulk_download.html) · [Published neighbourhood index](https://cdn.gea.esac.esa.int/?prefix=Gaia/gdr4/Cross_match/Dr3Neighbourhood/)


**2026-12-02 post-release check.** ESA’s released documentation gives the scope and matching rule. The neighbourhood table crosses the two selected catalogs. The flag is a per-pair criterion, so multiple links can pass and a source can have zero passing candidates. The astrometric cut is separation below 60 mas, and the photometric cut is −0.25 to +0.35 mag inclusive in DR4 minus DR3. [Scope and interpretation](https://gea.esac.esa.int/archive/documentation/GDR4/Catalogue_consolidation/chap_cu9dr3xm/sec_cu9dr3xm_motivation/) · [Released data model](https://gea.esac.esa.int/archive/documentation/GDR4/Gaia_archive/chap_datamodel/sec_dm_cross_match/ssec_dm_dr3_neighbourhood.html)

The extractor and browser now keep an independent all-source-only census. A record outside the selected DR4 catalog cannot establish a demotion or an appearance through these links. An equal ID counts as a DR4 ID trap only if it exists in the selected catalog, at least one different candidate passes, and the equal-ID candidate does not pass. A component can still contain any published candidate edge. The lineage card reports how many satisfy ESA’s cuts. Seven Node subtests, three Python regression tests, and the Chromium gate passed. The Chromium run opened all three DR2 → DR3 fields offline and verified a synthetic selected-scope DR4 pack. DuckDB independently counted two all-source-only records inside the fixture cone, found no additional appearance events from those records, and preserved its known ID trap through export.

The download gate remains blocked. ESA returned HTTP 429 for the three-row and schema probes, including a final schema retry at 18:00 UTC. The response said the anonymous queue had reached its 50-job limit. The availability endpoint returned healthy, which did not establish query access. AIP returned an HTML landing page to GET and HTTP 405 to the CLI’s POST. A later request timed out. ARI and CDS TAP timed out through the sandbox proxy, including the two ARI service hosts found in the archive’s documentation. These responses did not establish CORS or yield a released `TAP_SCHEMA` dump. Physical bindings and real DR4 packs remain pending. When anonymous capacity returns at ESA or a partner TAP endpoint accepts the query, run the schema probe followed by the three fields. ESA also publishes HEALPix-partitioned VOParquet in its bulk-download area. A bounded offline fallback would need a verified partition map, provenance for each file, and completeness checks for links crossing partition boundaries. It would still need the released TAP metadata before publication. [Archive release notes](https://www.cosmos.esa.int/web/gaia-users/archive/release-notes)


**Pre-opening evidence.** The task clock started at 07:15 UTC, before the RDD opening time of 11:00 UTC (12:00 CET). The first probe at 07:16 UTC and retry at 07:41 UTC found:

| Endpoint | Released-link probe |
| --- | --- |
| ESA | HTTP 200 with an HTML holding page. A second sample on the same route returned the same HTML. |
| ARI | HTTP 400 VOTable with an unknown DR4 neighbourhood table. |
| AIP | HTTP 400 VOTable with the DR4 schema missing. |

The CLI also attempted `TAP_SCHEMA` on the three endpoints. These attempts produced no usable released DR4 schema. The available responses did not establish CORS on a DR4 result. The app has release-independent adapter roles. Physical DR4 bindings require released metadata. The release manifest remains on DR2 → DR3, and the Pages staging step requires the validated DR4 assets before it includes Sourcefate.

After the archive opens, repeat the release query and check the response body and CORS headers together:

```sh
curl -sSG -D - -H 'Origin: https://ejoliet.github.io' \
  --data REQUEST=doQuery --data LANG=ADQL --data FORMAT=csv \
  --data-urlencode 'QUERY=SELECT TOP 3 * FROM gaiadr4.dr3_neighbourhood' \
  'https://gea.esac.esa.int/tap-server/tap/sync'
uv run sourcefate-fetch schema --pair dr3-dr4
```

A passing result contains real release rows and a schema generated by the CLI. Confirm that the TAP metadata agrees with the documented scope, sign and matching rule. Check comparable astrometric model meanings and advertised and observed sync/UWS limits. If ESA is still serving a holding page, try the published partner endpoints. Keep dev-archive results for comparison against the released schema. If all-source measurements span tables, investigate validated joins before exposing those measurements.

After reviewing `schema/README.md` and filling the role bindings from the release metadata:

```sh
for field in beehive omega-cen ngp; do
  uv run sourcefate-fetch field "$field" --pair dr3-dr4 --bindings schema/dr4-bindings.json || exit 1
done
```

Then verify each pack's census and choose the DR4 default in `fields/releases.json`. Check the landing route and rerun the browser acceptance checks on released results before deploying.

## Phase 3 · Lookup, exports and sharing

**Bundled and local workflows passed.** Chromium opened a compressed permalink in a fresh context and restored the field, release, selection and ticker. The ID checker flagged an Omega Centauri trap in the bundled pack and a synthetic trap after loading a local pack. CSV ZIPs carried the pack's `meta.json`, exact IDs and selected columns. Astropy parsed the VOTable and recovered the exact older ID.

The standalone ARI sync lookup reproduced older ID `6083698617903466752` as a `split` with `id_trap` and `no_pm` flags. Its two linked newer IDs are `6083698617903466368` and `6083698617903466752`. Under the DR2 → DR3 nearest rule, the equal-ID target is outside the primary link.

**Live TAP remains gated.** Browser CORS was not established on any probed endpoint. The app gives a local sync ID or UWS cone command and accepts its verified pack. Both AIP and ARI rejected the tested SIMBAD ADQL function form. Try the released ESA service after opening, and use explicit ICRS coordinates with the portable custom-cone command when a mirror lacks the function. The blink plots catalog coordinates at their release epochs. Validate `IVO_EPOCH_PROP_POS` and a consistent common-epoch projection on a released TAP endpoint before offering that layer.

**SAMP passed a mock-hub round trip.** Chromium registered, sent the exact-ID VOTable and unregistered against a loopback XML-RPC fixture. Closing the fixture exercised the download fallback. Real desktop compatibility remains open. A TOPCAT or desktop Aladin session must accept or resolve the payload URL. A local hosted VOTable handed to a desktop hub is a fallback to investigate if its URL loader does not support data URLs.

## Phase 4 · Independent features

**Survey imagery passed.** Chromium loaded four DSS HiPS tiles and rendered the MOC and catalog overlay through pinned Aladin Lite. The published versioned script URLs returned 404, so the browser uses the pinned jsDelivr ES-module package. Aladin telemetry is disabled.

**Clip and PNG passed.** Chromium downloaded a WebGL2 blink clip and PNG. FFprobe decoded VP8 at 1098 × 588 for 1.68 s. The PNG has the same dimensions.

**WebGPU is experimental.** Three sandbox configurations exercised the path, including Dawn's SwiftShader adapter and ANGLE Vulkan. The GPU device was lost after initialization and the comparator restored WebGL2. The production UI uses WebGL2 with a canvas fallback. On a hardware-backed Chromium or Firefox browser, try `?experimental=webgpu`, select **Use WebGPU**, then verify sustained drawing, a clip and recovery after device loss before enabling it by default.

**Offline tour passed.** After one online visit, a browser with network disabled opened Omega Centauri, the North Galactic Pole and Beehive. The cache stores the static shell, the signed Parquet extension and the three packs. Query bytes are also cached by SHA-256 in OPFS where available.

**DataLink is gated on released DR4.** Investigate the released service descriptor for a verified single-source epoch-photometry product when the archive opens. Until then the app has no DataLink request path.

## Reproduction commands

From `sourcefate`, run `node --test tests/`, `uv run python -m unittest discover -s tests -p "test_*.py"`, and `uv run sourcefate-fetch --help`. From the parent checkout, serve the static site with `python3 -m http.server 3000`. With Playwright available, run `python tests/browser_gate.py --chromium /usr/bin/chromium` from `sourcefate`. The browser gate uses the system Chromium when requested. In the sandbox, certificate checks used pinned public keys from certificates verified against the managed proxy CA, scoped to the browser test process.

A passing local gate shows all three fields rendering with the network disabled, exact export IDs, and the restored selection and counts on a fresh permalink. The browser gate follows the app default or accepts `--pair dr3-dr4` for a targeted run. The released TAP probe is still required independently for publication.
