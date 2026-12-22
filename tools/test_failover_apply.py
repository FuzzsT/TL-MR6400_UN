import os
import pathlib
import subprocess
import tempfile
import unittest

BASE = pathlib.Path("overlay/luci/usr/sbin").resolve()

class Trial(unittest.TestCase):
    def run_trial(self, scenario="success", target="wifi2", expected="wifi1"):
        with tempfile.TemporaryDirectory() as d:
            root = pathlib.Path(d)
            (root/"config").mkdir()
            (root/"rpcd").mkdir()
            for name in ("wireless", "network", "firewall", "mrsetup"):
                (root/"config"/name).write_text(name + "\n")
            (root/"active").write_text("wifi1\n")
            (root/"uptime").write_text("1000.20 0.0\n")
            if scenario == "pending":
                (root/"rpcd"/"uci-other").mkdir()
                (root/"rpcd"/"uci-other"/"wireless").write_text("pending")
            if scenario == "cooldown":
                (root/"cooldown").write_text("970\n")
            if scenario == "locked":
                (root/"lock").mkdir()
            commands = {
                "uci": '''case "$*" in
  "-q get wireless.mr_uplink.network") cat "$TEST_ROOT/active";;
  "-q get mrsetup.main.mode") echo wisp;;
  "-q get mrsetup.main.failover") echo 1;;
  changes) [ "$SCENARIO" != global ] || echo 'wireless.pending=true';;
  *) exit 1;;
esac''',
                "mr6400-failover-preflight": '[ "$1" = wifi2 ] && [ "$SCENARIO" != global ]',
                "ubus": '''printf 'ubus %s\n' "$*" >> "$LOG"
case "$*" in
  *"session create"*) echo '{"ubus_rpc_session":"1234567890abcdef1234567890abcdef"}';;
  *"session grant"*) [ "$SCENARIO" != grantfail ];;
  *"uci apply"*) echo wifi2 > "$TEST_ROOT/active"; [ "$SCENARIO" != applyfail ];;
  *"uci confirm"*) [ "$SCENARIO" != confirmfail ];;
  *"uci rollback"*) echo wifi1 > "$TEST_ROOT/active"; [ "$SCENARIO" != rollbackfail ];;
  *"session destroy"*) rm -rf "$TEST_ROOT/rpcd/uci-own";;
  *) exit 1;;
esac''',
                "jsonfilter": 'cat >/dev/null; echo 1234567890abcdef1234567890abcdef',
                "ucode": '''printf 'ucode %s\n' "$*" >> "$LOG"
case "$*" in
 *" stage "*)
    [ "$SCENARIO" != stagefail ] || exit 1
    mkdir "$TEST_ROOT/rpcd/uci-own"
    echo delta > "$TEST_ROOT/rpcd/uci-own/network"
    echo delta > "$TEST_ROOT/rpcd/uci-own/wireless"
    if [ "$SCENARIO" = concurrent ]; then
        mkdir "$TEST_ROOT/rpcd/uci-other"; echo delta > "$TEST_ROOT/rpcd/uci-other/network"
    fi
    if [ "$SCENARIO" = changed ]; then echo changed >> "$TEST_ROOT/config/wireless"; fi
    exit 0;;
 *" verify "*) [ "$SCENARIO" != verifyfail ];;
 *) exit 1;;
esac''',
                "mr6400-uplink-status": 'echo "$(cat "$TEST_ROOT/active") wlan0"',
                "mr6400-uplink-probe": '''echo probe >> "$LOG"
case "$SCENARIO" in unhealthy|rollbackfail) exit 1;; *) exit 0;; esac''',
                "ip": '''case "$*" in
  "-4 addr show dev wlan0 scope global") [ "$SCENARIO" != noaddr ] && echo 'inet 192.0.2.4/24';;
  "-4 route show default dev wlan0") [ "$SCENARIO" != noroute ] && echo 'default via 192.0.2.1 dev wlan0';;
  *) exit 1;;
esac''',
                "sleep": 'echo "sleep $1" >> "$LOG"',
            }
            for name, body in commands.items():
                p = root/name
                p.write_text("#!/bin/sh\n"+body+"\n")
                p.chmod(0o755)
            substitutions = {
                "/tmp/mr6400-failover.lock": str(root/"lock"),
                "/tmp/mr6400-failover.cooldown": str(root/"cooldown"),
                "/var/run/rpcd": str(root/"rpcd"),
                "/etc/config/": str(root/"config")+"/",
                "/proc/uptime": str(root/"uptime"),
            }
            script = (BASE/"mr6400-failover-apply").read_text()
            for old, new in substitutions.items():
                script = script.replace(old,new)
            env=dict(os.environ,PATH=d+":"+os.environ["PATH"],TEST_ROOT=d,
                     LOG=str(root/"log"),SCENARIO=scenario)
            r=subprocess.run(["sh","-c",script,"apply","--apply",target,expected],
                             env=env,capture_output=True,text=True,timeout=10)
            log=(root/"log").read_text() if (root/"log").exists() else ""
            self.assertEqual((root/"lock").exists(),scenario=="locked",r.stderr)
            self.assertNotIn("testpassword",log+r.stdout+r.stderr)
            return r,log,(root/"active").read_text().strip()

    def test_confirm_on_two_good_samples(self):
        r,log,active=self.run_trial()
        self.assertEqual(r.returncode,0,r.stderr)
        self.assertEqual(active,"wifi2")
        self.assertIn("confirmed",r.stdout)
        self.assertIn('"rollback":true',log)
        self.assertEqual(log.count("probe"),2)
        self.assertLess(log.index("uci apply"),log.index("probe"))
        self.assertLess(log.rindex("probe"),log.index("uci confirm"))
        self.assertNotIn("uci rollback",log)
        self.assertIn("session destroy",log)

    def test_rollback_on_missing_health_or_confirm(self):
        for scenario in ("unhealthy","noaddr","noroute","verifyfail","confirmfail","applyfail"):
            with self.subTest(scenario=scenario):
                r,log,active=self.run_trial(scenario)
                self.assertNotEqual(r.returncode,0)
                self.assertEqual(active,"wifi1")
                self.assertIn("uci rollback",log)
                if scenario!="confirmfail":
                    self.assertNotIn("uci confirm",log)

    def test_rollback_error_not_reported_as_success(self):
        r,log,active=self.run_trial("rollbackfail")
        self.assertNotEqual(r.returncode,0)
        self.assertIn("rollback",r.stderr)
        self.assertNotIn("confirmed",r.stdout)
        self.assertNotIn("rolled-back",r.stdout)

    def test_pre_apply_rejections_never_apply(self):
        for scenario in ("pending","global","locked","cooldown","grantfail","stagefail","concurrent","changed"):
            with self.subTest(scenario=scenario):
                r,log,active=self.run_trial(scenario)
                self.assertNotEqual(r.returncode,0)
                self.assertEqual(active,"wifi1")
                self.assertNotIn("uci apply",log)
                self.assertNotIn("uci rollback",log)

    def test_wrong_active_or_invalid_target(self):
        for target,expected in (("wifi1","wifi1"),("wan","wifi1"),("wifi2","wifi3"),("wifi2;id","wifi1")):
            r,log,active=self.run_trial(target=target,expected=expected)
            self.assertNotEqual(r.returncode,0)
            self.assertNotIn("uci apply",log)

if __name__=="__main__":
    unittest.main()
