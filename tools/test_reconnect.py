from pathlib import Path
import subprocess
import tempfile

src=Path('overlay/luci/usr/sbin/mr6400-reconnect').read_text()
mock="""
ubus(){ echo '{}'; }
jsonfilter(){ echo "$IFACE"; }
wpa_cli(){
    case "$5" in
      status) echo "wpa_state=$STATE";;
      reassociate) echo retry >> "$LOG"; echo OK;;
    esac
}
"""
with tempfile.TemporaryDirectory() as d:
    log=Path(d)/'attempt'
    for iface,state,code in [('','DISCONNECTED',2),('sta0\nsta1','INACTIVE',2),
                              ('phy0-sta0','SCANNING',1),('phy0-sta0','ASSOCIATING',1),('phy0-sta0','COMPLETED',0),
                              ('phy0-sta0','DISCONNECTED',0)]:
        result=subprocess.run(['sh','-c',mock+src],text=True,capture_output=True,
             env={'STATE':state,'IFACE':iface,'LOG':str(log)})
        assert result.returncode==code,result
        if result.stdout.strip()=='requested':
            assert log.read_text()=='retry\n'
        else:
            assert not log.exists()
    assert result.stdout.strip()=='requested'
