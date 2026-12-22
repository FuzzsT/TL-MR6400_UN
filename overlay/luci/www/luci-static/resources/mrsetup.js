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
const isBridge = m=>['ap','wds','relay'].includes(m);
const isWireless = m=>['wds','wisp','relay'].includes(m);
const noWan = m=>isBridge(m) || m==='sim' || m==='wisp';
const changesLan = m=>isBridge(m) || m==='wisp';
const fallbackIP = gateway => gateway.startsWith('192.168.2.') ? '192.168.3.1' : '192.168.2.1';
const profilesAllowed = m=>m==='wisp' || m==='relay' || m==='wds';
function station() {
  const all=uci.sections('wireless','wifi-iface').filter(s=>s.mode==='sta' && s.device==='radio0');
  const enabled=all.filter(s=>s.disabled!=='1');
  return enabled.length===1 ? enabled[0] : all.length===1 ? all[0] :
    enabled.length===0 ? all.find(s=>s['.name']==='mr_uplink') : null;
}
const validKey = k => typeof k==='string' && (/^[\x20-\x7e]{8,63}$/.test(k) || /^[a-f0-9]{64}$/i.test(k));
const validSSID = s => typeof s==='string' && s.length>0 && !/[\x00-\x1f\x7f]/.test(s) && new TextEncoder().encode(s).length<=32;
const secureAP = p => validSSID(p.ssid) && ['psk2','psk2+ccmp','sae','sae-mixed'].includes(p.encryption) && validKey(p.key);
const localAPs = () => uci.sections('wireless','wifi-iface').filter(s=>s.mode==='ap' && s.device==='radio0' &&
  list(s.network).length===1 && list(s.network)[0]==='lan' && /^[a-zA-Z0-9_]+$/.test(s['.name']));
function localAPPlan(opt) {
  if (!opt.localAp) return null;
  const a=opt.localAp, aps=localAPs(), existing=aps.find(p=>p['.name']===a.section);
  const upstream=savedProfile(opt)?.ssid || (opt.reuse ? station()?.ssid : opt.bss?.ssid);
  if (!existing && (a.section || aps.length || uci.get('wireless','mr_local_ap')))
    throw Error('Wybierz istniejący lokalny AP LAN. Nie zmieniono sieci gościnnych.');
  if (a.change===false) {
    if (!existing || !secureAP(existing) || existing.ssid===upstream)
      throw Error('Ustaw bezpieczną nazwę i hasło lokalnej sieci, różną od sieci głównej.');
    return {section:existing['.name'],create:false,values:{disabled:'0',wmm:'1'}};
  }
  if (a.change!==true || !validSSID(a.ssid) || a.ssid===upstream || !validKey(a.key))
    throw Error('Lokalny AP: nazwa 1–32 bajty, inna niż uplink; hasło WPA2 8–63 znaki lub 64 znaki hex.');
  return {section:existing?.['.name'] || 'mr_local_ap',create:!existing,
    values:{device:'radio0',mode:'ap',network:'lan',ssid:a.ssid,key:a.key,encryption:'psk2',ieee80211w:null,disabled:'0',wmm:'1'}};
}
function savedProfile(opt) {
  return opt.profile ? uci.get('wireless','mr_saved_'+opt.profile) : null;
}
function checkLink(mode,opt,lan,zone) {
  const prev=read('mode');
  if (changesLan(mode)) {
    if (!validHost(opt.ip) || !validHost(opt.gateway) || opt.ip===opt.gateway ||
        (opt.ip.split('.').slice(0,3).join('.')===opt.gateway.split('.').slice(0,3).join('.'))!==isBridge(mode))
      throw Error(isBridge(mode)?'Podaj dwa różne adresy w tej samej sieci /24.':'Dla WISP wybierz inną podsieć /24 niż sieć główna.');
    const addresses=list(lan.ipaddr);
    if (addresses.length!==1 || !validHost(String(addresses[0]).replace(/\/24$/,'')) ||
        (lan.netmask && lan.netmask!=='255.255.255.0'))
      throw Error('Niestandardowa adresacja LAN. Użyj ustawień zaawansowanych.');
  }
  if (opt.profile && (!profilesAllowed(mode) || opt.reuse || !/^wifi[1-9][0-9]*$/.test(opt.profile))) throw Error('Nieprawidłowy profil Wi-Fi.');
  if (!isWireless(mode)) return;
  const {bss,key}=opt;
  const radio=uci.get('wireless','radio0');
  if (!radio || radio.band!=='2g' || radio.disabled==='1' ||
      uci.sections('wireless','wifi-iface').some(s=>s.mode==='sta' && s.disabled!=='1' && s['.name']!=='mr_uplink' &&
        !(profilesAllowed(mode) && opt.reuse && station()?.['.name']===s['.name'] && !isWireless(prev))) ||
      (!isWireless(prev) && uci.get('wireless','mr_uplink')))
    throw Error('Sprawdź radio0 i istniejące połączenia klienta Wi-Fi.');
  if (mode==='wisp' && (!zone || (prev!=='wisp' && uci.get('network','mrwifi'))))
    throw Error('Sprawdź NAT strefy WAN i interfejs mrwifi.');
  if (profilesAllowed(mode)) {
    const selected=savedProfile(opt);
    if (opt.profile && (!selected || selected['.type']!=='mrprofile' || selected.network!==opt.profile ||
        !selected.ssid || !selected.key || !['psk2','psk2+ccmp','sae','sae-mixed'].includes(selected.encryption)))
      throw Error('Nieprawidłowy zapisany profil Wi-Fi.');
    const ssid=selected?.ssid || (opt.reuse ? station()?.ssid : bss?.ssid);
    const matches=uci.sections('wireless','mrprofile').filter(p=>p.ssid===ssid);
    if (matches.length>1) throw Error('Niejednoznaczny zapisany profil Wi-Fi.');
    if (matches.length) {
      const p=matches[0];
      if (!/^wifi[1-9][0-9]*$/.test(p.network) || p['.name']!=='mr_saved_'+p.network ||
          uci.get('network',p.network,'proto')!=='dhcp' ||
          uci.sections('firewall','zone').some(z=>z.name!=='wan' && list(z.network).includes(p.network)))
        throw Error('Konflikt zapisanego profilu Wi-Fi z konfiguracją sieci lub firewalla.');
    }
  }
  if (opt.profile) return;
  if (opt.reuse) {
    const saved=station();
    if (!profilesAllowed(mode) || saved?.mode!=='sta' || saved.device!=='radio0' ||
        !['psk2','psk2+ccmp','sae','sae-mixed'].includes(saved.encryption) || !saved.ssid || !saved.key)
      throw Error('Brak zgodnego profilu osobistego WPA2/WPA3. Wybierz sieć ze skanu.');
    return;
  }
  if (!validSSID(bss?.ssid) || !/^([a-f0-9]{2}:){5}[a-f0-9]{2}$/i.test(bss.bssid) ||
      !Number.isInteger(+bss.channel) || +bss.channel<1 || +bss.channel>13 ||
      !bss.encryption?.wpa?.includes(2) || !bss.encryption.authentication?.includes('psk'))
    throw Error('Wybierz sieć WPA2-Personal z listy.');
  if (!validKey(key))
    throw Error('Wpisz klucz WPA2 od 8 do 63 znaków ASCII lub 64 znaki hex.');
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
    const cidr=Array.isArray(original) || String(original).endsWith('/24');
    const local=mode==='relay'?fallbackIP(opt.gateway):opt.ip;
    write('network','lan',{ipaddr:cidr?[local+'/24']:local,netmask:cidr?null:'255.255.255.0',
      gateway:isBridge(mode)&&mode!=='relay'?opt.gateway:null,dns:isBridge(mode)&&mode!=='relay'?[opt.gateway]:null});
    write('mrsetup','main',{management_ip:opt.ip,upstream_gateway:opt.gateway});
  } else if (changesLan(prev)) {
    for (const k of ['ipaddr','netmask','gateway','dns']) {
      const v=read('lan_'+k);
      write('network','lan',{[k]:v==='absent'?null:v});
    }
  }
  if (!changesLan(mode)) write('mrsetup','main',{management_ip:null,upstream_gateway:null});
  // Only move an explicitly configured standalone WAN Ethernet device.
  // Never guess switch VLAN numbering or modify a shared CPU interface.
  const allPorts=isBridge(mode) || mode==='wisp' || mode==='sim';
  const hadPorts=isBridge(prev) || prev==='wisp' || prev==='sim';
  const lanDevice=uci.get('network','lan','device');
  const wanDevice=uci.get('network','wan','device');
  if (allPorts && !read('extra_lan_port') && wanDevice && /^wan$|^eth[0-9]+[.][0-9]+$/.test(wanDevice)) {
    const bridge=uci.sections('network','device').find(d=>d.name===lanDevice && d.type==='bridge');
    const ports=list(bridge?.ports);
    if (bridge && ports.length && !ports.includes(wanDevice) &&
        !uci.sections('network','device').some(d=>d.name!==lanDevice && list(d.ports).includes(wanDevice))) {
      write('mrsetup','main',{extra_lan_port:wanDevice,extra_lan_bridge:lanDevice});
      write('network',bridge['.name'],{ports:[...ports,wanDevice]});
    }
  } else if (!allPorts && hadPorts && read('extra_lan_port')) {
    const bridge=uci.sections('network','device').find(d=>d.name===read('extra_lan_bridge') && d.type==='bridge');
    if (bridge) write('network',bridge['.name'],{ports:list(bridge.ports).filter(p=>p!==read('extra_lan_port'))});
    write('mrsetup','main',{extra_lan_port:null,extra_lan_bridge:null});
  }
  let uplink;
  const profiles=uci.sections('wireless','mrprofile');
  if (mode==='wisp') {
    const saved=savedProfile(opt) || (opt.reuse ? station() : null);
    const ssid=saved?.ssid || opt.bss.ssid;
    const existing=profiles.find(p=>p.ssid===ssid);
    if (existing) uplink=existing.network;
    else {
      let n=1;
      while (uci.get('network','wifi'+n) || uci.get('wireless','mr_saved_wifi'+n) ||
        uci.sections('firewall','zone').some(z=>list(z.network).includes('wifi'+n))) n++;
      uplink='wifi'+n;
      uci.add('network','interface',uplink);
      uci.add('wireless','mrprofile','mr_saved_'+uplink);
    }
    write('wireless','mr_saved_'+uplink,{network:uplink,ssid,key:saved?.key || opt.key,
      encryption:saved?.encryption || 'psk2',ieee80211w:saved?.ieee80211w});
    for (const p of profiles) if (p.network!==uplink) write('network',p.network,{auto:'0'});
    if (prev==='wisp' && uci.get('network','mrwifi')) uci.remove('network','mrwifi');
    write('network',uplink,{proto:'dhcp',auto:'1',peerdns:'1',defaultroute:'1',metric:'10',disabled:null});
    write('firewall',zone['.name'],{masq:'1',mtu_fix:'1',network:[...new Set([...list(zone.network).filter(n=>n!=='mrwifi'),uplink])]});
    if (!uci.sections('firewall','forwarding').some(f=>f.src==='lan' && f.dest==='wan' && f.enabled!=='0')) {
      if (!uci.get('firewall','mr_wisp_forward')) uci.add('firewall','forwarding','mr_wisp_forward');
      write('firewall','mr_wisp_forward',{src:'lan',dest:'wan',enabled:'1'});
    }
  } else if (prev==='wisp') {
    for (const p of profiles) write('network',p.network,{auto:'0'});
    if (uci.get('network','mrwifi')) uci.remove('network','mrwifi');
    if (uci.get('firewall','mr_wisp_forward')) uci.remove('firewall','mr_wisp_forward');
    if (zone) write('firewall',zone['.name'],{network:list(zone.network).filter(n=>n!=='mrwifi' && !profiles.some(p=>p.network===n))});
  }
  // Relay has its own static IPv4 uplink and isolated fallback LAN.
  const lanZone=uci.sections('firewall','zone').find(z=>z.name==='lan');
  if (mode==='relay') {
    for (const id of ['mr_relay_wan','mr_relay']) if (!uci.get('network',id)) uci.add('network','interface',id);
    write('network','mr_relay_wan',{proto:'static',ipaddr:opt.ip,netmask:'255.255.255.0',gateway:opt.gateway,dns:[opt.gateway],auto:'1'});
    write('network','mr_relay',{proto:'relay',network:['lan','mr_relay_wan'],ipaddr:opt.ip,forward_bcast:'1',forward_dhcp:'1'});
    write('firewall',lanZone['.name'],{network:[...new Set([...list(lanZone.network),'mr_relay_wan','mr_relay'])]});
  } else if (prev==='relay') {
    for (const id of ['mr_relay_wan','mr_relay']) if (uci.get('network',id)) uci.remove('network',id);
    write('firewall',lanZone['.name'],{network:list(lanZone.network).filter(n=>!['mr_relay_wan','mr_relay'].includes(n))});
  }
  if (isWireless(mode)) {
    const imported=opt.reuse && !isWireless(prev) ? station() : null;
    if (imported) write('wireless',imported['.name'],{disabled:'1'});
    if (!isWireless(prev)) {
      write('mrsetup','main',{channel:uci.get('wireless','radio0','channel') || 'auto'});
      uci.add('wireless','wifi-iface','mr_uplink');
    }
    write('wireless','radio0',{channel:'auto'});
    write('wireless','mr_uplink',{device:'radio0',mode:'sta',network:mode==='wds'?'lan':mode==='relay'?'mr_relay_wan':uplink,
      wds:mode==='wds'?'1':null,disabled:'0',powersave:'0',
      ...(opt.profile?{ssid:savedProfile(opt).ssid,key:savedProfile(opt).key,encryption:savedProfile(opt).encryption,ieee80211w:savedProfile(opt).ieee80211w,bssid:null}:imported?{ssid:imported.ssid,key:imported.key,encryption:imported.encryption,ieee80211w:imported.ieee80211w}:opt.reuse?{}:{ssid:opt.bss.ssid,bssid:opt.lock?opt.bss.bssid:null,encryption:'psk2',key:opt.key})});
  } else if (isWireless(prev)) {
    uci.remove('wireless','mr_uplink');
    write('wireless','radio0',{channel:read('channel') || 'auto'});
  }
  if (uci.get('network','wan6')) {
    if (noWan(mode) && !noWan(prev)) {
      write('mrsetup','main',{saved_wan6:uci.get('network','wan6','auto') ?? 'absent'});
      write('network','wan6',{auto:'0'});
    } else if (!noWan(mode) && noWan(prev))
      write('network','wan6',{auto:read('saved_wan6')==='absent'?null:read('saved_wan6')});
  }
}

return baseclass.extend({
  station,
  localAPs() { return localAPs().map(p=>({section:p['.name'],ssid:p.ssid || '',secure:secureAP(p)})); },
  failoverCandidates(active) {
    if (read('mode')!=='wisp') return [];
    const zones=uci.sections('firewall','zone');
    if (zones.filter(z=>z.name==='wan').length!==1) return [];
    const profiles=uci.sections('wireless','mrprofile');
    const rank=p=>/^[1-9][0-9]{0,2}$/.test(p.priority || '') ? Number(p.priority) : 100;
    return profiles.filter(p=>p.network!==active && /^wifi[1-9][0-9]*$/.test(p.network) &&
      p['.name']==='mr_saved_'+p.network && p.ssid && p.key &&
      ['psk2','psk2+ccmp','sae','sae-mixed'].includes(p.encryption) &&
      profiles.filter(q=>q.ssid===p.ssid).length===1 &&
      uci.get('network',p.network,'proto')==='dhcp' &&
      !zones.some(z=>z.name!=='wan' && list(z.network).includes(p.network)))
      .sort((a,b)=>rank(a)-rank(b) || Number(a.network.slice(4))-Number(b.network.slice(4)))
      .map(p=>p.network);
  },
  priority(id,value) {
    if (!/^wifi[1-9][0-9]*$/.test(id) || !Number.isInteger(value) || value<1 || value>999)
      throw Error('Nieprawidłowy priorytet Wi-Fi (1–999).');
    const p=savedProfile({profile:id});
    if (!p || p['.type']!=='mrprofile' || p.network!==id || uci.get('network',id,'proto')!=='dhcp')
      throw Error('Nieznany profil Wi-Fi.');
    write('wireless','mr_saved_'+id,{priority:String(value)});
  },
  stability(width20=false) {
    const radio=uci.get('wireless','radio0'), sta=station();
    const managed=sta?.['.name']==='mr_uplink' && isWireless(read('mode'));
    const aps=localAPs().filter(p=>p.disabled!=='1' && secureAP(p));
    if (radio?.band!=='2g' || (!managed && !aps.length) || typeof width20!=='boolean')
      throw Error('Brak zgodnej sieci Wi-Fi 2,4 GHz.');
    // Preserve user-selected channel, credentials, legacy and guest configurations.
    if (width20 && !['HT20','HT40','HT40+','HT40-'].includes(radio.htmode))
      throw Error('HT20 tylko dla istniejącego trybu 802.11n.');
    if (managed)
      write('wireless',sta['.name'],{powersave:'0'});
    for (const a of aps) write('wireless',a['.name'],{wmm:'1'});
    if (width20) write('wireless','radio0',{htmode:'HT20'});
  },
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
    if (!['router','ap','backup','balance','sim','wds','wisp','relay'].includes(mode) || !lan || lan.proto!=='static' ||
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
    const plan=isWireless(mode) ? localAPPlan(opt) : null;
    if (isBridge(mode) || read('mode')==='relay') {
      const lans=zones.filter(z=>z.name==='lan'), lz=lans[0];
      const names=['mr_relay_wan','mr_relay'];
      if (lans.length!==1 || !list(lz.network).includes('lan') || lz.enabled==='0' ||
          zones.some(z=>z.name!=='lan' && list(z.network).some(n=>n==='lan'||names.includes(n))) ||
          (lz.input && lz.input!=='ACCEPT') || (mode==='relay' && lz.forward!=='ACCEPT') ||
          (mode==='relay' && lz.masq==='1') ||
          (read('mode')!=='relay' && names.some(n=>uci.get('network',n)||list(lz.network).includes(n))) ||
          (read('mode')==='relay' && (uci.get('network','mr_relay','proto')!=='relay'||uci.get('network','mr_relay_wan','proto')!=='static')))
        throw Error('Sprawdź strefę LAN: input ACCEPT, dla Relay również forward ACCEPT, bez NAT i konfliktów interfejsów. Nie zmieniono własnych reguł.');
    }
    if (mode==='wisp') {
      const lans=zones.filter(z=>z.name==='lan');
      if (zones.filter(z=>z.name==='wan').length!==1 || (plan && (list(zone?.masq_src).length || list(zone?.masq_dest).length)) || (plan && (lans.length!==1 || !list(lans[0].network).includes('lan'))) ||
          zones.some(z=>z.name!=='lan' && list(z.network).includes('lan')) ||
          uci.get('firewall','mr_wisp_forward') && !uci.sections('firewall','forwarding').some(f=>f['.name']==='mr_wisp_forward' && f.src==='lan' && f.dest==='wan'))
        throw Error('Konflikt stref LAN/WAN lub reguły przekazywania. Sprawdź firewall w LuCI.');
    }
    configureLink(mode,opt,zone);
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
    if (isWireless(mode) || mode==='sim' || mode==='ap') {
      if (!ap) write('dhcp','lan',{ignore:'0'});
      // Enable only a single saved, secured LAN AP; leave guest and open networks alone.
      const aps=uci.sections('wireless','wifi-iface').filter(s=>s.mode==='ap' &&
        s.device==='radio0' && list(s.network).length===1 && list(s.network)[0]==='lan');
      const local=aps.length===1 ? aps[0] : null;
      if (plan) {
        if (plan.create) uci.add('wireless','wifi-iface',plan.section);
        write('wireless',plan.section,plan.values);
        write('wireless','radio0',{disabled:'0'});
        if (mode==='wisp') write('mrsetup','main',{wisp_ap:plan.section});
      } else if (local && secureAP(local)) {
        write('wireless',local['.name'],{disabled:'0',wmm:'1'});
        write('wireless','radio0',{disabled:'0'});
        if (mode==='wisp') write('mrsetup','main',{wisp_ap:local['.name']});
      } else if (mode==='wisp') write('mrsetup','main',{wisp_ap:null});
    }
    if (mode!=='wisp') write('mrsetup','main',{wisp_ap:null});
    write('mrsetup','main',{mode});
  }
});
