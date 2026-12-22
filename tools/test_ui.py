"""Run a mobile-width smoke test with fake network and RPC responses."""
import json
import subprocess
import tempfile
from pathlib import Path

base=Path('overlay/luci/www/luci-static/resources')
src=(base/'mrpanel.js').read_text()
menu=json.loads(Path('overlay/luci/usr/share/luci/menu.d/mr6400.json').read_text())
assert 'admin/status/mrddns' not in menu
acl=json.loads(Path('overlay/luci/usr/share/rpcd/acl.d/luci-mr6400.json').read_text())
for access in ['read','write']:
    assert acl['mr6400-config'][access]['uci']==['mrsetup']
# Verify that every custom landing-page link resolves to a registered view
# and that the required ACL groups are shipped with the firmware.
from html.parser import HTMLParser

class LandingLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.routes = set()

    def handle_starttag(self, tag, attrs):
        href = dict(attrs).get('href') or ''
        if tag == 'a' and href.startswith('/cgi-bin/luci/admin/'):
            self.routes.add(href.removeprefix('/cgi-bin/luci/'))

landing = LandingLinks()
landing.feed(Path('overlay/gui/www/index.html').read_text())
assert 'admin/status/easy' in landing.routes
for route in landing.routes:
    assert route in menu, f'Unregistered landing route: {route}'
    action = menu[route]['action']
    assert action['type'] == 'view'
    assert (base/'view'/(action['path']+'.js')).is_file(), route
    groups = menu[route].get('depends', {}).get('acl', [])
    assert groups, f'Missing ACL dependency: {route}'
    for group in groups:
        assert group in acl, f'Missing ACL group: {group}'
# Keep the fast path independent of the optional availability probe.
class StartLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []

    def handle_starttag(self, tag, attrs):
        if tag == 'a':
            self.links.append(dict(attrs))

start = StartLinks()
start.feed(Path('overlay/gui/www/index.html').read_text())
fast = [a for a in start.links if 'go' in a.get('class', '').split()]
safe = [a for a in start.links if a.get('id') == 'easy-link']
assert len(fast) == len(safe) == 1
assert fast[0] != safe[0], 'Fast start must not use the checked link'
assert fast[0]['href'] == safe[0]['href'] == '/cgi-bin/luci/admin/status/easy'
views={}
for key in ('easy','mrsetup','mrdns'):
    path=menu['admin/status/'+key]['action']['path']
    assert path=='status/'+key
    views[key]=(base/'view'/(path+'.js')).read_text()
html="""<!doctype html><meta charset="utf-8"><body style="width:340px"><script>
const L={env:{requestpath:['admin','status','easy']},toArray:v=>v?[v]:[],url:(...args)=>'/cgi-bin/luci/'+args.join('/')};
const reviewed=[];
let testMode=null;
const uci={load:async()=>{},get:(c,s,k)=>c==='mrsetup'&&s==='main'&&k==='mode'?testMode:null,sections:()=>[],changes:async()=>({}),save:async()=>reviewed.push('save')};
const ui={changes:{init:async()=>{},displayChanges:()=>reviewed.push('review')}};
const mrsetup={apn:(value,pdp)=>reviewed.push(value,pdp),station:()=>null,mode:(mode,apn)=>reviewed.push(mode,apn),dns:provider=>reviewed.push(provider)};
const net={isUp:()=>true,getProtocol:()=>'qmi',getName:()=>'lte',getL3Device:()=>null,getIPAddr:()=>'10.0.0.1',getUptime:()=>120};
const sent=[];
const radio={isUp:()=>true,getWifiNetworks:async()=>[],getName:()=>'radio0',getScanList:async()=>[
  {ssid:'TestNet',channel:6,signal:-63,bssid:'00:11:22:33:44:55',encryption:{wpa:[2],authentication:['psk']}},
  {ssid:'Open',signal:-79,channel:1,bssid:'00:11:22:33:44:56',encryption:{}}]};
const network={getWifiDevices:async()=>[radio],flushCache:()=>{},getWANNetworks:()=>[net],getWAN6Networks:()=>[],getNetworks:()=>[net]};
const rpc={declare:({method})=>async(...args)=>{
  if(method==='euicc')return {ready:true};
  if(method==='sent')return {records:sent.length?'1234567890|+48123456789|Zazolc':''};
  if(method.startsWith('dns'))return {ok:method==='dnsPublic'};
 if(method==='send'){sent.push(args);return {ok:true}}
  return {data:JSON.stringify(({inbox:[4],message:{sender:'+48123456789',text:'<img src=x>'},carrier:{registration:'registered',plmn_mcc:260,plmn_mnc:1,plmn_description:'Pv}'},signal:{rsrp:-88,snr:11.800000000000001}})[method])}
}};
const mrpanel=(function(baseclass,network,rpc){
"""+src+"""
})({extend:x=>x},network,rpc);
const views="""+json.dumps(views)+""";
let panel;
async function openPage(name){
  panel=new Function('view','mrpanel',views[name])({extend:x=>x},mrpanel).render();
  document.body.replaceChildren(panel);
  for(let i=0;i<20;i++)await Promise.resolve();
  if(panel.innerText.includes('No-IP'))throw Error('duplicate DDNS');
}
async function click(title) {
  await Array.from(panel.querySelectorAll('button')).find(b=>b.textContent===title).onclick();
  if(panel.scrollWidth>panel.clientWidth) throw Error(title);
}
(async()=>{
  for(const [tab,value] of Object.entries({'Internet':'Aktywna','Setup':'Jak ma działać router?','DNS':'Serwery DNS','Wi-Fi':'Sieci i skanowanie','SIM':'-88 dBm','SMS':'SMS #4'})){
    if(tab==='Setup')await openPage('mrsetup');
    else if(tab==='DNS')await openPage('mrdns');
    else {
      if(tab==='Internet' || tab==='Wi-Fi')await openPage('easy');
      await click(tab);
    }
    if(tab==='Setup'){
      const mode=panel.querySelector('select');
      mode.value='ap'; mode.onchange();
      if(!panel.innerText.includes('169.254.64.1') || !panel.innerText.includes('192.168.1.220'))throw Error('AP rescue');
      mode.value='wds'; mode.onchange();
      for(let i=0;i<12;i++)await Promise.resolve();
      const found=panel.querySelectorAll('select')[1];
      if(!found.options[1]?.text.includes('TestNet') || !found.options[2]?.disabled)throw Error('scan');
      if(!panel.innerText.includes('WDS'))throw Error('bridge');
      const select=panel.querySelector('select');
      select.value='backup'; select.onchange();
      if(panel.querySelector('label').hidden)throw Error('APN');
      panel.querySelector('input').value='internet';
      await click('Przejrzyj zmiany');
    }
    if(tab==='Wi-Fi'){
      if(!panel.innerText.includes('Interfejsy Wi-Fi') || !panel.innerText.includes('Radio aktywne'))throw Error('radio');
      const original=radio.getScanList;
      let attempts=0;
      radio.getScanList=async()=>++attempts===1?[]:original();
      const timer=window.setTimeout;
      window.setTimeout=fn=>queueMicrotask(fn);
      await click('Skanuj sieci');
      window.setTimeout=timer;
      if(attempts!==2 || !panel.innerText.includes('TestNet'))throw Error('retry');
    }
    if(tab==='DNS'){
      await click('Sprawdź DNS');
      if(!panel.innerText.includes('Wybierz Cloudflare'))throw Error('DNS comparison');
      const select=panel.querySelector('select');
      select.value='quad9'; select.onchange();
      await click('Przejrzyj zmiany');
      if(reviewed.join(',')!=='backup,internet,save,review,quad9,save,review')throw Error('changes');
    }
    if(tab==='SIM'){
      panel.querySelector('input').value='internet';
      panel.querySelector('select').value='ipv4v6';
      await click('Zapisz APN');
      if(reviewed.slice(-4).join(',')!=='internet,ipv4v6,save,review')throw Error('APN review');
    }
    if(tab==='SIM' && (!panel.innerText.includes('260-01') || !panel.innerText.includes('11.8 dB')))throw Error('LTE');
    if(!panel.innerText.includes(value))throw Error(tab);
  }
  if(!panel.innerText.includes('Modem • SMS #4'))throw Error('modem inbox');
  await click('SIM • SMS #4');
  if(panel.querySelector('img'))throw Error('unsafe HTML');
  await click('Odpowiedz');
  panel.querySelector('textarea').value='Zażółć';
  window.confirm=()=>false;
  await click('Wyślij SMS');
  if(sent.length)throw Error('cancel');
  window.confirm=()=>true;
  await click('Wyślij SMS');
  if(JSON.stringify(sent)!==JSON.stringify([['+48123456789','Zazolc']]))throw Error('send');
  if(!panel.innerText.includes('Zazolc') || !panel.innerText.includes('<img src=x>'))throw Error('conversation');
  await click('SIM');
  await click('Sprawdź eUICC');
  if(!panel.innerText.includes('mr6400-esim install'))throw Error('esim');
  testMode='ap';
  network.getWANNetworks=()=>{throw Error('Unexpected WAN query in AP')};
  network.getWAN6Networks=()=>{throw Error('Unexpected WAN6 query in AP')};
  await openPage('easy');
  await click('Internet');
  if(!panel.innerText.includes('LAN • most') || panel.innerText.includes('Trasa WAN'))throw Error('AP uplink');
  document.body.textContent='PASS';
})().catch(e=>{document.body.textContent=String(e)});
</script>"""
with tempfile.TemporaryDirectory() as tmp:
    path=Path(tmp)/'panel.html'
    path.write_text(html)
    result=subprocess.check_output(['google-chrome','--headless','--disable-gpu','--no-sandbox',
        '--disable-background-networking','--user-data-dir='+tmp+'/profile','--dump-dom',path.as_uri()],
        text=True,timeout=30)
    assert '>PASS</body>' in result, result[-300:]
