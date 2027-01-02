import tempfile
from pathlib import Path
import unittest
import record

class PublicLogs(unittest.TestCase):
    def test_idempotent_and_rejects_private_state(self):
        common=dict(day="2027-01-02",domain="databases",discovery="hn")
        e={"runs":dict(**common,evidence=["https://example.org/"],seconds=500,iterations=1,
                       outcome="published",branch="research/2027-01-02-test",commit="a"*40,
                       url="https://ejoliet.github.io/blog/test/"),
           "candidates":dict(**common,question="How many?",source_url="https://example.org/",
                             metric="rows",title="Synthetic example"),
           "source-discoveries":[]}
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            for k in e:
                (root/(k+".jsonl")).touch()
            record.record(e,root)
            record.record(e,root)
            self.assertEqual(len((root/"runs.jsonl").read_text().splitlines()),1)
            e["candidates"]["feedback"]="private"
            with self.assertRaises(ValueError):
                record.record(e,root)
            self.assertNotIn("private",(root/"candidates.jsonl").read_text())
            with self.assertRaises(ValueError):
                record.record({"days":{},"signals":[]},root)

    def test_fail_closed(self):
        for url in ("http://example.org", "https://example.org/?token=example", "https://user@example.org"):
            with self.assertRaises(ValueError):
                record.check_url(url)
