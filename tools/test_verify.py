import struct
import unittest
from verify import inspect, PARTITION, check_packages, REQ

def image():
    header = bytearray(512)
    header[:4] = (3).to_bytes(4,"little")
    struct.pack_into(">III",header,0x34,0x64000007,7,7)
    struct.pack_into(">7I",header,0x70,PARTITION,512,32,544,8,0,0)
    return bytes(header)+bytes(32)+b"hsqs1234"

class TestHeader(unittest.TestCase):
    def test_valid(self):
        self.assertEqual(inspect(image(),0),b"hsqs1234")
    def test_wrong_hw(self):
        b=bytearray(image()); b[0x37]=5
        with self.assertRaises(ValueError): inspect(b,0)
    def test_bootloader(self):
        b=bytearray(image()); struct.pack_into(">I",b,0x88,16)
        with self.assertRaises(ValueError): inspect(b,0)
    def test_truncated(self):
        with self.assertRaises(ValueError): inspect(image()[:-1],0)

class TestPackages(unittest.TestCase):
    def test_gui_required(self):
        with self.assertRaises(ValueError): check_packages(REQ, "lowram-fastboot")
    def test_gui_valid(self):
        check_packages(REQ | {"luci-base","luci-proto-qmi","uhttpd","rpcd","ucode","ucode-mod-uci","ucode-mod-ubus","luci-app-ddns","ddns-scripts-noip","ddns-scripts","ca-bundle","mwan3","luci-app-mwan3","wpa-cli","relayd","luci-proto-relay","iw"}, "lowram-fastboot")
    def test_headless(self):
        check_packages(REQ, "lowram-headless")
        with self.assertRaises(ValueError): check_packages(REQ | {"luci-base"}, "lowram-headless")

if __name__=="__main__": unittest.main()
