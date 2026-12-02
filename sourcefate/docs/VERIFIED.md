# API and archive references

| Dependency or standard | Pin | API checked |
| --- | --- | --- |
| DuckDB-Wasm | 1.29.0, engine 1.1.1 | Context7 and official documentation for CDN bundle selection, async worker instantiation, registered buffers, Arrow queries and signed custom extension repositories. [Instantiation](https://duckdb.org/docs/stable/clients/wasm/instantiation) · [Extensions](https://duckdb.org/docs/current/clients/wasm/extensions) |
| Apache Arrow JS | 17.0.0, resolved by the pinned CDN module | DuckDB returns Arrow tables. The worker reads fields by schema and transfers Gaia BIGINT as BigInt. [DuckDB-Wasm data import](https://duckdb.org/docs/stable/clients/wasm/data_ingestion.html) |
| PyVO | 1.8.1 | Context7 and upstream API for `TAPService`, UWS job lifecycle, `to_table` and result overflow handling. [DAL guide](https://pyvo.readthedocs.io/en/stable/dal/index.html) |
| Astropy | 8.0.3 in `uv.lock` | Masked table values and VOTable integration. [Masked values](https://docs.astropy.org/en/stable/table/masking.html) · [VOTable I/O](https://docs.astropy.org/en/stable/io/votable/) |
| PyArrow | 22.0.0 | Typed `Table.from_pylist` and `parquet.write_table` with Zstandard compression. [Parquet API](https://arrow.apache.org/docs/22.0/python/generated/pyarrow.parquet.write_table.html) |
| Aladin Lite | 3.9.3 | The versioned CDS script path returned 404 in this sandbox. The exact release package’s jsDelivr ES module returned 200 and exports the Aladin API as default. The sandbox verified the HiPS image, MOC, and world-to-pixel overlay. [Release](https://github.com/cds-astro/aladin-lite/releases/tag/v3.9.3) · [API](https://cds-astro.github.io/aladin-lite/A.html) |
| Mosaic vgplot | 0.16.2 | Context7 and upstream connector and interval documentation reviewed. The pinned ES module rendered the three histograms with totals verified by the DuckDB worker. [Connectors](https://github.com/uwdata/mosaic/blob/main/docs/api/core/connectors.md) · [Interactors](https://github.com/uwdata/mosaic/blob/main/docs/api/vgplot/interactors.md) |
| Observable Plot | 0.6.17 | The browser rendered the three histograms when the Mosaic module request was blocked. [Rect marks](https://observablehq.com/plot/marks/rect) |
| Instrument Serif | Fontsource 5.2.5 | Exact Latin WOFF2 returned 200. [Fontsource](https://fontsource.org/fonts/instrument-serif) |
| SAMP | 1.3 | Web Profile methods `register`, `notifyAll` and `unregister`. [IVOA Recommendation](https://www.ivoa.net/documents/SAMP/) |
| Web APIs | Feature detection | [WebGPU](https://developer.mozilla.org/en-US/docs/Web/API/WebGPU_API) · [View Transitions](https://developer.mozilla.org/en-US/docs/Web/API/View_Transition_API) · [Popover](https://developer.mozilla.org/en-US/docs/Web/API/Popover_API) · [OPFS](https://developer.mozilla.org/en-US/docs/Web/API/File_System_API/Origin_private_file_system) · [CompressionStream](https://developer.mozilla.org/en-US/docs/Web/API/CompressionStream) |

The bundled DR2 and DR3 schema files came from AIP `TAP_SCHEMA`. The tour packs record every ARI query and file checksum. See the released [ESA DR2-neighbourhood data model](https://gea.esac.esa.int/archive/documentation/GEDR3/Gaia_archive/chap_datamodel/sec_dm_auxiliary_tables/ssec_dm_dr2_neighbourhood.html) and the [AIP DR3 link table metadata](https://gaia.aip.de/metadata/gaiadr3/dr2_neighbourhood/).
