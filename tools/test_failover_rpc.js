// Portable contract test of the ucode logic. Native modules are mocked;
// this intentionally does not claim to execute the OpenWrt interpreter.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('overlay/luci/usr/libexec/mr6400-failover-rpc.uc', 'utf8')
  .replace(/^import .*;$/gm, '');
const sid = '1234567890abcdef1234567890abcdef';
const copy = v => JSON.parse(JSON.stringify(v));
function test({ action='stage', mutate=()=>{}, fault='' }={}) {
  const committed = {
    wireless: {
      mr_uplink: {'.type':'wifi-iface',device:'radio0',mode:'sta',network:'wifi1',
        ssid:'Old',key:'oldsecret',encryption:'psk2',bssid:'00:11:22:33:44:55',ieee80211w:'1'},
      mr_saved_wifi2: {'.type':'mrprofile',network:'wifi2',ssid:"New ' WiFi",
        key:"complex'\\password",encryption:'sae-mixed'}
    },
    network: { wifi1:{'.type':'interface',proto:'dhcp',auto:'1'},
      wifi2:{'.type':'interface',proto:'dhcp',auto:'0'} }
  };
  mutate(committed);
  const original=copy(committed), staged=copy(committed), calls=[];
  let code=0, lastError=0;
  const fail=Symbol('exit');
  const context={
    ARGV:[action,sid,'wifi2','wifi1'],
    type:v=>Array.isArray(v)?'array':typeof v,
    length:v=>v.length,
    match:(v,re)=>String(v).match(re),
    exit:v=>{code=v;throw fail;},
    cursor:()=>({
      get_all:(c,s)=>committed[c]?.[s] ?? null,
      foreach:(c,t,fn)=>Object.entries(committed[c]).forEach(([name,v])=>{
        if(v['.type']===t)fn({...v,'.name':name});
      }),
    }),
    split:(s,re)=>s.split(re),
    connect:()=>({call:(obj,method,args)=>{
      assert.equal(obj,'uci');
      assert.equal(args.ubus_rpc_session,sid);
      calls.push({method,config:args.config,section:args.section,option:args.option});
      assert.ok(['get','set','delete'].includes(method));
      assert.ok(['wireless','network'].includes(args.config));
      assert.ok(['wifi1','wifi2','mr_uplink'].includes(args.section));
      if (fault===method) {lastError=1;return null;}
      lastError=0;
      const section=staged[args.config][args.section];
      if(method==='get')return {values:copy(section)};
      if(method==='set')Object.assign(section,args.values);
      if(method==='delete')delete section[args.option];
      return null;
    }}),
    error:()=>lastError||null,
  };
  try {vm.runInNewContext(source,context);} catch(e) {if(e!==fail)throw e;}
  assert.deepEqual(committed,original,'no writes to committed config while staging');
  return {code,staged,calls,original};
}
let r=test();
assert.equal(r.code,0);
assert.deepEqual(r.staged.wireless.mr_uplink, {
  '.type':'wifi-iface',device:'radio0',mode:'sta',network:'wifi2',
  ssid:"New ' WiFi",key:"complex'\\password",encryption:'sae-mixed'
});
assert.equal(r.staged.network.wifi1.auto,'0');
assert.equal(r.staged.network.wifi2.auto,'1');
assert.deepEqual(r.staged.wireless.mr_saved_wifi2,r.original.wireless.mr_saved_wifi2);
r=test({mutate:c=>c.wireless.mr_saved_wifi2.ieee80211w='2'});
assert.equal(r.code,0);
assert.equal(r.staged.wireless.mr_uplink.ieee80211w,'2');
for (const mutate of [
  c=>c.wireless.mr_uplink.device='radio1',
  c=>c.wireless.mr_uplink.mode='ap',
  c=>c.wireless.mr_uplink.disabled='1',
  c=>c.wireless.mr_uplink.network='wifi3',
  c=>c.wireless.mr_saved_wifi2.ssid='Old',
  c=>c.wireless.mr_saved_wifi2.key='',
  c=>c.wireless.mr_saved_wifi2.encryption='none',
  c=>c.wireless.mr_saved_wifi2.ieee80211w='9',
  c=>c.network.wifi2.auto='1',
  c=>c.network.wifi2.proto='static',
  c=>c.network.wifi2.device='eth0',
  c=>c.wireless.other={'.type':'wifi-iface',device:'radio0',mode:'sta',network:'wan'},
  c=>c.wireless.other={'.type':'wifi-iface',device:'radio0',mode:'ap',network:['lan','wifi2']},
]) {
  r=test({mutate});assert.equal(r.code,1);assert.equal(r.calls.length,0);
}
for (const fault of ['set','delete','get']) assert.equal(test({fault}).code,1);
r=test({action:'verify',mutate:c=>{
  const p=c.wireless.mr_saved_wifi2;
  Object.assign(c.wireless.mr_uplink,{network:'wifi2',ssid:p.ssid,key:p.key,encryption:p.encryption});
  delete c.wireless.mr_uplink.bssid;delete c.wireless.mr_uplink.ieee80211w;
  c.network.wifi1.auto='0';c.network.wifi2.auto='1';
}});
assert.equal(r.code,0);assert.equal(r.calls.length,0);
assert.equal(test({action:'verify'}).code,1);
console.log('rpcd staging contract tests passed (mocked modules)');
