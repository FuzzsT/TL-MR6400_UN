import os
import pathlib
import subprocess
import tempfile
import unittest

HELPER = pathlib.Path("overlay/luci/usr/sbin/mr6400-failover-preflight").resolve()

class Preflight(unittest.TestCase):
    def test_guards(self):
        with tempfile.TemporaryDirectory() as d:
            root = pathlib.Path(d)
            for name, body in {
                "uci": 'case "$*" in *main.failover) echo "$ENABLED";; *main.mode) echo "$MODE";; changes) printf "%s" "$CHANGES";; *) exit 1;; esac',
                "mr6400-failover-candidates": 'echo wifi2'
            }.items():
                p = root / name
                p.write_text("#!/bin/sh\n"+body+"\n")
                p.chmod(0o755)
            base = dict(os.environ, PATH=d+":"+os.environ["PATH"], ENABLED="1", MODE="wisp", CHANGES="")
            for target, overrides, expected in [
                ("wifi2", {}, 0),
                ("wifi2", {"ENABLED":"0"}, 1),
                ("wifi2", {"MODE":"ap"}, 1),
                ("wifi2", {"CHANGES":"network.pending=1"}, 1),
                ("wifi3", {}, 1),
                ("lan", {}, 2),
                ("wifi2;echo", {}, 2),
            ]:
                with self.subTest(target=target, overrides=overrides):
                    r = subprocess.run(["sh",str(HELPER),target],env=dict(base,**overrides),capture_output=True,timeout=5)
                    self.assertEqual(r.returncode,expected)
                    self.assertEqual(r.stdout,b"ready\n" if expected==0 else b"")

if __name__ == "__main__":
    unittest.main()
