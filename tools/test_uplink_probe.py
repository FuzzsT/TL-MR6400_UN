import os
import pathlib
import subprocess
import tempfile
import unittest

HELPER = pathlib.Path("overlay/luci/usr/sbin/mr6400-uplink-probe").resolve()

class Probe(unittest.TestCase):
    def test_interface_binding_and_validation(self):
        with tempfile.TemporaryDirectory() as d:
            root = pathlib.Path(d)
            log = root / "log"
            ping = root / "ping"
            ping.write_text('#!/bin/sh\nprintf "%s\\n" "$*" >> "$PROBE_LOG"\nexit 0\n')
            ping.chmod(0o755)
            env = dict(os.environ, PATH=d+":"+os.environ["PATH"], PROBE_LOG=str(log))
            def run(device):
                return subprocess.run(["sh", str(HELPER), device], env=env,
                                      capture_output=True, text=True)
            self.assertEqual(run("phy0-sta0").returncode, 0)
            self.assertIn("-I phy0-sta0", log.read_text())
            before = log.read_text()
            for bad in ("", "-I", "a b", "a;echo", "a/b"):
                self.assertNotEqual(run(bad).returncode, 0)
            self.assertEqual(log.read_text(), before)

if __name__ == "__main__":
    unittest.main()
