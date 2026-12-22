import os
import pathlib
import subprocess
import tempfile
import time
import unittest

DAEMON=pathlib.Path("overlay/luci/usr/sbin/mr6400-failover-daemon")
SERVICE=pathlib.Path("overlay/luci/etc/init.d/mr6400-failover")

class Daemon(unittest.TestCase):
    def run_daemon(self, scenario):
        with tempfile.TemporaryDirectory() as d:
            root=pathlib.Path(d)
            cmds={
                "uci": '''case "$*" in
 *autofailover) [ "$SCENARIO" != disabled ] && [ ! -f "$ROOT/stop" ] && echo 1 || echo 0;;
 *failover) echo 1;;
 *mode) [ "$SCENARIO" != ap ] && echo wisp || echo ap;;
esac''',
                "mr6400-failover-budget": '''echo budget >> "$LOG"
case "$SCENARIO" in exhausted) echo exhausted;; cooldown) echo cooldown;; corrupt) exit 1;; *) echo ready;; esac''',
                "mr6400-failover-run": '''echo "run $*" >> "$LOG"
case "$SCENARIO" in
 confirmed) echo confirmed;;
 rollback) echo rolled-back; exit 1;;
 unknown) echo rollback-unknown; exit 1;;
 stateunknown) echo state-unknown; exit 1;;
 killed) exit 137;;
 nocandidate) echo no-candidate; exit 1;;
 deferred) exit 1;;
 *) echo idle;;
esac''',
                "sleep": 'echo "sleep $1" >> "$LOG"; touch "$ROOT/stop"',
                "logger": 'echo "log $*" >> "$LOG"',
            }
            for name,body in cmds.items():
                p=root/name;p.write_text("#!/bin/sh\n"+body+"\n");p.chmod(0o755)
            if scenario=="locked":
                (root/"lock").mkdir()
            script=DAEMON.read_text().replace("/tmp/mr6400-failover.daemon.lock",str(root/"lock"))
            env=dict(os.environ,PATH=d+":"+os.environ["PATH"],ROOT=d,LOG=str(root/"log"),SCENARIO=scenario)
            r=subprocess.run(["sh","-c",script,"daemon"],env=env,capture_output=True,text=True,timeout=5)
            log=(root/"log").read_text().splitlines() if (root/"log").exists() else []
            self.assertEqual((root/"lock").exists(),scenario=="locked",r.stderr)
            return r,log

    def test_idle_service_or_cooldown_does_not_apply(self):
        for scenario in ("disabled","ap","exhausted","cooldown","corrupt","locked"):
            r,log=self.run_daemon(scenario)
            self.assertNotIn("run --auto",log,scenario)
        r,log=self.run_daemon("cooldown")
        self.assertIn("sleep 60",log)
        r,log=self.run_daemon("exhausted")
        self.assertEqual(r.returncode,0)
        self.assertFalse(any(s.startswith("sleep ") for s in log))
        r,log=self.run_daemon("corrupt")
        self.assertNotEqual(r.returncode,0)

    def test_daemon_schedules_bounded_runner(self):
        for scenario in ("confirmed","rollback","nocandidate","deferred","healthy"):
            r,log=self.run_daemon(scenario)
            self.assertEqual(r.returncode,0,r.stderr)
            self.assertEqual(log.count("run --auto"),1)
            self.assertIn("sleep 15" if scenario=="healthy" else "sleep 60",log)

    def test_unknown_transaction_stops_daemon(self):
        for scenario in ("unknown","stateunknown","killed"):
            r,log=self.run_daemon(scenario)
            self.assertNotEqual(r.returncode,0,scenario)
            self.assertEqual(log.count("run --auto"),1)
            self.assertFalse(any(s.startswith("sleep ") for s in log))

    def test_stop_forwards_signal_to_active_trial(self):
        with tempfile.TemporaryDirectory() as d:
            root=pathlib.Path(d)
            cmds={
                "uci": 'case "$*" in *mode) echo wisp;; *) echo 1;; esac',
                "mr6400-failover-budget": 'echo ready',
                "mr6400-failover-run": '''trap 'touch "$ROOT/cancelled"; exit 1' TERM
touch "$ROOT/started"
while :; do /bin/sleep 0.05; done''',
                "logger": 'exit 0',
            }
            for name,body in cmds.items():
                p=root/name;p.write_text("#!/bin/sh\n"+body+"\n");p.chmod(0o755)
            script=DAEMON.read_text().replace("/tmp/mr6400-failover.daemon.lock",str(root/"lock"))
            env=dict(os.environ,PATH=d+":"+os.environ["PATH"],ROOT=d)
            proc=subprocess.Popen(["sh","-c",script,"daemon"],env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
            try:
                deadline=time.monotonic()+3
                while not (root/"started").exists() and time.monotonic()<deadline:
                    time.sleep(.02)
                self.assertTrue((root/"started").exists())
                proc.terminate()
                proc.communicate(timeout=5)
                self.assertTrue((root/"cancelled").exists())
                self.assertFalse((root/"lock").exists())
            finally:
                if proc.poll() is None: proc.kill();proc.communicate()

    def test_init_service_requires_opt_in(self):
        for enabled in (0,1):
            script=SERVICE.read_text()+'''
uci() {
    case "$*" in *autofailover) echo "$ENABLED";; *failover) echo 1;; *mode) echo wisp;; esac
}
procd_open_instance() { echo open; }
procd_set_param() { echo "$*"; }
procd_close_instance() { echo close; }
start_service
'''
            r=subprocess.run(["sh","-c",script],env=dict(os.environ,ENABLED=str(enabled)),capture_output=True,text=True,check=True)
            self.assertEqual("command /usr/sbin/mr6400-failover-daemon" in r.stdout,bool(enabled))
            self.assertNotIn("respawn",r.stdout)
if __name__=="__main__":
    unittest.main()
