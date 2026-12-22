const assert = require('node:assert/strict');
const fs = require('node:fs');
const src = fs.readFileSync('overlay/luci/www/luci-static/resources/mrsetup.js','utf8');
let db;
function reset(){
 db={wireless:{radio0:{band:'2g',channel:'auto'}},network:{lan:{proto:'static',ipaddr:'192.168.1.1'},wan:{proto:'dhcp'},wan6:{proto:'dhcpv6'}},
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
setup.mode('ap','',bridge());
assert.equal(db.dhcp.lan.ignore,'1');
assert.equal(db.dhcp.lan.ra,'disabled');
assert.equal(db.network.wan.auto,'0');
assert.equal(db.network.lte.auto,'0');
assert.equal(db.network.lan.ipaddr,bridge().ip);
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
function bridge(ip='192.168.1.220',gateway='192.168.1.1'){
 return {ip,gateway,key:'testpass123',
   bss:{ssid:'Home',bssid:'02:01:02:03:04:05',channel:6,encryption:{wpa:[2],authentication:['psk']}}};
}
reset();
setup.mode('sim','internet');
assert.equal(db.network.lte.auto,'1');
assert.equal(db.network.wan.auto,'0');
assert.equal(db.network.wan6.auto,'0');
assert.equal(db.firewall.zone.mtu_fix,'1');
assert.throws(()=>setup.mode('wds','',{...bridge(),key:'x'}));
assert.throws(()=>setup.mode('ap','',{...bridge(),ip:'192.168.2.220'}));
assert.throws(()=>setup.mode('ap','',{...bridge(),ip:'192.168.1.1'}));
setup.mode('wds','',bridge());
assert.equal(db.network.lan.ipaddr,bridge().ip);
assert.deepEqual(db.network.lan.dns,['192.168.1.1']);
assert.equal(db.wireless.mr_uplink.wds,'1');
assert.equal(db.wireless.mr_uplink.network,'lan');
assert.equal(db.wireless.radio0.channel,'auto');
assert.equal(db.wireless.mr_uplink.bssid,undefined);
setup.mode('wisp','',{...bridge(),ip:'192.168.2.1'});
assert.equal(db.wireless.mr_uplink.network,'mrwifi');
assert.equal(db.network.mrwifi.proto,'dhcp');
assert.equal(db.network.lan.ipaddr,'192.168.2.1');
assert.equal(db.dhcp.lan.ignore,'0');
setup.mode('router','');
assert.equal(db.wireless.mr_uplink,undefined);
assert.equal(db.wireless.radio0.channel,'auto');
assert.equal(db.network.mrwifi,undefined);
assert.equal(db.network.wan6.auto,undefined);
assert.equal(db.network.lan.gateway,undefined);
console.log('SIM, WDS, WISP and restore OK');
reset();
db.network.lan.ipaddr=['192.168.1.1/24'];
setup.mode('ap','',bridge());
assert.deepEqual(db.network.lan.ipaddr,[bridge().ip+'/24']);
assert.equal(db.network.lan.netmask,undefined);
setup.mode('router','');
assert.deepEqual(db.network.lan.ipaddr,['192.168.1.1/24']);
db.network.lan.ipaddr=['192.168.1.1/24','10.1.0.1/24'];
assert.throws(()=>setup.mode('ap','',bridge()));
console.log('OpenWrt CIDR OK');
reset();
setup.mode('wisp','',{...bridge(),ip:'192.168.2.1',lock:true});
assert.equal(db.wireless.mr_uplink.bssid,bridge().bss.bssid);
db.wireless.radio0.channel='11';
db.wireless.radio0.disabled='1';
setup.recover('auto');
assert.equal(db.wireless.radio0.disabled,'0');
assert.equal(db.wireless.radio0.channel,'auto');
assert.equal(db.wireless.mr_uplink.bssid,undefined);
assert.equal(db.wireless.mr_uplink.key,bridge().key);
setup.recover('pause');
assert.equal(db.wireless.mr_uplink.disabled,'1');
setup.recover('resume');
assert.equal(db.wireless.mr_uplink.disabled,'0');
reset();
assert.throws(()=>setup.recover('auto'));
assert.equal(db.wireless.radio0.disabled,undefined);
console.log('Wi-Fi recovery OK');
reset();
setup.mode('wds','',bridge());
db.firewall.lan={'.type':'zone',name:'lan',network:['lan']};
db.firewall.fwd={'.type':'forwarding',src:'lan',dest:'wan'};
db.wireless.default_radio0={'.type':'wifi-iface',mode:'ap',device:'radio0',network:'lan',encryption:'psk2',key:'localpass'};
assert.throws(()=>setup.mode('wisp','',{reuse:true,ip:'192.168.1.220',gateway:'192.168.1.1'}));
setup.mode('wisp','',{reuse:true,ip:'192.168.2.1',gateway:'192.168.1.1'});
assert.equal(db.wireless.mr_uplink.ssid,'Home');
assert.equal(db.wireless.mr_uplink.key,'testpass123');
assert.equal(db.wireless.mr_uplink.wds,undefined);
assert.equal(db.wireless.mr_uplink.network,'mrwifi');
assert.equal(db.network.mrwifi.defaultroute,'1');
assert.equal(db.dhcp.lan.ignore,'0');
assert.equal(db.wireless.default_radio0.network,'lan');
assert.equal(db.firewall.zone.network.includes('mrwifi'),true);
assert.equal(db.network.lan.gateway,undefined);
console.log('Saved WDS to routed Wi-Fi OK');
reset();
db.wireless.sta0={'.type':'wifi-iface',mode:'sta',device:'radio0',ssid:'Example',network:'wwan',encryption:'psk2',key:'examplepass',bssid:'02:01:02:03:04:05'};
setup.recover('auto');
assert.equal(db.wireless.sta0.bssid,undefined);
assert.equal(db.wireless.sta0.key,'examplepass');
setup.mode('wisp','',{reuse:true,ip:'192.168.2.1',gateway:'192.168.1.1'});
assert.equal(db.wireless.sta0.disabled,'1');
assert.equal(db.wireless.mr_uplink.ssid,'Example');
assert.equal(db.wireless.mr_uplink.network,'mrwifi');
assert.equal(db.network.mrwifi.proto,'dhcp');
reset();
for (const name of ['a','b']) db.wireless[name]={'.type':'wifi-iface',device:'radio0',mode:'sta'};
assert.throws(()=>setup.recover('auto'));
console.log('Native LuCI client OK');
reset();
db.network.lan.ipaddr=['192.168.1.1/24'];
setup.mode('ap','',{...bridge(),rescue:true});
assert.deepEqual(db.network.lan.ipaddr,[bridge().ip+'/24','169.254.64.1/16']);
setup.mode('ap','',{...bridge(),rescue:true});
setup.mode('router','');
assert.deepEqual(db.network.lan.ipaddr,['192.168.1.1/24']);
assert.throws(()=>setup.apn('bad apn','ipv4'));
assert.throws(()=>setup.apn('internet','bad'));
setup.apn('internet','ipv4');
assert.equal(db.network.lte.auto,'0');
assert.equal(db.network.lte.apn,'internet');
assert.equal(db.network.lte.proto,'qmi');
assert.equal(db.network.lte.device,'/dev/cdc-wdm0');
db.network.lte.auto='1';
db.network.lte.pincode='1234';
setup.apn('data.net','ipv4v6');
assert.equal(db.network.lte.apn,'data.net');
assert.equal(db.network.lte.pincode,'1234');
assert.equal(db.network.lte.auto,'1');
assert.equal(db.network.lte.pdptype,'ipv4v6');
console.log('AP recovery address and APN OK');

reset();
db.firewall.zone.masq='0';
setup.mode('wisp','',{...bridge(),ip:'192.168.2.1'});
assert.equal(db.firewall.zone.masq,'1');
assert.equal(db.firewall.mr_wisp_forward.src,'lan');
assert.equal(db.firewall.mr_wisp_forward.dest,'wan');
setup.mode('router','');
assert.equal(db.firewall.mr_wisp_forward,undefined);
console.log('WISP automatic NAT and forwarding OK');

reset();
setup.mode('ap','',bridge());
// Simulate configuration drift while AP mode remains selected.
db.dhcp.lan.ignore='0';
db.dhcp.lan.ra='server';
db.dhcp.lan.dhcpv6='server';
db.dhcp.lan.ndp='relay';
db.network.wan6.auto='1';
setup.mode('ap','',bridge());
assert.equal(db.dhcp.lan.ignore,'1');
assert.equal(db.dhcp.lan.ra,'disabled');
assert.equal(db.dhcp.lan.dhcpv6,'disabled');
assert.equal(db.dhcp.lan.ndp,'disabled');
assert.equal(db.network.wan6.auto,'0');
setup.mode('router','');
assert.equal(db.dhcp.lan.ignore,undefined);
assert.equal(db.dhcp.lan.ra,'server');
assert.equal(db.dhcp.lan.dhcpv6,'server');
assert.equal(db.dhcp.lan.ndp,undefined);
assert.equal(db.network.wan6.auto,undefined);
console.log('Repeated AP setup repairs drift and preserves router settings OK');

// Reapplying AP settings must preserve the management address and rescue alias.
reset();
setup.mode('ap','',{...bridge(),rescue:true});
setup.mode('ap','',{...bridge(),rescue:true});
assert.deepEqual(db.network.lan.ipaddr,[bridge().ip+'/24','169.254.64.1/16']);
assert.equal(db.network.lan.gateway,'192.168.1.1');
assert.equal(db.dhcp.lan.ignore,'1');
setup.mode('ap','',{...bridge(),rescue:false});
assert.deepEqual(db.network.lan.ipaddr,[bridge().ip+'/24']);
console.log('Repeated AP management and rescue toggle OK');


reset();
const apBase={'.type':'wifi-iface',mode:'ap',device:'radio0',network:'lan',wmm:'0',encryption:'psk2'};
db.wireless.local={...apBase};
db.wireless.localList={...apBase,network:['lan']};
db.wireless.guest={...apBase,network:'guest'};
db.wireless.mixed={...apBase,network:['lan','guest']};
db.wireless.disabled={...apBase,disabled:'1'};
db.wireless.defaultWmm={...apBase,wmm:undefined};
setup.mode('ap','',bridge());
assert.equal(db.wireless.local.wmm,'1');
assert.equal(db.wireless.localList.wmm,'1');
for (const name of ['guest','mixed','disabled']) assert.equal(db.wireless[name].wmm,'0');
assert.equal(db.wireless.defaultWmm.wmm,undefined);
assert.equal(db.wireless.local.encryption,'psk2');
assert.equal(db.network.lan.ipaddr,bridge().ip);
db.wireless.local.wmm='0';
setup.mode('ap','',bridge());
assert.equal(db.wireless.local.wmm,'1');
console.log('AP WMM regression OK');

// Management addresses are supplied by the selected network, not fixed to a subnet.
for (const options of [bridge('192.168.50.42','192.168.50.1'),bridge('10.20.30.77','10.20.30.1')]) {
 reset();
 setup.mode('ap','',options);
 assert.equal(db.network.lan.ipaddr,options.ip);
 assert.equal(db.network.lan.gateway,options.gateway);
 assert.deepEqual(db.network.lan.dns,[options.gateway]);
 setup.mode('router','');
 assert.equal(db.network.lan.ipaddr,'192.168.1.1');
}
console.log('Custom AP management subnets OK');
