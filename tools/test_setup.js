const assert = require('node:assert/strict');
const fs = require('node:fs');
const src = fs.readFileSync('overlay/luci/www/luci-static/resources/mrsetup.js','utf8');
let db;
function reset(){
 db={wireless:{radio0:{band:'2g',channel:'auto'}},network:{lan:{proto:'static',ipaddr:'192.168.1.1'},wan:{proto:'dhcp'},wan6:{proto:'dhcpv6'}},
 dhcp:{lan:{ra:'server',dhcpv6:'server'},dns:{'.type':'dnsmasq'}},
 firewall:{zone:{'.type':'zone',name:'wan',network:['wan','wan6'],masq:'1'},lan:{'.type':'zone',name:'lan',network:['lan']}},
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
assert.equal(db.network.lan.ipaddr,'192.168.1.220');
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
function bridge(){
 return {ip:'192.168.1.220',gateway:'192.168.1.1',key:'testpass123',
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
assert.equal(db.network.lan.ipaddr,'192.168.1.220');
assert.deepEqual(db.network.lan.dns,['192.168.1.1']);
assert.equal(db.wireless.mr_uplink.wds,'1');
assert.equal(db.wireless.mr_uplink.network,'lan');
assert.equal(db.wireless.radio0.channel,'auto');
assert.equal(db.wireless.mr_uplink.bssid,undefined);
setup.mode('wisp','',{...bridge(),ip:'192.168.2.1'});
assert.equal(db.wireless.mr_uplink.network,'wifi1');
assert.equal(db.network.wifi1.proto,'dhcp');
assert.equal(db.network.lan.ipaddr,'192.168.2.1');
assert.equal(db.dhcp.lan.ignore,'0');
setup.mode('router','');
assert.equal(db.wireless.mr_uplink,undefined);
assert.equal(db.wireless.radio0.channel,'auto');
assert.equal(db.network.wifi1.auto,'0');
assert.equal(db.network.wan6.auto,undefined);
assert.equal(db.network.lan.gateway,undefined);
console.log('SIM, WDS, WISP and restore OK');
reset();
db.network.lan.ipaddr=['192.168.1.1/24'];
setup.mode('ap','',bridge());
assert.deepEqual(db.network.lan.ipaddr,['192.168.1.220/24']);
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
assert.equal(db.wireless.mr_uplink.network,'wifi1');
assert.equal(db.network.wifi1.defaultroute,'1');
assert.equal(db.dhcp.lan.ignore,'0');
assert.equal(db.wireless.default_radio0.network,'lan');
assert.equal(db.firewall.zone.network.includes('wifi1'),true);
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
assert.equal(db.wireless.mr_uplink.network,'wifi1');
assert.equal(db.network.wifi1.proto,'dhcp');
reset();
for (const name of ['a','b']) db.wireless[name]={'.type':'wifi-iface',device:'radio0',mode:'sta'};
assert.throws(()=>setup.recover('auto'));
console.log('Native LuCI client OK');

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
db.network.lan.device='br-lan';
db.network.wan.device='eth0.2';
db.network.bridge={'.type':'device',name:'br-lan',type:'bridge',ports:['eth0.1']};
setup.mode('wisp','',{...bridge(),ip:'192.168.2.1'});
assert.deepEqual(db.network.bridge.ports,['eth0.1','eth0.2']);
setup.mode('sim','internet');
assert.deepEqual(db.network.bridge.ports,['eth0.1','eth0.2']);
setup.mode('router','');
assert.deepEqual(db.network.bridge.ports,['eth0.1']);
reset();
db.network.lan.device='br-lan';
db.network.wan.device='eth0';
db.network.bridge={'.type':'device',name:'br-lan',type:'bridge',ports:['eth0.1']};
setup.mode('wisp','',{...bridge(),ip:'192.168.2.1'});
assert.deepEqual(db.network.bridge.ports,['eth0.1']);
console.log('Conditional Ethernet bridge and restoration OK');

// A saved secured LAN AP must be available in routed wireless modes.
for (const mode of ['wisp','sim']) {
 reset();
 db.wireless.default_radio0={'.type':'wifi-iface',mode:'ap',device:'radio0',network:'lan',ssid:'Local',encryption:'psk2',key:'localpass',disabled:'1'};
 db.wireless.guest={'.type':'wifi-iface',mode:'ap',device:'radio0',network:'guest',encryption:'psk2',key:'guestpass',disabled:'1'};
 setup.mode(mode,'internet',{...bridge(),ip:'192.168.2.1'});
 assert.equal(db.wireless.default_radio0.disabled,'0');
 assert.equal(db.wireless.default_radio0.key,'localpass');
 assert.equal(db.wireless.default_radio0.ssid,'Local');
 assert.equal(db.wireless.guest.disabled,'1');
}
reset();
db.wireless.default_radio0={'.type':'wifi-iface',mode:'ap',device:'radio0',network:'lan',ssid:'Open',encryption:'none',disabled:'1'};
setup.mode('sim','internet');
assert.equal(db.wireless.default_radio0.disabled,'1');
console.log('Secure local AP activation OK');

 // Multiple saved uplinks must retain distinct identities.
 reset();
 const first={...bridge(),ip:'192.168.2.1'};
 setup.mode('wisp','',first);
 assert.equal(db.wireless.mr_uplink.network,'wifi1');
 const second={...first,bss:{...first.bss,ssid:'Phone'},key:'phonepass123'};
 setup.mode('wisp','',second);
 assert.equal(db.wireless.mr_uplink.network,'wifi2');
 assert.equal(db.network.wifi1.auto,'0');
 assert.equal(db.network.wifi2.proto,'dhcp');
 assert.ok(db.firewall.zone.network.includes('wifi2'));
 setup.mode('wisp','',first);
 assert.equal(db.wireless.mr_uplink.network,'wifi1');
 assert.equal(db.network.wifi2.auto,'0');
 assert.equal(db.network.wifi3,undefined);
 console.log('Multiple Wi-Fi profiles OK');

// Reserved firewall names must not be captured by a new uplink.
reset();
db.firewall.guest={'.type':'zone',name:'guest',network:['wifi1']};
setup.mode('wisp','',{...bridge(),ip:'192.168.2.1'});
assert.equal(db.wireless.mr_uplink.network,'wifi2');
assert.equal(db.network.wifi1,undefined);
assert.deepEqual(db.firewall.guest.network,['wifi1']);
assert.ok(db.firewall.zone.network.includes('wifi2'));
console.log('Reserved firewall names OK');

// Reject reuse when a saved uplink has been assigned to another firewall zone.
reset();
setup.mode('wisp','',first);
db.firewall.guest={'.type':'zone',name:'guest',network:['wifi1']};
const beforeConflict=JSON.stringify(db);
assert.throws(()=>setup.mode('wisp','',first));
assert.equal(JSON.stringify(db),beforeConflict);
console.log('Saved profile firewall conflict rejected without changes');

// Select a previously saved profile without supplying its password again.
reset();
setup.mode('wisp','',{...first,lock:true});
setup.mode('wisp','',{...second,lock:true});
setup.mode('wisp','',{profile:'wifi1',ip:first.ip,gateway:first.gateway});
assert.equal(db.wireless.mr_uplink.network,'wifi1');
assert.equal(db.wireless.mr_uplink.key,first.key);
assert.equal(db.wireless.mr_uplink.bssid,undefined);
assert.equal(db.network.wifi2.auto,'0');
assert.equal(db.network.wifi1.auto,'1');
console.log('Saved profile selection without password OK');

 // Priority changes must not switch the active connection or expose credentials.
 reset();
 setup.mode('wisp','',first);
 setup.mode('wisp','',second);
 setup.priority('wifi1',10);
 setup.priority('wifi2',20);
 assert.equal(db.wireless.mr_saved_wifi1.priority,'10');
 assert.equal(db.wireless.mr_saved_wifi2.priority,'20');
 assert.equal(db.wireless.mr_uplink.network,'wifi2');
 setup.mode('wisp','',{profile:'wifi1',ip:first.ip,gateway:first.gateway});
 assert.equal(db.wireless.mr_saved_wifi1.priority,'10');
 const beforePriority=JSON.stringify(db);
 assert.throws(()=>setup.priority('wifi1',0));
 assert.throws(()=>setup.priority('wifi99',10));
 assert.equal(JSON.stringify(db),beforePriority);
 console.log('Persistent Wi-Fi priority OK');

reset();
setup.mode('wisp','',first);
setup.mode('wisp','',second);
setup.priority('wifi1',10);
setup.priority('wifi2',20);
assert.deepEqual(setup.failoverCandidates('wifi2'),['wifi1']);
assert.deepEqual(setup.failoverCandidates(''),['wifi1','wifi2']);
db.firewall.guest={'.type':'zone',name:'guest',network:['wifi1']};
assert.deepEqual(setup.failoverCandidates('wifi2'),[]);
setup.mode('router','');
assert.deepEqual(setup.failoverCandidates(''),[]);
console.log('Failover candidate ordering and isolation OK');

// Wi-Fi WAN + explicitly configured local AP + LAN: preflight before any write.
reset();
let before=JSON.stringify(db);
assert.throws(()=>setup.mode('wisp','',{...first,localAp:{section:'',change:true,ssid:'Local',key:'short'}}));
assert.equal(JSON.stringify(db),before);
assert.throws(()=>setup.mode('wisp','',{...first,localAp:{section:'',change:true,ssid:'Home',key:'localpass123'}}));
assert.equal(JSON.stringify(db),before);
setup.mode('wisp','',{...first,localAp:{section:'',change:true,ssid:'MR6400-Home',key:'localpass123'}});
assert.equal(db.wireless.mr_local_ap.mode,'ap');
assert.equal(db.wireless.mr_local_ap.network,'lan');
assert.equal(db.wireless.mr_local_ap.ssid,'MR6400-Home');
assert.equal(db.wireless.mr_local_ap.disabled,'0');
assert.equal(db.wireless.mr_local_ap.key,'localpass123');
assert.equal(db.mrsetup.main.wisp_ap,'mr_local_ap');
assert.equal(db.wireless.mr_uplink.network,'wifi1');
assert.equal(db.dhcp.lan.ignore,'0');
assert.equal(db.firewall.zone.masq,'1');
assert.deepEqual(setup.localAPs(),[{section:'mr_local_ap',ssid:'MR6400-Home',secure:true}]);

reset();
db.wireless.primary={'.type':'wifi-iface',mode:'ap',device:'radio0',network:['lan'],ssid:'Existing',encryption:'psk2',key:'existingpass',disabled:'1'};
db.wireless.guest={'.type':'wifi-iface',mode:'ap',device:'radio0',network:'guest',ssid:'Guest',encryption:'psk2',key:'guestpass',disabled:'1'};
const guestBefore=JSON.stringify(db.wireless.guest);
setup.mode('wisp','',{...first,localAp:{section:'primary',change:false}});
assert.equal(db.wireless.primary.key,'existingpass');
assert.equal(db.wireless.primary.disabled,'0');
assert.equal(JSON.stringify(db.wireless.guest),guestBefore);
assert.equal(db.mrsetup.main.wisp_ap,'primary');
before=JSON.stringify(db);
assert.throws(()=>setup.mode('wisp','',{...first,localAp:{section:'guest',change:true,ssid:'Not allowed',key:'guestpass123'}}));
assert.equal(JSON.stringify(db),before);
setup.mode('wisp','',{...first,localAp:{section:'primary',change:true,ssid:'New Local',key:'newlocalpass'}});
assert.equal(db.wireless.primary.ssid,'New Local');
assert.equal(db.wireless.primary.encryption,'psk2');
assert.equal(db.wireless.primary.key,'newlocalpass');
assert.equal(db.wireless.guest.ssid,'Guest');
setup.mode('router','');
assert.equal(db.mrsetup.main.wisp_ap,undefined);
console.log('Explicit secured local AP + LAN wizard OK');
reset();
delete db.firewall.lan;
before=JSON.stringify(db);
assert.throws(()=>setup.mode('wisp','',{...first,localAp:{section:'',change:true,ssid:'Local',key:'localpass123'}}));
assert.equal(JSON.stringify(db),before);
reset();
db.firewall.mr_wisp_forward={'.type':'rule',src:'guest',dest:'wan'};
before=JSON.stringify(db);
assert.throws(()=>setup.mode('wisp','',{...first,localAp:{section:'',change:true,ssid:'Local',key:'localpass123'}}));
assert.equal(JSON.stringify(db),before);
console.log('WISP firewall conflict preflight OK');
