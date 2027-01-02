import copy
import unittest
from datetime import date, timedelta
import research as r

START = date(2027, 1, 2)
DAY = START.isoformat()
ID = DAY + "-1"


def event(i=0, source="simon", count=2):
    return dict(action="queue", day=(START+timedelta(days=i)).isoformat(),
                scans={source:"fresh"}, leads={source:count}, seconds=120,
                choices=[dict(domain="systems", topic=f"test{n}", question=f"Question {n}?",
                              title="Provisional", why="test", metric="count", source=source,
                              link="https://example.org/") for n in range(count)])


class Tests(unittest.TestCase):
    def setUp(self):
        self.d = {"days": {}, "signals": []}

    def send(self, payload):
        shadow = copy.deepcopy(self.d)
        result = r.apply(shadow, payload, payload.get("day", payload.get("id", "")[:10]))
        self.d = shadow
        return result

    def reply(self, action, key=ID, seconds=1, **details):
        return self.send(dict(action=action, id=key, seconds=seconds, **details))

    def test_shuffle(self):
        self.assertEqual(self.send(event())["id"], ID)
        key = self.reply("shuffle")["id"]
        self.assertEqual(key, DAY+"-2")
        with self.assertRaises(ValueError):
            self.reply("approve")
        self.assertEqual(self.d["signals"], [])
        q = self.reply("approve", key)
        self.assertEqual(q["remaining_seconds"],1018)
        self.assertEqual(q["choice"]["topic"], "test1")
        with self.assertRaises(ValueError):
            self.reply("approve",key)
        with self.assertRaises(ValueError):
            self.reply("finish",key,iterations=4,outcome="blocked")
        self.reply("step",key)
        self.reply("publish",key,commit="example")
        self.reply("finish",key,iterations=1,outcome="published",url="https://ejoliet.github.io/blog/test/",
                   commit="example", share="example")
        self.assertEqual(r.stats(self.d,DAY)["simon"]["published"],1)

    def test_skip_and_silence(self):
        self.send(event())
        with self.assertRaises(ValueError):
            self.reply("finish",iterations=1,outcome="blocked")
        self.send(event(1))
        with self.assertRaises(ValueError):
            self.reply("approve")
        self.reply("skip","2027-01-03-1")
        self.assertEqual(self.d["signals"], [])
        self.assertEqual(self.d["days"][DAY]["status"],"expired")

    def test_limits(self):
        e=event()
        e["choices"][0]["title"]="A"*81
        with self.assertRaises(ValueError):
            self.send(e)
        self.send(event())
        with self.assertRaises(ValueError):
            self.send(event())
        self.assertEqual(self.reply("approve",seconds=1020)["status"], "timeout")
        self.assertFalse(self.d["signals"])

    def test_pass_is_question_specific(self):
        self.send(event())
        self.reply("shuffle")
        next_day = "2027-01-03"
        self.assertEqual(r.plan(self.d,next_day)["avoid_repeats"],["Question 0?"])
        self.assertEqual(r.plan(self.d,next_day)["private_tiebreaks"],{})
        with self.assertRaises(ValueError):
            self.send(event(1))
        self.assertEqual(r.plan(self.d,"2027-01-10")["avoid_repeats"],[])

    def test_feedback(self):
        self.send(event())
        for _ in range(2):
            self.reply("less")
        self.assertEqual(r.plan(self.d,DAY)["private_tiebreaks"]["test0"],-2)
        self.assertEqual(self.d["days"][DAY]["status"],"pending")
        self.assertEqual(r.plan(self.d,"2027-02-01")["private_tiebreaks"],{})
        self.reply("shuffle")
        self.assertEqual(self.reply("shuffle",DAY+"-2")["status"],"exhausted")
        with self.assertRaises(ValueError):
            self.reply("approve",DAY+"-2")

    def test_late_and_over_budget(self):
        self.send(event())
        with self.assertRaises(ValueError):
            r.apply(self.d,dict(id=ID,action="approve",seconds=1),"2027-01-03")
        self.reply("approve")
        for i in range(3):
            self.assertEqual(self.reply("step")["iteration"],i+1)
        with self.assertRaises(ValueError):
            self.reply("step")
        self.assertEqual(self.reply("publish",seconds=1200,commit="test")["status"],"timeout")

    def test_feedback_seconds_and_cutoff(self):
        self.send(event())
        self.reply("more",seconds=700)
        self.reply("approve",seconds=21)
        with self.assertRaises(ValueError):
            self.reply("step")
        with self.assertRaises(ValueError):
            self.reply("publish",commit="example")

    def test_scoring(self):
        for i in range(5):
            e=event(i,"lemire",0)
            e["scans"].update({"evans":"quiet","aws":"failed","lobsters":"fresh"})
            e["leads"]["lobsters"]=1
            self.send(e)
        s=r.stats(self.d,"2027-01-07")
        self.assertEqual(s["lemire"]["tier"],"dormant")
        self.assertEqual(s["lobsters"]["tier"],"productive")
        self.assertEqual(s["evans"]["tier"],"experimental")
        self.assertNotIn("fresh",s["aws"])
        self.assertEqual(r.stats(self.d,"2027-02-08")["lemire"]["tier"],"experimental")

    def test_rotation(self):
        groups=[]
        trials=set()
        for i in range(3):
            e=event(i)
            p=r.plan(self.d,e["day"])
            self.assertEqual(len(p["core"]),2)
            self.assertEqual(len(p["trial"]),1)
            groups.append(next(g for g in r.GROUPS if set(p["primary"])<=r.SOURCES[g].keys()))
            trials.update(p["trial"])
            e["scans"].update({k:"quiet" for k in p["trial"]})
            self.send(e)
        self.assertEqual(groups,list(r.GROUPS))
        self.assertEqual(len(trials),3)

if __name__ == "__main__":
    unittest.main()
