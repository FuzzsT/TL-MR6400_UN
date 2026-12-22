import pathlib
import tempfile
import subprocess
import os
import unittest

HELPER = pathlib.Path("overlay/luci/usr/sbin/mr6400-uplink-status").resolve()

class Status(unittest.TestCase):
    def test_active_profile(self):
        with tempfile.TemporaryDirectory() as d:
            root = pathlib.Path(d)
            for name, body in {
                "uci": 'case "$*" in *mrsetup.main.mode) echo "$MODE";; *wireless.mr_uplink.network) echo "$PROFILE";; *network.wifi1.proto) echo dhcp;; *) exit 1;; esac',
                "ubus": 'echo "{}"',
                "jsonfilter": 'case "$*" in *l3_device*) echo phy0-sta0;; *up*) echo true;; *) exit 1;; esac'
            }.items():
                p = root / name
                p.write_text("#!/bin/sh\n"+body+"\n")
                p.chmod(0o755)
            def run(mode, profile):
                env = dict(os.environ, PATH=d+":"+os.environ["PATH"], MODE=mode, PROFILE=profile)
                return subprocess.run(["sh",str(HELPER)],env=env,capture_output=True,text=True)
            self.assertEqual(run("wisp","wifi1").stdout.strip(),"wifi1 phy0-sta0")
            self.assertNotEqual(run("ap","wifi1").returncode,0)
            self.assertNotEqual(run("wisp","lan").returncode,0)
            self.assertNotEqual(run("wisp","wifi1 wifi2").returncode,0)

if __name__ == "__main__":
    unittest.main()
