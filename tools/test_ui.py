"""Run a mobile-width smoke test with fake network and RPC responses."""
import subprocess
import tempfile
from pathlib import Path

src=Path("overlay/luci/www/luci-static/resources/view/status/easy.js").read_text()
html="""<!doctype html><meta charset="utf-8"><body style="width:340px"><script>
const L={url:(...args)=>'/cgi-bin/luci/'+args.join('/')};
const net={isUp:()=>true,getProtocol:()=>'qmi',getName:()=>'lte',getL3Device:()=>null,getIPAddr:()=>'10.0.0.1',getUptime:()=>120};
const sent=[];
const network={flushCache:()=>{},getWANNetworks:()=>[net],getWAN6Networks:()=>[],getNetworks:()=>[net]};
const rpc={declare:({method})=>async(...args)=>{
  if(method==='send'){sent.push(args);return {ok:true}}
  return {data:JSON.stringify(({inbox:[4],message:{sender:'+48123456789',text:'<img src=x>'},carrier:{registration:'registered'},signal:{rsrp:-88}})[method])}
}};
const panel=(function(view,network,rpc){
"""+src+"""
})({extend:x=>x},network,rpc).render();
document.body.append(panel);
async function click(title) {
  await Array.from(panel.querySelectorAll('button')).find(b=>b.textContent===title).onclick();
  if(panel.scrollWidth>panel.clientWidth) throw Error(title);
}
(async()=>{
  for(const [tab,value] of Object.entries({'Internet':'Aktywna','Wi-Fi':'Sieci i skanowanie','DDNS':'No-IP','SIM':'-88 dBm','SMS':'SMS #4'})){
    await click(tab);
    if(!panel.innerText.includes(value))throw Error(tab);
  }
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
