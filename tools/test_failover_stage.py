import os
import pathlib
import subprocess
import tempfile
import unittest

HELPER = pathlib.Path("overlay/luci/usr/sbin/mr6400-failover-stage").resolve()

class Stage(unittest.TestCase):
    def test_preview(self):
        with tempfile.TemporaryDirectory() as d:
            root = pathlib.Path(d)
            for name, body in {
                "mr6400-failover-preflight": '[ "$1" = wifi2 ]',
                "uci": '''printf '%s\\n' "$*" >> "$LOG"
case "$*" in
    *commit*|*reload*) exit 99 ;;
    *get*mr_saved_wifi2.ssid) echo Test ;;
    *get*mr_saved_wifi2.key) echo testpassword ;;
    *get*mr_saved_wifi2.encryption) echo psk2 ;;
    *get*mr_saved_wifi2.ieee80211w) exit 1 ;;
    -c*get*mr_uplink.network) echo wifi2 ;;
    *get*mr_uplink.network) echo wifi1 ;;
    -c*batch) cat >> "$BATCH_LOG"; exit 0 ;;
    -c*set*|-c*delete*) exit 0 ;;
    *) exit 1 ;;
esac'''
            }.items():
                p = root / name
                p.write_text("#!/bin/sh\n"+body+"\n")
                p.chmod(0o755)
            (root/"wireless").write_text("config wifi-iface mr_uplink\n")
            (root/"network").write_text("config interface wifi1\n")
            script = HELPER.read_text().replace("/etc/config/wireless /etc/config/network", '"$TEST_ROOT/wireless" "$TEST_ROOT/network"')
            env = dict(os.environ, TEST_ROOT=str(root), PATH=d+":"+os.environ["PATH"], LOG=str(root/"log"), BATCH_LOG=str(root/"batch"))
            script = script.replace("/tmp/mr6400-failover.lock", str(root/"lock"))
            (root/"lock").mkdir()
            blocked = subprocess.run(["sh","-c",script,"stage","wifi2"],env=env,capture_output=True,text=True,timeout=5)
            self.assertNotEqual(blocked.returncode,0)
            self.assertTrue((root/"lock").is_dir())
            self.assertFalse((root/"log").exists())
            (root/"lock").rmdir()
            r = subprocess.run(["sh","-c",script,"stage","wifi2"],env=env,capture_output=True,text=True,timeout=5)
            self.assertEqual(r.returncode,0,r.stderr)
            self.assertEqual(r.stdout.strip(),"staged-preview")
            self.assertFalse((root/"lock").exists())
            self.assertEqual((root/"wireless").read_text(), "config wifi-iface mr_uplink\n")
            self.assertEqual((root/"network").read_text(), "config interface wifi1\n")
            log = (root/"log").read_text()
            self.assertNotIn("testpassword",log)
            self.assertIn("set wireless.mr_uplink.key=\'testpassword\'", (root/"batch").read_text())
            self.assertNotIn("commit",log)
            self.assertNotIn("reload",log)
            self.assertIn("network.wifi1.auto=0",log)
            self.assertIn("network.wifi2.auto=1",log)
            self.assertIn("delete wireless.mr_uplink.bssid",log)
            for line in log.splitlines():
                if " set " in line or " delete " in line:
                    self.assertTrue(line.startswith("-c ") and "/config -P " in line and "/delta " in line,line)

if __name__ == "__main__":
    unittest.main()
