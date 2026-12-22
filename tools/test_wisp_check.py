import os,pathlib,subprocess,tempfile,unittest,json
SCRIPT=pathlib.Path("overlay/luci/usr/sbin/mr6400-wisp-check")
class Check(unittest.TestCase):
    def run_check(self,scenario="ok"):
        with tempfile.TemporaryDirectory() as d:
            root=pathlib.Path(d)
            lib=root/"functions.sh"
            lib.write_text('''
config_load(){ :; }
config_foreach(){ case "$2" in zone) "$1" zl; "$1" zw; [ "$SCENARIO" != duplicate ] || "$1" zg;; forwarding) "$1" fwd;; esac; }
config_get(){
 case "$2:$3" in
 zl:name) v=lan;; zw:name) v=wan;; zg:name) v=guest;;
 zl:network) v=lan;; zw:network) v="wan wifi1";; zg:network) v=wifi1;;
 zw:masq) v=1; [ "$SCENARIO" != nonat ] || v=0;;
 fwd:src) v=lan;; fwd:dest) v=wan;; fwd:enabled) v=1; [ "$SCENARIO" != noforward ] || v=0;;
 *) v="${4:-}";;
 esac
 export "$1=$v"
}
''')
            commands={
              "uci": '''case "$*" in
 *mrsetup.main.mode) [ "$SCENARIO" != apmode ] && echo wisp || echo ap;;
 *mrsetup.main.wisp_ap) echo local;;
 *mr_uplink.network) echo wifi1;;
 *mr_uplink.mode) echo sta;;
 *mr_uplink.device) echo radio0;;
 *mr_uplink.ssid) echo Main;;
 *mr_uplink.encryption) echo psk2;;
 *mr_uplink.bssid) exit 1;;
 *network.wifi1.proto) echo dhcp;;
 *wireless.local.mode) echo ap;;
 *wireless.local.network) echo lan;;
 *wireless.local.device) echo radio0;;
 *dhcp.lan.interface) echo lan;;
 *dhcp.lan.ignore) [ "$SCENARIO" = nodhcpserver ] && echo 1 || echo 0;;
 *) exit 1;;
esac''',
              "ubus": '''case "$*" in
 *"network.wireless status") echo wireless;;
 *"network.interface.lan status") echo lan;;
 *"network.interface.wifi1 status") [ "$SCENARIO" != noaddress ] && echo uplink || echo down;;
 *"iwinfo info"*) echo association;;
 *"hostapd.wlan1 get_status") echo ap;;
 *) exit 1;;
esac''',
              "jsonfilter": '''data="$(cat)"
case "$data:$*" in
 wireless:*mr_uplink*) echo wlan0;;
 wireless:*local*) echo wlan1;;
 lan:*up|uplink:*up) echo true;;
 down:*up) echo false;;
 uplink:*l3_device) echo wlan0;;
 lan:*l3_device) echo br-lan;;
 association:*ssid) [ "$SCENARIO" != wrongssid ] && echo Main || echo Other;;
 association:*bssid) echo 02:11:22:33:44:55;;
 ap:*status) echo ENABLED;;
 *) exit 1;;
esac''',
              "wpa_cli": '''case "$SCENARIO" in wrongkey) echo wpa_state=DISCONNECTED;;
 pending) echo wpa_state=4WAY_HANDSHAKE;;
 *) printf 'wpa_state=COMPLETED\\nssid=Main\\nkey_mgmt=WPA2-PSK\\nbssid=02:11:22:33:44:55\\n';; esac''',
              "timeout": 'shift; "$@"',
              "ip": '''case "$*" in
 *"addr show dev wlan0"*) echo "inet 192.0.2.4/24";;
 *"addr show dev br-lan"*) echo "inet 192.168.2.1/24";;
 *"route show default dev wlan0") [ "$SCENARIO" != noroute ] && echo "default via 192.0.2.1 dev wlan0";;
 *) exit 1;;
esac''',
              "mr6400-uplink-probe": '[ "$1" = wlan0 ] && [ "$SCENARIO" != offline ]',
              "nft": '''case "$*" in
 *"forward_lan") [ "$SCENARIO" != badnft ] && echo 'jump accept_to_wan';;
 *"accept_to_wan") echo 'oifname "wlan0" counter accept';;
 *"srcnat") echo 'oifname "wlan0" jump srcnat_wan';;
 *"srcnat_wan") echo 'meta nfproto ipv4 masquerade';;
 *) exit 1;;
esac''',
            }
            for n,b in commands.items():
                p=root/n;p.write_text("#!/bin/sh\n"+b+"\n");p.chmod(0o755)
            script=SCRIPT.read_text().replace(". /lib/functions.sh",'. "$TEST_LIB"')
            r=subprocess.run(["sh","-c",script],env=dict(os.environ,PATH=d+":"+os.environ["PATH"],SCENARIO=scenario,TEST_LIB=str(lib)),capture_output=True,text=True,timeout=10,check=True)
            return json.loads(r.stdout)
    def test_healthy(self):
        r=self.run_check()
        self.assertEqual(r,dict(auth="confirmed",dhcp=True,route=True,internet=True,local_ap=True,lan=True,dhcp_lan=True,firewall_config=True,firewall_runtime="verified"))
    def test_negative_states_are_distinct(self):
        for scenario,key,value in [
          ("wrongkey","auth","unconfirmed"),("pending","auth","pending"),("wrongssid","auth","mismatch"),
          ("noaddress","dhcp",False),("noroute","route",False),("offline","internet",False),
          ("nonat","firewall_config",False),("noforward","firewall_config",False),("duplicate","firewall_config",False),
          ("badnft","firewall_runtime","not_verified"),("nodhcpserver","dhcp_lan",False),("apmode","auth","not_configured")]:
            with self.subTest(scenario=scenario):
                self.assertEqual(self.run_check(scenario)[key],value)
    def test_hotplug_runs_only_for_managed_uplink(self):
        path=pathlib.Path("overlay/luci/etc/hotplug.d/iface/99-mr6400-wisp-check")
        with tempfile.TemporaryDirectory() as d:
            root=pathlib.Path(d)
            script=path.read_text().replace("/tmp/mr6400-wisp-check.lock",str(root/"lock")).replace("/usr/sbin/mr6400-wisp-check",str(root/"check")).replace("/usr/sbin/mr6400-access-check",str(root/"access"))
            (root/"hook").write_text(script)
            for name,body in {
                "uci":'case "$*" in *mode) echo wisp;; *network) echo wifi1;; esac',
                "sleep":'exit 0',
                "access":'printf \'%s\\n\' \'{"web_ok":true}\'',
                "check":'printf \'%s\\n\' \'{"auth":"confirmed"}\'',
                "logger":'echo "$*" >> "$LOG"',
            }.items():
                f=root/name;f.write_text("#!/bin/sh\n"+body+"\n");f.chmod(0o755)
            for action,interface in [("ifdown","wifi1"),("ifup","wan"),("ifup","wifi1"),("ifup","wifi1")]:
                env=dict(os.environ,PATH=d+":"+os.environ["PATH"],ACTION=action,INTERFACE=interface,LOG=str(root/"log"))
                subprocess.run(["sh","-c",'. "$1"; wait',"hotplug",str(root/"hook")],env=env,check=True,timeout=5)
            self.assertEqual((root/"log").read_text().splitlines(),['-t mr6400-wisp-check {"auth":"confirmed"}', '-t mr6400-access-check {"web_ok":true}'])
            self.assertFalse((root/"lock").exists())
if __name__=="__main__":unittest.main()
