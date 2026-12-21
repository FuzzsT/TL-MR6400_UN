"""Check SMS routing without accessing a real modem or a system password file."""
import subprocess,tempfile,pathlib
src=pathlib.Path('overlay/luci/usr/libexec/rpcd/mr6400').read_text()
with tempfile.TemporaryDirectory() as tmp:
 src=src.replace('/tmp/mr6400-modem-query.lock',tmp+'/lock').replace('/dev/cdc-wdm[0-9]*','/dev/null').replace('/etc/shadow',tmp+'/shadow')
 src=src.replace('. /usr/share/libubox/jshn.sh','''
 json_load(){ :; }
 json_get_vars(){ :; }
 json_init(){ :; }
 json_add_string(){ echo "$1=$2"; }
 json_dump(){ :; }
 uqmi(){ echo "$@" >> "$log"; echo "[]"; }
 ''')
 log=pathlib.Path(tmp,'calls')
 shadow=pathlib.Path(tmp,'shadow')
 shadow.write_text('root::0:0:')
 def run(method,**kw):
  result=subprocess.run(['sh','-c',src,'mr6400','call',method],input='{}',text=True,env={'log':str(log),**kw},capture_output=True,check=True)
  return result.stdout.strip()
 assert run('inbox',store='sim')=='error=password'
 shadow.write_text('root:$hash:0:0:')
 assert run('message',store='me',id='3;ls')=='error=invalid'
 assert run('inbox',store='x')=='error=invalid'
 assert run('send',number='123',body='invalid@')=='error=invalid'
 assert not log.exists()
 assert run('inbox',store='sim')=='data=[]'
 assert run('message',store='me',id='42')=='data=[]'
 assert run('send',number='+48123456789',body='hello there')=='{"ok":true}'
 assert log.read_text().splitlines() == [
  "-d /dev/null -s -t 3000 --storage sim --list-messages",
  "-d /dev/null -s -t 3000 --storage me --get-message 42",
  "-d /dev/null -s -t 3000 --send-message-target +48123456789 --send-message hello there",
 ]
