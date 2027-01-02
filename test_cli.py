"""Run the actual CLI on isolated scratch files, including a stale reply race."""
import json
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from test_research import event

class CLI(unittest.TestCase):
    def test_private_round_trip(self):
        day = datetime.now(ZoneInfo("America/Los_Angeles")).date().isoformat()
        with tempfile.TemporaryDirectory() as temp:
            state=Path(temp)/"synthetic.json"
            state.write_text('{"schema":1,"days":{},"signals":[]}')
            cmd=[sys.executable,str(Path(__file__).with_name("research.py")),"event",str(state)]
            def send(e):
                r=subprocess.run(cmd,input=json.dumps(e),text=True,capture_output=True,timeout=5)
                self.assertEqual(r.returncode,0,r.stderr)
                return json.loads(r.stdout)
            q=event()
            q["day"]=day
            first=send(q)
            self.assertEqual(first["id"],day+"-1")
            second=send(dict(action="shuffle",seconds=3,id=first["id"]))
            with subprocess.Popen(cmd,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True) as proc:
                self.assertEqual(send(dict(action="skip",seconds=1,id=second["id"]))["status"],"skipped")
                proc.communicate(json.dumps(dict(action="approve",seconds=2,id=second["id"])),timeout=5)
                self.assertNotEqual(proc.returncode,0)
            self.assertEqual(json.loads(state.read_text())["days"][day]["status"],"skipped")
