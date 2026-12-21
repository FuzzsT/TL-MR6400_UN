'use strict';
'require baseclass';
'require uci';

const read = k => uci.get('mrsetup','main',k);
const list = v => Array.isArray(v) ? v : v ? String(v).split(/\s+/) : [];
const providers = { cloudflare:['1.1.1.1','1.0.0.1'], quad9:['9.9.9.9','149.112.112.112'], google:['8.8.8.8','8.8.4.4'] };
function write(c,s,values) {
  for (const [k,v] of Object.entries(values)) {
    if (v == null) uci.unset(c,s,k);
    else uci.set(c,s,k,v);
  }
}
function mwan(type,id,values) {
  if (!uci.get('mwan3',id)) uci.add('mwan3',type,id);
  write('mwan3',id,values);
}

return baseclass.extend({
  dns(provider) {
    const servers = uci.sections('dhcp','dnsmasq');
    if (servers.length !== 1 || !['auto',...Object.keys(providers)].includes(provider))
      throw Error('Użyj zaawansowanych ustawień DNS.');
    const d = servers[0], previous = providers[read('dns')];
    if ((list(d.server).length || d.noresolv === '1') &&
        (!previous || JSON.stringify(list(d.server)) !== JSON.stringify(previous)))
      throw Error('Wykryto własne reguły DNS. Zachowano je. Użyj ustawień zaawansowanych.');
    write('dhcp',d['.name'],{server:providers[provider],noresolv:provider==='auto'?null:'1'});
    write('mrsetup','main',{dns:provider});
  },

  mode(mode,apn) {
    const dual = mode==='backup' || mode==='balance', ap = mode==='ap';
    const lan = uci.get('network','lan'), wan = uci.get('network','wan');
    const qmis = uci.sections('network','interface').filter(s=>s.proto==='qmi');
    const sim = qmis[0]?.['.name'] || 'lte';
    const zones = uci.sections('firewall','zone');
    const zone = zones.find(z=>z.name==='wan');
    if (!['router','ap','backup','balance'].includes(mode) || !lan || lan.proto!=='static' ||
        !wan || !['dhcp','static','pppoe'].includes(wan.proto) || !uci.get('dhcp','lan') ||
        qmis.length>1 || sim==='wan' || !/^[a-zA-Z0-9_]{1,15}$/.test(sim) ||
        (!qmis.length && uci.get('network',sim)) || (read('sim') && read('sim')!==sim))
      throw Error('Niestandardowe interfejsy. Sprawdź LAN, WAN i QMI w LuCI.');
    if (dual && !/^[A-Za-z0-9][A-Za-z0-9.-]{0,99}$/.test(apn))
      throw Error('Wpisz APN operatora, np. internet.');
    if (dual && (!zone || zone.masq!=='1' || !list(zone.network).includes('wan') ||
        zones.some(z=>z.name!=='wan' && list(z.network).includes(sim))))
      throw Error('Sprawdź strefę WAN, NAT i przypisanie interfejsu SIM.');
    const allowed = {interface:['wan',sim],member:['mr_wan','mr_sim'],policy:['mr_policy'],rule:['mr_default']};
    for (const [type,names] of Object.entries(allowed))
      if (uci.sections('mwan3',type).some(s=>!read('sim') || !names.includes(s['.name'])))
        throw Error('Własna konfiguracja mwan3. Użyj zaawansowanego panelu MultiWAN.');
    if (dual) {
      if (!qmis.length) {
        uci.add('network','interface',sim);
        write('network',sim,{proto:'qmi',device:'/dev/cdc-wdm0',pdptype:'ipv4'});
      }
      write('network',sim,{apn,metric:'20',auto:'1',defaultroute:'1'});
      write('network','wan',{metric:'10',defaultroute:'1'});
      write('firewall',zone['.name'],{network:[...new Set([...list(zone.network),sim])]});
      for (const iface of ['wan',sim])
        mwan('interface',iface,{enabled:'1',family:'ipv4',track_method:'ping',
          track_ip:['1.1.1.1','9.9.9.9'],reliability:'1',count:'1',timeout:'2',interval:'10',down:'3',up:'3'});
      mwan('member','mr_wan',{interface:'wan',metric:'1',weight:mode==='balance'?'3':'1'});
      mwan('member','mr_sim',{interface:sim,metric:mode==='balance'?'1':'2',weight:'1'});
      mwan('policy','mr_policy',{use_member:['mr_wan','mr_sim'],last_resort:'default'});
      mwan('rule','mr_default',{enabled:'1',family:'ipv4',dest_ip:'0.0.0.0/0',proto:'all',use_policy:'mr_policy'});
      write('mrsetup','main',{sim});
    } else {
      if (qmis.length) write('network',sim,{auto:'0'});
      if (read('sim')) {
        for (const id of ['mr_default','mr_policy','mr_wan','mr_sim','wan',sim])
          if (uci.get('mwan3',id)) uci.remove('mwan3',id);
      }
    }
    write('network','wan',{auto:ap?'0':'1'});
    const keys=['ignore','ra','dhcpv6','ndp'];
    if (ap && read('mode')!=='ap') {
      for (const k of keys) write('mrsetup','main',{['saved_'+k]:uci.get('dhcp','lan',k) ?? 'absent'});
      write('dhcp','lan',{ignore:'1',ra:'disabled',dhcpv6:'disabled',ndp:'disabled'});
      if (uci.get('network','wan6')) {
        write('mrsetup','main',{saved_wan6:uci.get('network','wan6','auto') ?? 'absent'});
        write('network','wan6',{auto:'0'});
      }
    } else if (!ap && read('mode')==='ap') {
      for (const k of keys) {
        const value=read('saved_'+k);
        write('dhcp','lan',{[k]:value==='absent'?null:value});
      }
      if (uci.get('network','wan6')) write('network','wan6',{auto:read('saved_wan6')==='absent'?null:read('saved_wan6')});
    }
    write('mrsetup','main',{mode});
  }
});
