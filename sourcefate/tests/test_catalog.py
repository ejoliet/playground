from pathlib import Path
import re
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, patch

from sourcefate_fetch.catalog import ESA, Tap, classifications, dump_schema, extract, summary


class ReleasedScopeTests(unittest.TestCase):
    def test_all_source_rows_are_census_only_and_membership_uses_selected_ids(self):
        # Synthetic IDs and table roles exercise the extraction boundary without archive calls.
        tap = Mock()
        roles = {side: {"table": side, "columns": {"id": "record_id"}} for side in ("a", "b", "bAll")}
        roles["links"] = {"table": "links", "columns": {"a_id": "older_id", "b_id": "newer_id"}}
        seed = {
            "a": {1: {"id": 1}, 2: {"id": 2}, 3: {"id": 3}},
            "b": {3: {"id": 3}, 20: {"id": 20}, 21: {"id": 21}},
            "bAll": {1: {"id": 1}, 2: {"id": 2}, 4: {"id": 4}},
        }
        edges = [
            {"sf_a_id": 1, "sf_b_id": 20, "sf_probable": True},
            {"sf_a_id": 2, "sf_b_id": 21, "sf_probable": True},
            {"sf_a_id": 3, "sf_b_id": 3, "sf_probable": False},
        ]

        def query(adql, purpose, **kwargs):
            if purpose == "link closure (a_id)":
                return edges
            if purpose == "link closure (b_id)":
                self.assertIn("IN (3,20,21)", adql)
                return edges
            if purpose == "selected-table membership of all-source rows":
                return [{"sf_id": 2}, {"sf_id": 4}]
            if purpose == "equal-ID existence (b)":
                return [{"sf_id": 2}]
            self.fail(f"Unexpected query purpose {purpose}")

        tap.query.side_effect = query
        data, same_ids = extract(tap, roles, seed, selected_links_only=True)
        self.assertEqual(data["b_all"], [{"id": 1}])
        self.assertEqual(same_ids, ["2"])
        parts = list(classifications(data, None, same_ids, "verified-probable", selected_links_only=True))
        self.assertEqual([part[4] for part in parts], [set(), {2}, set()])
        counts = summary(parts, outside_link_scope=1)
        self.assertEqual((counts["appeared"], counts["renumbered"], counts["id_trap"], counts["bAll"]), (0, 2, 1, 1))


class TapResponseTests(unittest.TestCase):
    def test_schema_failure_preserves_existing_snapshots(self):
        tap = Mock()
        tap.log = []
        tap.query.side_effect = [[{"table_name": "old.records"}], [{"column_name": "id"}], OSError("HTTP 429")]
        with TemporaryDirectory() as directory:
            root = Path(directory)
            existing = root / "old.json"
            existing.write_text("previous snapshot")
            with self.assertRaisesRegex(OSError, "HTTP 429"):
                dump_schema({"schemas": ["old", "new"]}, tap, root)
            self.assertEqual(existing.read_text(), "previous snapshot")
            self.assertFalse((root / "new.json").exists())

    def test_release_overload_and_holding_pages_are_actionable(self):
        from requests import Response

        for status, media, message in (
            (429, "text/html", "HTTP 429"),
            (503, "text/plain", "unavailable (HTTP 503)"),
            (200, "text/html; charset=UTF-8", "HTML page in place of a query response"),
        ):
            with self.subTest(status=status):
                response = Response()
                response.status_code = status
                response.headers["Content-Type"] = media
                response.raw = Mock()
                with patch("requests.Session.request", return_value=response):
                    tap = Tap(ESA)
                    with self.assertRaisesRegex(Exception, re.escape(message)):
                        tap.query("SELECT TOP 1 schema_name FROM TAP_SCHEMA.schemas", "release probe", sync=True)
                    self.assertEqual(tap.log, [])
                    response.raw.close.assert_called_once()


if __name__ == "__main__":
    unittest.main()
