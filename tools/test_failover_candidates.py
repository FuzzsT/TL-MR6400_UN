import os
import pathlib
import subprocess
import tempfile
import unittest

HELPER = pathlib.Path("overlay/luci/usr/sbin/mr6400-failover-candidates").resolve()

class Candidates(unittest.TestCase):
    def test_priority_and_guest_exclusion(self):
        with tempfile.TemporaryDirectory() as d:
            root = pathlib.Path(d)
            lib = root / "functions.sh"
            lib.write_text("""
config_load() { :; }
config_foreach() {
    case "$2" in
        zone) "$1" zwan; "$1" zguest ;;
        mrprofile) "$1" mr_saved_wifi1; "$1" mr_saved_wifi2; "$1" mr_saved_wifi3; "$1" mr_saved_wifi4 ;;
    esac
}
config_get() {
    case "$2:$3" in
        zwan:name) v=wan ;;
        zguest:name) v=guest ;;
        zwan:network) v='wifi1 wifi2 wifi3 wifi4' ;;
        zguest:network) v="${GUEST:-wifi3}" ;;
        *:network) v="${2#mr_saved_}" ;;
        mr_saved_wifi2:priority) v=20 ;;
        mr_saved_wifi4:priority) v=10 ;;
        *:priority) v=100 ;;
        mr_saved_wifi4:ssid) v="${DUPLICATE:-$2}" ;;
        *:ssid) v="$2" ;;
        *:key) v=testpassword ;;
        *:encryption) v=psk2 ;;
        *) v='' ;;
    esac
    export "$1=$v"
}
""")
            uci = root / "uci"
            uci.write_text('#!/bin/sh\ncase "$*" in *mrsetup.main.mode) echo wisp;; *wireless.mr_uplink.network) echo wifi1;; *proto) echo dhcp;; *auto) echo 0;; *) exit 1;; esac\n')
            uci.chmod(0o755)
            script = HELPER.read_text().replace(". /lib/functions.sh", '. "$TEST_LIB"')
            env = dict(os.environ, PATH=d+":"+os.environ["PATH"], TEST_LIB=str(lib))
            result = subprocess.check_output(["sh","-c",script],env=env,text=True)
            self.assertEqual(result.splitlines(),["wifi4","wifi2"])
            duplicate = subprocess.check_output(["sh","-c",script],env=dict(env,DUPLICATE="mr_saved_wifi3"),text=True)
            self.assertEqual(duplicate.splitlines(),["wifi2"])
            guest = subprocess.check_output(["sh","-c",script],env=dict(env,GUEST="wifi1 wifi3"),text=True)
            self.assertEqual(guest.splitlines(),[])

if __name__ == "__main__":
    unittest.main()
