import os
import pathlib
import subprocess
import tempfile
import unittest

SCRIPT=pathlib.Path("overlay/luci/usr/sbin/mr6400-failover-run").resolve()

class Runner(unittest.TestCase):
    def run_scenario(self, scenario="failure", arg="--once"):
        with tempfile.TemporaryDirectory() as d:
            root=pathlib.Path(d)
            cmds={
                "uci": '''case "$*" in
 *autofailover) [ "$SCENARIO" != autooff ] && echo 1 || echo 0;;
 *failover) echo 1;;
 *mrsetup.main.mode) echo wisp;;
 *) if [ -f "$ROOT/changed" ]; then echo wifi3; else echo wifi1; fi;;
esac''',
                "mr6400-failover-monitor": '''echo "monitor $1" >> "$LOG"
case "$SCENARIO" in idle) echo idle; exit 0;; healthy) echo "wait 0"; exit 0;; esac
if [ "$SCENARIO" = recovered ] && [ "$1" = 2 ]; then
    if [ -f "$ROOT/third" ]; then echo "wait 0"; exit 0; fi
    touch "$ROOT/third"
fi
case "$1" in
  0) echo "wait 1";;
  1) echo "wait 2"; [ "$SCENARIO" != changed ] || touch "$ROOT/changed";;
  2) echo switch;;
esac''',
                "mr6400-failover-candidates": '''[ "$SCENARIO" != nocandidate ] || exit 0
printf 'wifi2\nwifi3\n' ''',
                "mr6400-failover-budget": '''echo "budget $*" >> "$LOG"
case "$1" in
 choose) cat >/dev/null; [ "$SCENARIO" = autonoeligible ] || echo wifi3;;
 *) exit 1;;
esac''',
                "mr6400-failover-apply": 'echo "apply $*" >> "$LOG"; [ "$SCENARIO" != trialfail ]',
                "sleep": 'echo "sleep $1" >> "$LOG"',
            }
            for n,b in cmds.items():
                p=root/n
                p.write_text("#!/bin/sh\n"+b+"\n")
                p.chmod(0o755)
            env=dict(os.environ,PATH=d+":"+os.environ["PATH"],ROOT=d,LOG=str(root/"log"),SCENARIO=scenario)
            r=subprocess.run(["sh",str(SCRIPT),arg],env=env,capture_output=True,text=True,timeout=5)
            log=(root/"log").read_text().splitlines() if (root/"log").exists() else []
            return r,log

    def test_select_top_rank_after_three_failures(self):
        r,log=self.run_scenario()
        self.assertEqual(r.returncode,0,r.stderr)
        self.assertEqual(log,["monitor 0","sleep 15","monitor 1","sleep 15","monitor 2","apply --apply wifi2 wifi1"])

    def test_never_switch_healthy_disabled_changed_empty(self):
        for scenario in ("healthy","idle","changed","nocandidate"):
            with self.subTest(scenario=scenario):
                r,log=self.run_scenario(scenario)
                self.assertFalse(any(x.startswith("apply") for x in log))

    def test_failed_trial_never_retries(self):
        r,log=self.run_scenario("trialfail")
        self.assertNotEqual(r.returncode,0)
        self.assertEqual(sum(x.startswith("apply") for x in log),1)

    def test_automatic_selects_untried_profile(self):
        r,log=self.run_scenario(arg="--auto")
        self.assertEqual(r.returncode,0,r.stderr)
        self.assertEqual(log,["monitor 0","sleep 15","monitor 1","sleep 15","monitor 2","sleep 30","monitor 2","sleep 30","monitor 2","budget choose wifi1","apply --auto wifi3 wifi1"])
        r,log=self.run_scenario("recovered",arg="--auto")
        self.assertEqual(r.stdout.strip(),"idle")
        self.assertFalse(any(x.startswith("apply") for x in log))
        for scenario in ("autooff","autonoeligible"):
            r,log=self.run_scenario(scenario,arg="--auto")
            self.assertFalse(any(x.startswith("apply") for x in log))

    def test_explicit_opt_in(self):
        r,log=self.run_scenario(arg="--dry")
        self.assertNotEqual(r.returncode,0)
        self.assertEqual(log,[])

if __name__=="__main__":
    unittest.main()
