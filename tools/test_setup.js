const assert = require('node:assert/strict');
const fs = require('node:fs');
const src = fs.readFileSync('overlay/luci/www/luci-static/resources/mrsetup.js','utf8');
let db;
function reset(){
 db={network:{lan:{proto:'static',ipaddr:'192.168.1.1'},wan:{proto:'dhcp'},wan6:{proto:'dhcpv6'}},
 dhcp:{lan:{ra:'server',dhcpv6:'server'},dns:{'.type':'dnsmasq'}},
 firewall:{zone:{'.type':'zone',name:'wan',network:['wan','wan6'],masq:'1'}},
 mwan3:{globals:{}},mrsetup:{main:{}}};
}
const uci={
 remove:(c,s)=>{delete db[c][s];},
 get:(c,s,k)=> k==null?db[c][s]:db[c][s]?.[k],
 sections:(c,t)=>Object.entries(db[c]).filter(([s,v])=>v['.type']===t).map(([s,v])=>({'.name':s,...v})),
 add:(c,t,s)=>{db[c][s]={'.type':t};return s;},
 set:(c,s,k,v)=>{db[c][s][k]=v;},unset:(c,s,k)=>{delete db[c][s][k];}
};
const setup=new Function('uci','baseclass',src)(uci,{extend:x=>x});
reset();
assert.throws(()=>setup.mode('backup',''));
assert.equal(db.network.lte,undefined);
setup.mode('backup','internet');
assert.equal(db.network.lte.proto,'qmi');
assert.equal(db.mwan3.mr_sim.metric,'2');
assert.equal(db.mwan3.mr_default.enabled,'1');
assert.deepEqual(db.firewall.zone.network,['wan','wan6','lte']);
setup.mode('balance','internet');
assert.equal(db.mwan3.mr_sim.metric,'1');
assert.equal(db.mwan3.mr_wan.weight,'3');
assert.equal(db.firewall.zone.network.length,3);
setup.mode('ap','');
assert.equal(db.dhcp.lan.ignore,'1');
assert.equal(db.dhcp.lan.ra,'disabled');
assert.equal(db.network.wan.auto,'0');
assert.equal(db.network.lte.auto,'0');
assert.equal(db.network.lan.ipaddr,'192.168.1.1');
setup.mode('router','');
assert.equal(db.dhcp.lan.ra,'server');
assert.equal(db.dhcp.lan.ignore,undefined);
assert.equal(db.network.wan.auto,'1');
assert.equal(db.mwan3.mr_default,undefined);
reset();
db.mwan3.custom={'.type':'rule'};
assert.throws(()=>setup.mode('backup','internet'));
assert.equal(db.network.lte,undefined);
reset();
setup.dns('quad9');
assert.deepEqual(db.dhcp.dns.server,['9.9.9.9','149.112.112.112']);
setup.dns('auto');
assert.equal(db.dhcp.dns.server,undefined);
db.dhcp.dns.server=['/home/10.0.0.1'];
assert.throws(()=>setup.dns('cloudflare'));
assert.deepEqual(db.dhcp.dns.server,['/home/10.0.0.1']);
console.log('Setup and DNS OK');
