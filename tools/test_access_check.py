import os,pathlib,subprocess,tempfile,unittest,json
SCRIPT=pathlib.Path("overlay/luci/usr/sbin/mr6400-access-check")
class Access(unittest.TestCase):
    def run_check(self,scenario="ok"):
        with tempfile.TemporaryDirectory() as d:
            root=pathlib.Path(d)
            lib=root/"functions.sh"
            lib.write_text("""
config_load(){ :; }
config_foreach(){ "$1" zl; "$1" zw; }
config_get(){
 case "$2:$3" in
 zl:name) v=lan;; zw:name) v=wan;;
 zl:network) v="lan mr_relay_wan mr_relay";; zw:network) v=wan;;
 zl:input) v=ACCEPT; [ "$SCENARIO" != firewall ] || v=DROP;;
 zl:forward) v=ACCEPT;;
 *) v="${4:-}";;
 esac
 export "$1=$v"
}
""")
            commands={
            "uci":'''case "$*" in
 *mrsetup.main.mode) echo relay;;
 *mrsetup.main.management_ip) echo 192.168.1.220;;
 *mrsetup.main.upstream_gateway) echo 192.168.1.1;;
 *) exit 1;;
esac''',
            "ubus":'''case "$*" in
 *network.interface.lan*) echo lan;;
 *network.interface.mr_relay_wan*) echo upstream;;
 *) exit 1;;
esac''',
            "jsonfilter":'''case "$(cat)" in
 lan) echo br-lan;;
 upstream) echo wlan0;;
esac''',
            "ip":'''case "$*" in
 *"addr show dev br-lan"*) echo 'inet 192.168.2.1/24';;
 *"addr show dev wlan0"*) [ "$SCENARIO" = noaddr ] || echo 'inet 192.168.1.220/24';;
 *"addr show scope global"*) echo 'inet 192.168.2.1/24'; [ "$SCENARIO" = noaddr ] || echo 'inet 192.168.1.220/24';;
 *"route show default dev wlan0") echo 'default via 192.168.1.1 dev wlan0';;
 *) exit 1;;
esac''',
            "ping":'[ "$SCENARIO" != nogateway ] && [ "$2" = wlan0 ]',
            "timeout":'shift; "$@"',
            "wget":'''echo "$*" >> "$CALLS"
[ "$SCENARIO" != noweb ] || exit 1
echo ' HTTP/1.1 302 Found' >&2''',
            "pidof":'[ "$SCENARIO" != noprocess ]',
            }
            for n,b in commands.items():
                p=root/n;p.write_text("#!/bin/sh\n"+b+"\n");p.chmod(0o755)
            calls=root/"calls"
            env=dict(os.environ,PATH=d+":"+os.environ["PATH"],SCENARIO=scenario,TEST_LIB=str(lib),CALLS=str(calls))
            script=SCRIPT.read_text().replace(". /lib/functions.sh",'. "$TEST_LIB"')
            r=subprocess.run(["sh","-c",script],env=env,capture_output=True,text=True,timeout=10,check=True)
            return json.loads(r.stdout),calls.read_text() if calls.exists() else ""
    def test_healthy(self):
        r,calls=self.run_check()
        self.assertEqual(r,dict(mode="relay",lan_ip="192.168.2.1",management_ip="192.168.1.220",gateway="192.168.1.1",gateway_ok=True,web_ok=True,lan_web_ok=True,firewall_ok=True,relay_ok=True))
        self.assertIn("192.168.1.220",calls)
    def test_failures(self):
        for scenario,key in [("noaddr","web_ok"),("nogateway","gateway_ok"),("noweb","web_ok"),("firewall","firewall_ok"),("noprocess","relay_ok")]:
            with self.subTest(scenario=scenario):
                r,calls=self.run_check(scenario)
                self.assertFalse(r[key])
                if scenario=="noaddr": self.assertNotIn("192.168.1.220",calls)
if __name__=="__main__":unittest.main()
