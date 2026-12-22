import os,pathlib,subprocess,tempfile,unittest,json
SCRIPT=pathlib.Path("overlay/luci/usr/sbin/mr6400-perf-check")
class Perf(unittest.TestCase):
    def run_sample(self,scenario="ok"):
        with tempfile.TemporaryDirectory() as d:
            root=pathlib.Path(d); stats=root/"sys"/"wlan0"/"statistics"; stats.mkdir(parents=True)
            for k,v in dict(rx_bytes=1000000,tx_bytes=1000000,rx_dropped=10,tx_dropped=20).items(): (stats/k).write_text(str(v))
            (root/"stat").write_text("cpu 100 0 100 800 0 0 0 0\n")
            (root/"meminfo").write_text("MemAvailable: 65000 kB\n")
            commands={
                "ubus": 'echo wireless',
                "jsonfilter": '[ "$SCENARIO" != absent ] && echo wlan0',
                "ip": 'exit 1',
                "timeout": 'shift; "$@"',
                "iw": '''case "$*" in
 *'station dump')
    [ "$SCENARIO" != unsupported ] || exit 1
    printf 'Station 12:34:56:78:90:ab (on wlan0)\n\tsignal: -62 dBm\n\trx bitrate: 72.2 MBit/s\n\ttx bitrate: 65.0 MBit/s\n'
    if [ -f "$ROOT/second" ]; then printf '\ttx retries: 106\n\ttx failed: 5\n'; else printf '\ttx retries: 100\n\ttx failed: 3\n'; fi;;
 *'get power_save') echo 'Power save: off';;
 *) exit 88;;
esac''',
                "sleep": '''touch "$ROOT/second"
printf 'cpu 120 0 120 960 0 0 0 0\n' >"$ROOT/stat"
[ "$SCENARIO" = reset ] && echo 10 >"$STATS/rx_bytes" || echo 3000000 >"$STATS/rx_bytes"
echo 2000000 >"$STATS/tx_bytes"; echo 11 >"$STATS/rx_dropped"; echo 20 >"$STATS/tx_dropped"''',
            }
            for n,b in commands.items():
                p=root/n;p.write_text("#!/bin/sh\n"+b+"\n");p.chmod(0o755)
            s=SCRIPT.read_text().replace("/sys/class/net",str(root/"sys")).replace("/proc/stat",str(root/"stat")).replace("/proc/meminfo",str(root/"meminfo"))
            env=dict(os.environ,PATH=d+":"+os.environ["PATH"],SCENARIO=scenario,ROOT=d,STATS=str(stats))
            r=subprocess.run(["sh","-c",s],env=env,capture_output=True,text=True,timeout=10,check=True)
            self.assertNotIn("12:34",r.stdout)
            return json.loads(r.stdout)
    def test_passive_sample(self):
        r=self.run_sample()
        self.assertEqual(r,dict(device="wlan0",rx_mbps=8,tx_mbps=4,rx_dropped=1,tx_dropped=0,signal_dbm=-62,rx_phy_mbps=72.2,tx_phy_mbps=65,retries=6,tx_failed=2,cpu_percent=20,mem_kib=65000,power_save="off"))
    def test_missing_and_reset(self):
        self.assertIsNone(self.run_sample("reset")["rx_mbps"])
        r=self.run_sample("absent")
        self.assertEqual(r["device"],"")
        self.assertIsNone(r["rx_mbps"])
        self.assertIsNone(r["signal_dbm"])
        self.assertIsNone(self.run_sample("unsupported")["retries"])
if __name__=="__main__":unittest.main()
