#!/usr/bin/env python3
"""Verify generated V7 images; never write to router."""
import hashlib
import json
import pathlib
import struct
import subprocess
import sys
import tempfile

PROFILE = "tplink_tl-mr6400-v7"
DEVICE = "tplink,tl-mr6400-v7"
PRE = 0x20000
PARTITION = 0xfa0000
IMAGE_MAX = 15872 * 1024
REQ = {"uqmi","kmod-usb-net-qmi-wwan","kmod-usb-serial-option","kmod-mt7603","swconfig","firewall4","dropbear"}

def require(ok, message):
    if not ok:
        raise ValueError(message)

def inspect(data, offset):
    require(len(data) > offset+512, "Short header")
    h = data[offset:offset+512]
    require(int.from_bytes(h[:4], "little") == 3, "Wrong TP-Link header version")
    hw,rev,add = struct.unpack_from(">III",h,0x34)
    require((hw,rev,add)==(0x64000007,7,7), f"Wrong TP-Link hardware {hw:#x}/{rev}/{add}")
    total,ko,kl,ro,rl,bo,bl = struct.unpack_from(">7I",h,0x70)
    require(total == PARTITION and bo==0 and bl==0, "Invalid layout or embedded bootloader")
    require(512 <= ko and 0 < kl and ko+kl <= ro and 0 < rl and ro+rl <= total, "Kernel/rootfs bounds")
    require(offset+ro+rl <= len(data), "Truncated rootfs")
    require(data[offset+ro:offset+ro+4] == b"hsqs", "Rootfs must be SquashFS")
    return data[offset+ro:offset+ro+rl]

def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

def check_packages(names, variant):
    require(variant in {"lowram-fastboot", "luci-lite", "lowram-headless"}, "Unknown variant")
    require(REQ <= names, "Missing packages: "+str(REQ-names))
    if variant != "lowram-headless":
        require({"luci-base","luci-proto-qmi","uhttpd","rpcd","ucode","ucode-mod-uci","ucode-mod-ubus","luci-app-ddns","ddns-scripts-noip","ddns-scripts","ca-bundle","mwan3","luci-app-mwan3","wpa-cli","relayd","luci-proto-relay"} <= names, "Missing GUI dependencies")
        require(bool({"iw","iw-full"} & names), "Missing iw station diagnostics")
        require("luci-app-package-manager" not in names, "Unexpected package UI")
        if variant == "luci-lite":
            require({"luci-i18n-base-pl","luci-i18n-ddns-pl"} <= names, "Missing Polish translations")
    else:
        require("luci-base" not in names, "Unexpected LuCI in headless")

def validate(out, fwtool, variant, common, luci, gui):
    sysimg = next(out.glob("*-"+PROFILE+"-squashfs-sysupgrade.bin"))
    tftp = next(out.glob("*-"+PROFILE+"-squashfs-tftp-recovery.bin"))
    manifest = next(out.glob("*.manifest"))
    names = {line.split()[0] for line in manifest.read_text().splitlines() if line.strip()}
    check_packages(names, variant)
    a,b = sysimg.read_bytes(),tftp.read_bytes()
    require(len(a) <= IMAGE_MAX+65536 and len(a) < PARTITION, "Sysupgrade too large")
    require(len(b)==PRE+PARTITION,"Wrong TFTP length")
    root=inspect(a,0)
    root2=inspect(b,PRE)
    require(root==root2,"TFTP/sysupgrade rootfs mismatch")
    with tempfile.TemporaryDirectory() as work:
        tmp=pathlib.Path(work)
        meta=tmp/"metadata.json"
        subprocess.run([fwtool,"-i",str(meta),str(sysimg)],check=True)
        data=json.loads(meta.read_text())
        require(DEVICE in data["supported_devices"],"Wrong sysupgrade metadata board")
        require(data["version"]["target"]=="ramips/mt76x8","Wrong sysupgrade target")
        (out/"metadata.json").write_text(json.dumps(data,indent=2)+"\n")
        squash=tmp/"root.squashfs"
        squash.write_bytes(root)
        listing=subprocess.check_output(["unsquashfs","-ll",str(squash)], text=True).splitlines()
        require(any(line.startswith("c") and line.endswith("/dev/console") for line in listing),"Missing console")
        if variant != "lowram-headless":
            require(any(line.startswith("-rwx") and line.endswith("/usr/libexec/rpcd/mr6400") for line in listing),"Missing executable RPC backend")
            for helper in ("mr6400-failover-apply", "mr6400-failover-run", "mr6400-failover-budget", "mr6400-failover-daemon", "mr6400-wisp-check", "mr6400-access-check", "mr6400-perf-check"):
                require(any(line.startswith("-rwx") and line.endswith("/usr/sbin/"+helper) for line in listing),"Missing executable "+helper)
            require(any(line.startswith("-rwx") and line.endswith("/etc/init.d/mr6400-failover") for line in listing),"Missing executable failover service")
            actual=subprocess.check_output(["unsquashfs","-cat",str(squash),"etc/uci-defaults/95-mr6400-gui"])
            require(actual==(gui/"95-mr6400-gui").read_bytes(),"Missing GUI initialization")
            landing=subprocess.check_output(["unsquashfs","-cat",str(squash),"www/index.html"])
            require(landing==(gui/"www/index.html").read_bytes(),"GUI landing page mismatch")
        for folder in ([common,luci] if variant!="lowram-headless" else [common]):
            for f in folder.rglob("*"):
                if not f.is_file(): continue
                actual=subprocess.check_output(["unsquashfs","-cat",str(squash),f.relative_to(folder).as_posix()])
                require(f.read_bytes()==actual,"Built overlay content mismatch: "+str(f))
    report={"variant":variant,"board":DEVICE,"status":"STRUCTURALLY_VERIFIED_NOT_HARDWARE_TESTED","packages":len(names),"images":[{"name":p.name,"bytes":p.stat().st_size,"sha256":digest(p)} for p in (sysimg,tftp)]}
    (out/"VALIDATION.json").write_text(json.dumps(report,indent=2)+"\n")
    print(json.dumps(report,indent=2))

if __name__=="__main__":
    validate(pathlib.Path(sys.argv[1]),sys.argv[2],sys.argv[3],pathlib.Path(sys.argv[4]),pathlib.Path(sys.argv[5]),pathlib.Path(sys.argv[6]))
