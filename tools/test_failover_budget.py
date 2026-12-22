import os
import pathlib
import subprocess
import tempfile
import unittest

SCRIPT=pathlib.Path("overlay/luci/usr/sbin/mr6400-failover-budget")

class Budget(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root=pathlib.Path(self.temp.name)
        self.ledger=self.root/"ledger"
        self.uptime=self.root/"uptime"
        self.uptime.write_text("1000.20 0.0\n")
    def call(self,*args,data=""):
        script=SCRIPT.read_text().replace("/tmp/mr6400-failover.auto",str(self.ledger)).replace("/proc/uptime",str(self.uptime))
        return subprocess.run(["sh","-c",script,"budget",*args],input=data,text=True,capture_output=True,timeout=5)
    def clock(self,t):
        self.uptime.write_text(f"{t}.20 0.0\n")
    def test_budget_and_cooldown(self):
        self.assertEqual(self.call("state").stdout.strip(),"ready")
        self.assertEqual(self.call("reserve","wifi1","wifi2").returncode,0)
        self.assertEqual(self.call("state").stdout.strip(),"cooldown")
        self.clock(1899)
        self.assertNotEqual(self.call("reserve","wifi1","wifi3").returncode,0)
        self.clock(1900)
        self.assertEqual(self.call("state").stdout.strip(),"ready")
        self.assertEqual(self.call("reserve","wifi1","wifi3").returncode,0)
        self.clock(2800)
        self.assertEqual(self.call("reserve","wifi3","wifi1").returncode,0)
        self.clock(4000)
        self.assertEqual(self.call("state").stdout.strip(),"exhausted")
        self.assertNotEqual(self.call("reserve","wifi1","wifi4").returncode,0)
        self.assertEqual(self.ledger.read_text().splitlines(),["1000 wifi1 wifi2","1900 wifi1 wifi3","2800 wifi3 wifi1"])
        self.assertEqual(self.ledger.stat().st_mode & 0o777,0o600)
    def test_skip_attempted_pair(self):
        self.assertEqual(self.call("reserve","wifi1","wifi2").returncode,0)
        self.clock(1900)
        self.assertEqual(self.call("choose","wifi1",data="wifi2\nwifi3\n").stdout.strip(),"wifi3")
        self.assertEqual(self.call("choose","wifi3",data="wifi2\nwifi1\n").stdout.strip(),"wifi2")
        self.assertNotEqual(self.call("reserve","wifi1","wifi2").returncode,0)
        self.assertEqual(self.call("choose","wifi1",data="wifi2\n").stdout.strip(),"")
    def test_corruption_and_bad_ids_fail_closed(self):
        for line in ["garbage\n","1001 wifi1 wifi2\n","1000 wifi1 wifi1\n","1000 wifi1 wifi2\n1000 wifi1 wifi3\n","1000 wifi1 wifi2 extra\n"]:
            self.ledger.write_text(line)
            self.assertNotEqual(self.call("state").returncode,0,line)
            self.assertNotEqual(self.call("reserve","wifi1","wifi3").returncode,0,line)
            self.assertEqual(self.ledger.read_text(),line)
        self.ledger.unlink()
        self.assertNotEqual(self.call("reserve","wifi1","wan").returncode,0)
        self.assertFalse(self.ledger.exists())

if __name__=="__main__":
    unittest.main()
