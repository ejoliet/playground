# Sourcefate

Sourcefate follows published Gaia neighbourhood links across catalog releases. Open a tour field to compare its source census, blink the two epochs, inspect a component, and export a selection with its ADQL provenance.

This branch includes a real Gaia DR2 → DR3 tour. The Gaia DR3 → DR4 release gate is documented in [docs/GATES.md](docs/GATES.md).

## Run locally

From the playground checkout:

```sh
python3 -m http.server 3000
```

Open [localhost:3000/sourcefate/](http://localhost:3000/sourcefate/). This is a static site with native modules and no build step. The first online visit fetches the pinned DuckDB engine and caches tour packs for offline use. Survey imagery is optional.

## Fetch catalog data

From the `sourcefate` directory:

```sh
uv run sourcefate-fetch --help
uv run sourcefate-fetch schema --pair dr2-dr3 --tap https://gaia.aip.de/tap
uv run sourcefate-fetch field beehive --pair dr2-dr3 --tap https://gaia.ari.uni-heidelberg.de/tap --sync
uv run sourcefate-fetch ids your-ids.txt --pair dr2-dr3 --out id-results
uv run sourcefate-fetch field custom --pair dr2-dr3 --cone 130.10 19.67 0.1 --out custom
```

The schema command records the archive’s metadata. The field command checks the padded cone size, extracts the complete connected components, and writes each Parquet file plus the summary and provenance. Supply `--sync` when a mirror’s anonymous UWS jobs are slow. `ids` uses sync and writes a CSV in addition to the pack. If a mirror implements `IVO_SIMBADPOINT`, use `field simbad --simbad 'M44' --radius 0.05`. An explicit `--cone` is portable across mirrors.

A local pack can be loaded using the six files under **ID checker → Custom cone or local pack**. The browser verifies hashes and checks that DuckDB reproduces the supplied summary before displaying the field. CSV exports are ZIP files carrying `meta.json`. VOTables embed the provenance in an INFO element.

For a Git-visible branch, the runnable package is in the repository subdirectory:

```sh
uvx --from 'git+https://github.com/ejoliet/playground@codex/sourcefate#subdirectory=sourcefate' sourcefate-fetch --help
```

## Verify

```sh
node --test tests/
node tests/core.test.js
uv run sourcefate-fetch --help
```

The optional Chromium gate in `tests/browser_gate.py` uses Playwright against the already running static server. It tests counts, selection, exports, a fresh-browser permalink, offline navigation and the non-WebGL renderer.

The playground Pages workflow stages Sourcefate at `/playground/sourcefate/` when the DR4 release manifest and all three validated DR4 packs are present. The existing playground root site continues to use its existing artifact contents.

Gaia catalog and neighbourhood data credit ESA/Gaia/DPAC and the [AIP](https://gaia.aip.de/) and [ARI](https://gaia.ari.uni-heidelberg.de/) archive mirrors. DSS imagery is provided by [CDS/Aladin](https://aladin.cds.unistra.fr/AladinLite/). Sourcefate is GPL-3.0-only.
