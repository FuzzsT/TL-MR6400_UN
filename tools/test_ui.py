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
views={}
for key in ('easy','mrsetup','mrdns'):
    path=menu['admin/status/'+key]['action']['path']
    assert path=='status/'+key
    views[key]=(base/'view'/(path+'.js')).read_text()
html="""<!doctype html><meta charset="utf-8"><body style="width:340px"><script>
const L={env:{requestpath:['admin','status','easy']},toArray:v=>v?[v]:[],url:(...args)=>'/cgi-bin/luci/'+args.join('/')};
const reviewed=[]; let savedProfiles=true, secureLocal=true, scanCalls=0, selectedOptions;
const uci={load:async()=>{},get:()=>null,sections:(c,t)=>c==='wireless' && t==='mrprofile' && savedProfiles?[{network:'wifi1',ssid:'SavedNet'}]:[],changes:async()=>({}),save:async()=>reviewed.push('save')};
const ui={changes:{init:async()=>{},displayChanges:()=>reviewed.push('review')}};
let selectedProfile;
const mrsetup={station:()=>null,localAPs:()=>secureLocal?[{section:'local',ssid:'Local',secure:true}]:[],mode:(mode,apn,opt)=>{selectedOptions=opt;selectedProfile=opt?.profile;reviewed.push(mode,apn)},dns:provider=>reviewed.push(provider)};
const net={isUp:()=>true,getProtocol:()=>'qmi',getName:()=>'lte',getL3Device:()=>null,getIPAddr:()=>'10.0.0.1',getUptime:()=>120};
const sent=[];
const radio={isUp:()=>true,getWifiNetworks:async()=>[],getName:()=>'radio0',getScanList:async()=>{scanCalls++;return [
  {ssid:'TestNet',channel:6,signal:-63,bssid:'00:11:22:33:44:55',encryption:{wpa:[2],authentication:['psk']}},
  {ssid:'Open',signal:-79,channel:1,bssid:'00:11:22:33:44:56',encryption:{}}]}};
const network={getWifiDevices:async()=>[radio],flushCache:()=>{},getWANNetworks:()=>[net],getWAN6Networks:()=>[],getNetworks:()=>[net]};
const rpc={declare:({method})=>async(...args)=>{
  if(method==='perfCheck')return {device:'wlan0',rx_mbps:8,tx_mbps:4,signal_dbm:-62,rx_phy_mbps:72.2,tx_phy_mbps:65,retries:6,tx_failed:2,rx_dropped:1,tx_dropped:0,cpu_percent:20,mem_kib:65000,power_save:'off'};
  if(method==='accessCheck')return {mode:'relay',lan_ip:'192.168.2.1',management_ip:'192.168.1.220',gateway:'192.168.1.1',gateway_ok:true,web_ok:true,lan_web_ok:true,firewall_ok:true,relay_ok:true};
  if(method==='wifiCheck')return {auth:'confirmed',dhcp:true,route:true,internet:true,local_ap:true,lan:true,dhcp_lan:true,firewall_config:true,firewall_runtime:'verified'};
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
      mode.value='wds'; mode.onchange();
      await click('Skanuj Wi-Fi');
      const found=panel.querySelector('[aria-label="Znalezione sieci"]');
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
      await click('Sprawdź stabilność łącza');
      if(!panel.innerText.includes('72.2 Mb/s') || !panel.innerText.includes('20%'))throw Error('passive performance sample');
    }
    if(tab==='DNS'){
      await click('Sprawdź DNS');
      if(!panel.innerText.includes('Wybierz Cloudflare'))throw Error('DNS comparison');
      const select=panel.querySelector('select');
      select.value='quad9'; select.onchange();
      await click('Przejrzyj zmiany');
      if(reviewed.join(',')!=='backup,internet,save,review,quad9,save,review')throw Error('changes');
    }
    if(tab==='SIM' && (!panel.innerText.includes('260-01') || !panel.innerText.includes('11.8 dB')))throw Error('LTE');
    if(!panel.innerText.includes(value))throw Error(tab);
  }
  await openPage('mrsetup');
  const mode=panel.querySelector('[aria-label="Tryb pracy"]');
  const scansBefore=scanCalls;
  mode.value='wisp'; mode.onchange();
  if(scanCalls!==scansBefore)throw Error('saved profile should not auto scan');
  const profile=panel.querySelector('[aria-label="Zapisane profile Wi-Fi"]');
  if(!profile.options[1]?.text.includes('SavedNet'))throw Error('saved profile list');
  profile.value='wifi1'; profile.onchange();
  if(!panel.querySelector('input[type=password]').closest('div').hidden)throw Error('saved profile credentials');
  window.confirm=()=>true;
  await click('Przejrzyj zmiany');
  if(selectedProfile!=='wifi1' || selectedOptions.localAp.section!=='local' || selectedOptions.localAp.change)throw Error('saved profile selection');
  await click('Sprawdź połączenie i firewall');
  if(!panel.innerText.includes('Potwierdzone połączenie WPA') || !panel.innerText.includes('Ścieżka wykryta'))throw Error('WISP diagnostics');
  const relay=panel.querySelector('[aria-label="Tryb pracy"]');
  relay.value='relay'; relay.onchange();
  profile.value='wifi1'; profile.onchange();
  await click('Przejrzyj zmiany');
  if(selectedOptions.ip!=='192.168.1.220' || selectedOptions.gateway!=='192.168.1.1' || selectedOptions.profile!=='wifi1')throw Error('Relay setup');
  await click('Sprawdź adresy i dostęp');
  if(!panel.innerText.includes('192.168.1.220') || !panel.innerText.includes('192.168.1.1'))throw Error('Relay access diagnostics');
  savedProfiles=false; secureLocal=false;
  await openPage('mrsetup');
  const mode2=panel.querySelector('[aria-label="Tryb pracy"]');
  const scans2=scanCalls;
  mode2.value='wisp'; mode2.onchange();
  for(let i=0;i<20;i++)await Promise.resolve();
  const found2=panel.querySelector('[aria-label="Znalezione sieci"]');
  if(scanCalls<=scans2 || !found2.options[1]?.text.includes('TestNet'))throw Error('automatic scan without profiles');
  found2.value='0';
  const passwords=panel.querySelectorAll('input[type=password]');
  passwords[0].value='upstream123'; passwords[1].value='localpass123';
  await click('Przejrzyj zmiany');
  if(selectedOptions.bss.ssid!=='TestNet' || !selectedOptions.localAp.change || selectedOptions.localAp.key!=='localpass123')throw Error('new AP setup');
  if(passwords[0].value || passwords[1].value)throw Error('password not cleared');
  radio.getWifiNetworks=async()=>[{getMode:()=>'sta',isUp:()=>true,getActiveBSSID:()=>'00:11:22:33:44:55'}];
  await openPage('mrsetup');
  const mode3=panel.querySelector('[aria-label="Tryb pracy"]');
  const before=scanCalls;
  mode3.value='relay';mode3.onchange();
  for(let i=0;i<30;i++)await Promise.resolve();
  if(scanCalls!==before || !panel.innerText.includes('Skan automatyczny wstrzymany'))throw Error('live uplink auto scan guard');
  await click('Skanuj Wi-Fi');
  if(scanCalls!==before+1)throw Error('single live manual scan');
  await click('Skanuj Wi-Fi');
  if(scanCalls!==before+1 || !panel.innerText.includes('45 s'))throw Error('live scan cooldown');
  radio.getWifiNetworks=async()=>[];
  await openPage('easy');
  await click('SMS');
  await click('SMS #4');
  if(panel.querySelector('img'))throw Error('unsafe HTML');
  await click('Odpowiedz');
  panel.querySelector('textarea').value='Zażółć';
  window.confirm=()=>false;
  await click('Wyślij SMS');
  if(sent.length)throw Error('cancel');
  window.confirm=()=>true;
  await click('Wyślij SMS');
  if(JSON.stringify(sent)!==JSON.stringify([['+48123456789','Zazolc']]))throw Error('send');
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
