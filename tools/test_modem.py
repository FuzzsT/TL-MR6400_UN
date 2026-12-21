"""Exercise the V7 QMI diagnostic with compact and multiline replies."""
from pathlib import Path
import tempfile
import json
import subprocess

with tempfile.TemporaryDirectory() as d:
    p=Path(d)/'uqmi'
    p.write_text("""#!/bin/sh
case "$*" in
 --help) echo '--get-lte-cphy-ca-info --get-serving-system';;
 *--get-serving-system) printf '%s\\n' "$DATA";;
 *--get-lte-cphy-ca-info) echo '"Invalid QMI command"'; exit 1;;
esac
""")
    p.chmod(0o755)
    script=Path('overlay/common/usr/sbin/mr6400-modem').read_text().replace('/dev/cdc-wdm[0-9]*','/dev/null').replace('/tmp/mr6400-modem-query.lock',d+'/lock')
    for indent in [None,2]:
        data=dict(plmn_mcc=260,plmn_mnc=1,plmn_description='Pv}\x0e"',roaming=False)
        out=subprocess.check_output(['sh','-c',script],env=dict(PATH=d+':/usr/bin:/bin', DATA=json.dumps(data,indent=indent)),text=True)
        status=json.loads(out.split('=== get-serving-system ===')[1].split('===')[0])
        assert status['roaming'] is False
        assert '260-01' in status['plmn_description']
        assert 'Stan agregacji nieznany' in out
