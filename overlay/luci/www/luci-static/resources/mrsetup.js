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

function validHost(ip) {
  const parts=String(ip).split('.');
  return parts.length===4 && parts.every(p=>/^(0|[1-9]\d{0,2})$/.test(p) && +p<=255) &&
    +parts[0]>0 && +parts[0]<224 && +parts[0]!==127 && +parts[3]>0 && +parts[3]<255;
}
const isBridge = m=>['ap','wds'].includes(m);
const isWireless = m=>['wds','wisp'].includes(m);
const noWan = m=>isBridge(m) || m==='sim' || m==='wisp';
const changesLan = m=>isBridge(m) || m==='wisp';
function station() {
  const all=uci.sections('wireless','wifi-iface').filter(s=>s.mode==='sta' && s.device==='radio0');
  const enabled=all.filter(s=>s.disabled!=='1');
  return enabled.length===1 ? enabled[0] : all.length===1 ? all[0] :
    enabled.length===0 ? all.find(s=>s['.name']==='mr_uplink') : null;
}
function checkLink(mode,opt,lan,zone) {
  const prev=read('mode');
  if (changesLan(mode)) {
    if (!validHost(opt.ip) || !validHost(opt.gateway) || opt.ip===opt.gateway ||
        (opt.ip.split('.').slice(0,3).join('.')===opt.gateway.split('.').slice(0,3).join('.'))!==isBridge(mode))
      throw Error(isBridge(mode)?'Podaj dwa różne adresy w tej samej sieci /24.':'Dla WISP wybierz inną podsieć /24 niż sieć główna.');
    const addresses=list(lan.ipaddr).filter(ip=>!(isBridge(prev) && read('rescue')==='1' && ip==='169.254.64.1/16'));
    if (opt.rescue && isBridge(mode) && opt.ip.startsWith('169.254.'))
      throw Error('Wybierz adres zarządzania spoza puli awaryjnej 169.254.0.0/16.');
    if (addresses.length!==1 || !validHost(String(addresses[0]).replace(/\/24$/,'')) ||
        (lan.netmask && lan.netmask!=='255.255.255.0'))
      throw Error('Niestandardowa adresacja LAN. Użyj ustawień zaawansowanych.');
  }
  if (!isWireless(mode)) return;
  const {bss,key}=opt;
  const radio=uci.get('wireless','radio0');
  if (!radio || radio.band!=='2g' || radio.disabled==='1' ||
      uci.sections('wireless','wifi-iface').some(s=>s.mode==='sta' && s.disabled!=='1' && s['.name']!=='mr_uplink' &&
        !(mode==='wisp' && opt.reuse && station()?.['.name']===s['.name'] && !isWireless(prev))) ||
      (!isWireless(prev) && uci.get('wireless','mr_uplink')))
    throw Error('Sprawdź radio0 i istniejące połączenia klienta Wi-Fi.');
  if (mode==='wisp' && (!zone || (prev!=='wisp' && uci.get('network','mrwifi'))))
    throw Error('Sprawdź strefę WAN i interfejs mrwifi.');
  if (opt.reuse) {
    const saved=station();
    if (mode!=='wisp' || saved?.mode!=='sta' || saved.device!=='radio0' ||
        !['psk2','psk2+ccmp','sae','sae-mixed'].includes(saved.encryption) || !saved.ssid || !saved.key)
      throw Error('Brak zgodnego profilu osobistego WPA2/WPA3. Wybierz sieć ze skanu.');
    return;
  }
  if (!bss?.ssid || !/^([a-f0-9]{2}:){5}[a-f0-9]{2}$/i.test(bss.bssid) ||
      !Number.isInteger(+bss.channel) || +bss.channel<1 || +bss.channel>13 ||
      !bss.encryption?.wpa?.includes(2) || !bss.encryption.authentication?.includes('psk'))
    throw Error('Wybierz sieć WPA2-Personal z listy.');
  if (typeof key!=='string' || !/^[\x20-\x7e]{8,63}$/.test(key))
    throw Error('Wpisz klucz WPA2 od 8 do 63 znaków ASCII.');
}
function configureLink(mode,opt,zone) {
  const prev=read('mode');
  if (changesLan(mode)) {
    if (!changesLan(prev)) {
      for (const k of ['ipaddr','netmask','gateway','dns'])
        write('mrsetup','main',{['lan_'+k]:uci.get('network','lan',k) ?? 'absent'});
    }
    // Snapshot config_generate uses list ipaddr with a CIDR prefix.
    const original=uci.get('network','lan','ipaddr');
    const rescue=isBridge(mode) && opt.rescue;
    const cidr=rescue || Array.isArray(original) || String(original).endsWith('/24');
    const addresses=[opt.ip+'/24'];
    if (rescue) addresses.push('169.254.64.1/16');
    write('network','lan',{ipaddr:cidr?addresses:opt.ip,netmask:cidr?null:'255.255.255.0',
      gateway:isBridge(mode)?opt.gateway:null,dns:isBridge(mode)?[opt.gateway]:null});
  } else if (changesLan(prev)) {
    for (const k of ['ipaddr','netmask','gateway','dns']) {
      const v=read('lan_'+k);
      write('network','lan',{[k]:v==='absent'?null:v});
    }
  }
  if (mode==='wisp') {
    if (!uci.get('network','mrwifi')) uci.add('network','interface','mrwifi');
    write('network','mrwifi',{proto:'dhcp',auto:'1',peerdns:'1',defaultroute:'1',metric:'10',disabled:null});
    write('firewall',zone['.name'],{masq:'1',mtu_fix:'1',network:[...new Set([...list(zone.network),'mrwifi'])]});
    if (!uci.sections('firewall','forwarding').some(f=>f.src==='lan' && f.dest==='wan' && f.enabled!=='0')) {
      if (!uci.get('firewall','mr_wisp_forward')) uci.add('firewall','forwarding','mr_wisp_forward');
      write('firewall','mr_wisp_forward',{src:'lan',dest:'wan',enabled:'1'});
    }
  } else if (prev==='wisp') {
    uci.remove('network','mrwifi');
    if (uci.get('firewall','mr_wisp_forward')) uci.remove('firewall','mr_wisp_forward');
    if (zone) write('firewall',zone['.name'],{network:list(zone.network).filter(n=>n!=='mrwifi')});
  }
  if (isWireless(mode)) {
    const imported=opt.reuse && !isWireless(prev) ? station() : null;
    if (imported) write('wireless',imported['.name'],{disabled:'1'});
    if (!isWireless(prev)) {
      write('mrsetup','main',{channel:uci.get('wireless','radio0','channel') || 'auto'});
      uci.add('wireless','wifi-iface','mr_uplink');
    }
    write('wireless','radio0',{channel:'auto'});
    write('wireless','mr_uplink',{device:'radio0',mode:'sta',network:mode==='wds'?'lan':'mrwifi',
      wds:mode==='wds'?'1':null,disabled:'0',
      ...(imported?{ssid:imported.ssid,key:imported.key,encryption:imported.encryption,ieee80211w:imported.ieee80211w}:opt.reuse?{}:{ssid:opt.bss.ssid,bssid:opt.lock?opt.bss.bssid:null,encryption:'psk2',key:opt.key})});
  } else if (isWireless(prev)) {
    uci.remove('wireless','mr_uplink');
    write('wireless','radio0',{channel:read('channel') || 'auto'});
  }
  if (uci.get('network','wan6')) {
    if (noWan(mode)) {
      if (!noWan(prev)) write('mrsetup','main',{saved_wan6:uci.get('network','wan6','auto') ?? 'absent'});
      write('network','wan6',{auto:'0'});
    } else if (!noWan(mode) && noWan(prev))
      write('network','wan6',{auto:read('saved_wan6')==='absent'?null:read('saved_wan6')});
  }
}

return baseclass.extend({
  station,
  recover(action) {
    const radio=uci.get('wireless','radio0');
    const sta=station();
    if (radio?.band!=='2g' || !['enable','auto','pause','resume'].includes(action))
      throw Error('Sprawdź konfigurację radia 2,4 GHz.');
    if (action!=='enable') {
      if (sta?.mode!=='sta' || sta.device!=='radio0')
        throw Error('Wybierz jednego klienta w Network → Wireless.');
      write('wireless',sta['.name'],{disabled:action==='pause'?'1':'0'});
      if (action==='auto') write('wireless',sta['.name'],{bssid:null});
      write('wireless','radio0',{channel:'auto'});
    }
    write('wireless','radio0',{disabled:'0'});
  },

  apn(value,pdp) {
    if (!/^[A-Za-z0-9][A-Za-z0-9.-]{0,99}$/.test(value) || !['ipv4','ipv6','ipv4v6'].includes(pdp))
      throw Error('Sprawdź APN operatora oraz typ połączenia.');
    const sims=uci.sections('network','interface').filter(s=>s.proto==='qmi');
    if (sims.length>1 || (!sims.length && uci.get('network','lte')))
      throw Error('Wybierz właściwy interfejs QMI w ustawieniach zaawansowanych.');
    const id=sims[0]?.['.name'] || 'lte';
    if (!sims.length) {
      uci.add('network','interface',id);
      write('network',id,{proto:'qmi',device:'/dev/cdc-wdm0',auto:'0'});
    }
    write('network',id,{apn:value,pdptype:pdp});
  },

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

  mode(mode,apn,opt={}) {
    const dual = mode==='backup' || mode==='balance', ap = isBridge(mode), useSim = dual || mode==='sim';
    const lan = uci.get('network','lan'), wan = uci.get('network','wan');
    const qmis = uci.sections('network','interface').filter(s=>s.proto==='qmi');
    const sim = qmis[0]?.['.name'] || 'lte';
    const zones = uci.sections('firewall','zone');
    const zone = zones.find(z=>z.name==='wan');
    if (!['router','ap','backup','balance','sim','wds','wisp'].includes(mode) || !lan || lan.proto!=='static' ||
        !wan || !['dhcp','static','pppoe'].includes(wan.proto) || !uci.get('dhcp','lan') ||
        qmis.length>1 || sim==='wan' || !/^[a-zA-Z0-9_]{1,15}$/.test(sim) ||
        (!qmis.length && uci.get('network',sim)) || (read('sim') && read('sim')!==sim))
      throw Error('Niestandardowe interfejsy. Sprawdź LAN, WAN i QMI w LuCI.');
    if (useSim && !/^[A-Za-z0-9][A-Za-z0-9.-]{0,99}$/.test(apn))
      throw Error('Wpisz APN operatora, np. internet.');
    if (useSim && (!zone || zone.masq!=='1' || !list(zone.network).includes('wan') ||
        zones.some(z=>z.name!=='wan' && list(z.network).includes(sim))))
      throw Error('Sprawdź strefę WAN, NAT i przypisanie interfejsu SIM.');
    const allowed = {interface:['wan',sim],member:['mr_wan','mr_sim'],policy:['mr_policy'],rule:['mr_default']};
    for (const [type,names] of Object.entries(allowed))
      if (uci.sections('mwan3',type).some(s=>!read('sim') || !names.includes(s['.name'])))
        throw Error('Własna konfiguracja mwan3. Użyj zaawansowanego panelu MultiWAN.');
    if (mode==='wisp' && (sim==='mrwifi' || zones.some(z=>z.name!=='wan' && list(z.network).includes('mrwifi'))))
      throw Error('Interfejs mrwifi jest już używany poza strefą WAN.');
    checkLink(mode,opt,lan,zone);
    configureLink(mode,opt,zone);
    // Restore WMM for enabled LAN-only APs; leave guest networks and radio settings intact.
    if (mode==='ap') {
      for (const s of uci.sections('wireless','wifi-iface'))
        if (s.mode==='ap' && s.disabled!=='1' && list(s.network).length===1 && list(s.network)[0]==='lan' && s.wmm==='0')
          write('wireless',s['.name'],{wmm:'1'});
    }
    if (useSim) {
      if (!qmis.length) {
        uci.add('network','interface',sim);
        write('network',sim,{proto:'qmi',device:'/dev/cdc-wdm0',pdptype:'ipv4'});
      }
      write('network',sim,{apn,metric:'20',auto:'1',defaultroute:'1'});
      if (dual) write('network','wan',{metric:'10',defaultroute:'1'});
      write('firewall',zone['.name'],{mtu_fix:'1',network:[...new Set([...list(uci.get('firewall',zone['.name'],'network')),sim])]});
    }
    if (dual) {
      for (const iface of ['wan',sim])
        mwan('interface',iface,{enabled:'1',family:'ipv4',track_method:'ping',
          track_ip:['1.1.1.1','9.9.9.9'],reliability:'1',count:'1',timeout:'2',interval:'10',down:'3',up:'3'});
      mwan('member','mr_wan',{interface:'wan',metric:'1',weight:mode==='balance'?'3':'1'});
      mwan('member','mr_sim',{interface:sim,metric:mode==='balance'?'1':'2',weight:'1'});
      mwan('policy','mr_policy',{use_member:['mr_wan','mr_sim'],last_resort:'default'});
      mwan('rule','mr_default',{enabled:'1',family:'ipv4',dest_ip:'0.0.0.0/0',proto:'all',use_policy:'mr_policy'});
      write('mrsetup','main',{sim});
    } else {
      if (!useSim && qmis.length) write('network',sim,{auto:'0'});
      if (read('sim')) {
        for (const id of ['mr_default','mr_policy','mr_wan','mr_sim','wan',sim])
          if (uci.get('mwan3',id)) uci.remove('mwan3',id);
      }
    }
    write('network','wan',{auto:noWan(mode)?'0':'1'});
    const keys=['ignore','ra','dhcpv6','ndp'];
    if (ap) {
      if (!isBridge(read('mode'))) for (const k of keys) write('mrsetup','main',{['saved_'+k]:uci.get('dhcp','lan',k) ?? 'absent'});
      write('dhcp','lan',{ignore:'1',ra:'disabled',dhcpv6:'disabled',ndp:'disabled'});
    } else if (!ap && isBridge(read('mode'))) {
      for (const k of keys) {
        const value=read('saved_'+k);
        write('dhcp','lan',{[k]:value==='absent'?null:value});
      }
    }
    if (mode==='wisp') write('dhcp','lan',{ignore:'0'});
    write('mrsetup','main',{mode,rescue:ap && opt.rescue?'1':null});
  }
});
