import os
import pathlib
import subprocess
import tempfile
import unittest

HELPER = pathlib.Path("overlay/luci/usr/sbin/mr6400-failover-monitor").resolve()

class Monitor(unittest.TestCase):
    def test_samples(self):
        with tempfile.TemporaryDirectory() as d:
            root = pathlib.Path(d)
            for name, body in {
                "uci": 'case "$*" in *mrsetup.main.mode) echo wisp;; *mrsetup.main.failover) echo "$ENABLED";; *) exit 1;; esac',
                "mr6400-uplink-status": 'echo "wifi1 phy0-sta0"',
                "mr6400-uplink-probe": '[ "$HEALTHY" = 1 ]',
                "mr6400-failover-decision": 'if [ "$1" != 1 ]; then echo idle; elif [ "$4" = 1 ]; then echo "wait 0"; elif [ "$3" = 2 ]; then echo switch; else echo "wait 1"; fi'
            }.items():
                p = root / name
                p.write_text("#!/bin/sh\n"+body+"\n")
                p.chmod(0o755)
            def run(enabled, healthy, failures):
                env = dict(os.environ, PATH=d+":"+os.environ["PATH"], ENABLED=enabled, HEALTHY=healthy)
                return subprocess.check_output(["sh",str(HELPER),str(failures)],env=env,text=True).strip()
            self.assertEqual(run("0","0",2),"idle")
            self.assertEqual(run("1","1",2),"wait 0")
            self.assertEqual(run("1","0",2),"switch")

if __name__ == "__main__":
    unittest.main()
