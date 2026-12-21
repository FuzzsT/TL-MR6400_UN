import os
import subprocess
import tempfile
import unittest
from pathlib import Path


class Panel(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)

    def test_sms(self):
        path = Path('overlay/luci/usr/libexec/rpcd/mr6400')
        check = path.read_text().split('# BEGIN validation')[1].split('# END validation')[0]
        for number, body, valid in [
                ('+48123456789', 'Test 123!', True), ('123', 'a'*159, True),
                ('+48', 'test', False), ('123;id', 'test', False),
                ('123', 'a'*160, False), ('123', '', False),
                ('123', 'żółć', False), ('123', 'a\nb', False),
                ('123', 'bad@', False), ('123', '   ', False)]:
            with self.subTest(number=number, body=body):
                rc = subprocess.run(['sh','-c',check+'\nvalid_sms "$1" "$2"', 'sh', number, body])
                self.assertEqual(rc.returncode == 0, valid)

    def test_wifi(self):
        script = Path('overlay/gui/95-mr6400-gui').read_text()
        script = script[script.index('# Wi-Fi'):]
        uci = self.root/'uci'
        uci.write_text("""#!/bin/sh
case "$*" in
  *get*ssid) echo "$SSID";;
  *get*encryption) echo none;;
  *get*mode) echo ap;;
  *get*disabled) echo 1;;
  *get*device) echo radio0;;
  *get*band) echo 2g;;
  *get*network) echo lan;;
  *get*) exit 1;;
  *) echo "$*";;
esac
""")
        uci.chmod(0o755)
        for ssid in ('OpenWrt', 'Private'):
            out = subprocess.check_output(['sh','-c',script], text=True,
                env=dict(os.environ, PATH=str(self.root)+':'+os.environ['PATH'], SSID=ssid))
            if ssid == 'OpenWrt':
                self.assertRegex(out, r'key=[0-9a-f]{24}')
                self.assertIn('encryption=psk2', out)
                self.assertIn('radio0.disabled=0',out)
                self.assertIn('default_radio0.disabled=0',out)
            else:
                self.assertEqual(out,'')


if __name__ == '__main__':
    unittest.main()
