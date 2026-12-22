import os
import pathlib
import subprocess
import tempfile
import unittest

HELPER = pathlib.Path("overlay/luci/usr/sbin/mr6400-failover-observe").resolve()

class Observer(unittest.TestCase):
    def test_cooldown_and_exit(self):
        with tempfile.TemporaryDirectory() as d:
            root = pathlib.Path(d)
            for name, body in {
                "uci": 'echo wifi1',
                "mr6400-failover-monitor": 'case "$1" in 0) if [ -f "$STATE" ]; then echo idle; else echo "wait 1"; fi;; 1) echo "wait 2";; 2) touch "$STATE"; echo switch;; esac',
                "sleep": 'echo "$1" >> "$LOG"',
                "logger": 'echo threshold >> "$LOG"'
            }.items():
                p = root / name
                p.write_text("#!/bin/sh\n"+body+"\n")
                p.chmod(0o755)
            env = dict(os.environ, PATH=d+":"+os.environ["PATH"], STATE=str(root/"state"), LOG=str(root/"log"))
            subprocess.run(["sh",str(HELPER)],env=env,check=True,timeout=5)
            self.assertEqual((root/"log").read_text().splitlines(),["15","15","threshold","60"])

if __name__ == "__main__":
    unittest.main()
