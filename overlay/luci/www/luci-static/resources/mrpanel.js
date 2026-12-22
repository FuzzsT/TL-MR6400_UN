'use strict';
'require baseclass';
'require network';
'require rpc';
'require request';
'require uci';
'require ui';
'require mrsetup';

const methods = {};
for (const [method, params] of Object.entries({
  carrier: [], signal: [], sent: [], clearSent: [], euicc: [], probe: [], reconnect: [], dnsLocal: [], dnsPublic: [], inbox: ['store'], message: ['store','id'], send: ['number','body']
})) methods[method] = rpc.declare({ object: 'mr6400', method, params, reject: true });

async function callRouter(method, ...args) {
  const result = await methods[method](...args);
  if (result.error) throw new Error({
    station: 'Brak aktywnego klienta. Sprawdź Network → Wireless.',
    retry: 'Klient nie jest gotowy. Sprawdź hasło i zasięg.',
    busy: 'Modem jest zajęty. Spróbuj za chwilę.',
    modem: 'Sprawdź, czy router wykrył jeden modem QMI.',
    invalid: 'Sprawdź numer i treść wiadomości.',
    password: 'Najpierw ustaw hasło administratora w OpenWrt.',
    qmi: 'Modem nie odpowiedział. Sprawdź SIM i obsługę tej funkcji.'
  }[result.error] || 'Brak potwierdzenia z modemu.');
  if (result.data == null) return result;
  const data = JSON.parse(result.data);
  if (!data || typeof data !== 'object') throw new Error('Nieobsługiwana odpowiedź modemu.');
  return data;
}

function node(tag, value, cls) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (value != null) el.textContent = String(value);
  return el;
}
function link(title, path) {
  const a = node('a',title);
  a.href = L.url('admin', ...path.split('/'));
  return a;
}
function button(title, fn) {
  const b = node('button',title);
  b.type = 'button';
  b.onclick = async () => {
    b.disabled = true;
    try { await fn(); }
    finally { b.disabled = false; }
  };
  return b;
}
function row(name, value) {
  const r = node('div',null,'mrrow');
  r.append(node('span',name),node('strong',value ?? '—'));
  return r;
}
function card(title, ...children) {
  const el = node('section');
  el.append(node('h3',title), ...children);
  return el;
}
function grid(...items) {
  const el = node('div',null,'mrgrid');
  el.append(...items);
  return el;
}
function traffic(net) {
  const d = net.getL3Device();
  const mib = n => Number.isFinite(n) ? (n/1048576).toFixed(2)+' MiB' : '—';
  return card(net.getName()+' • '+net.getProtocol().toUpperCase(),
    row('Stan',net.isUp() ? 'Aktywne' : 'Rozłączone'),
    row('Adres IP', net.getIPAddr() || net.getIP6Addrs()?.[0]),
    row('Czas pracy',Math.floor(net.getUptime()/60)+' min'),
    row('Pobrano',mib(d?.getRXBytes())),row('Wysłano',mib(d?.getTXBytes())));
}
function simplify(text) {
  return text.replace(/ł/g,'l').replace(/Ł/g,'L').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim();
}

function carrierLabel(c) {
  const code = c.plmn_mcc != null && c.plmn_mnc != null ?
    c.plmn_mcc+'-'+String(c.plmn_mnc).padStart(2,'0') : '';
  if (code==='260-01') return 'Plus / Polkomtel (260-01)';
  const label = c.plmn_description || '';
  return label && !/[\x00-\x1f\x7f\ufffd]/.test(label) ? label : code || '—';
}

const scanInterface = rpc.declare({
  object:'iwinfo',method:'scan',params:['device'],expect:{results:[]},nobatch:true,reject:true
});
let scanning;
async function scanWifi(progress) {
  if (scanning) return scanning;
  scanning=(async()=>{
    let completed=false;
    for (let attempt=0;attempt<3;attempt++) {
      progress.textContent='Szukam sieci 2,4 GHz • próba '+(attempt+1)+' z 3';
      if (attempt) {
        await new Promise(resolve=>setTimeout(resolve,1500));
        await network.flushCache();
      }
      try {
        const radio=(await network.getWifiDevices()).find(r=>r.getName()==='radio0');
        if (!radio) continue;
        let result;
        if (attempt===1) {
          const nets=await radio.getWifiNetworks();
          const active=nets.find(n=>n.getMode()==='sta' && n.getIfname()) || nets.find(n=>n.isUp());
          result=active ? await scanInterface(active.getIfname()) : await radio.getScanList();
        } else result=await radio.getScanList();
        const visible=result.filter(b=>b.ssid && b.bssid);
        completed=true;
        if (visible.length) return visible.sort((a,b)=>b.signal-a.signal);
      } catch(e) { if (attempt===2 && !completed) throw e; }
    }
    throw Error(completed?'Brak widocznych sieci 2,4 GHz. W zakładce Wi-Fi sprawdź radio i wstrzymaj połączenie z głównym routerem na czas skanu.':'Radio nie jest gotowe. Sprawdź ustawienia Wi-Fi przez LAN.');
  })();
  try { return await scanning; } finally { scanning=null; }
}

async function loadConfigs(names) {
  await Promise.all(names.map(async name=>{
    try { await uci.load([name]); }
    catch(e) { throw Error('Nie można odczytać konfiguracji '+name+'. Zaloguj się ponownie jako administrator. '+e.message); }
  }));
}
async function wifiPage(show) {
  await loadConfigs(['wireless','network']);
  const conf=uci.get('wireless','radio0') || {};
  const uplink=mrsetup.station();
  const managed=uplink?.mode==='sta';
  const detail=node('div'), nearby=node('div'), note=node('p');
  const info=card('Wi-Fi 2,4 GHz',detail,button('Odśwież stan',()=>show('Wi-Fi')));
  const scan=button('Skanuj sieci',async()=>{
    const progress=node('p');
    nearby.replaceChildren(progress);
    try {
      const results=await scanWifi(progress);
      progress.textContent='Widoczne sieci • '+results.length;
      for (const b of results) nearby.append(row(b.ssid,b.signal+' dBm · kanał '+b.channel));
    } catch(e) { progress.textContent=e.message; }
  });
  const recovery=card('Odzyskaj połączenie',node('p','Użyj kabla LAN. Po zastosowaniu zmian Wi-Fi może się na chwilę rozłączyć.'));
  function action(label,mode) {
    return button(label,async()=>{
      try {
        if (Object.keys(await uci.changes()).length) throw Error('Najpierw zatwierdź lub wycofaj oczekujące zmiany.');
        mrsetup.recover(mode);
        await uci.save();
        await ui.changes.init();
        note.textContent='W podglądzie wybierz Zapisz i zastosuj. Potem odśwież stan.';
        ui.changes.displayChanges();
      } catch(e) { note.textContent=e.message; }
    });
  }
  const mapping=card('Interfejsy Wi-Fi');
  for (const iface of uci.sections('wireless','wifi-iface').filter(i=>i.device==='radio0')) {
    const id=Array.isArray(iface.network)?iface.network[0]:iface.network;
    const proto=id && uci.get('network',id,'proto');
    mapping.append(row((iface.mode==='sta'?'Klient • ':'AP • ')+(iface.ssid || '—'),
      (id || 'Brak przypisania')+(proto?' • '+proto:' • brak interfejsu')+(iface.disabled==='1'?' • wyłączony':'')));
    if (iface.mode==='ap' && iface.disabled!=='1' && (!iface.encryption || iface.encryption==='none'))
      mapping.append(node('p','Sieć lokalna jest otwarta. Ustaw szyfrowanie WPA2 i hasło w Wireless.'));
  }
  mapping.append(link('Interfaces ↗','network/network'),node('br'),link('Wireless ↗','network/wireless'));
  if (managed) {
    recovery.append(button('Połącz ponownie',async()=>{
      note.textContent='Sprawdzam klienta…';
      try {
        const r=await callRouter('reconnect');
        note.textContent=r.connected?'Klient jest już połączony. Sprawdź adres IP i bramę.':'Zlecono ponowne połączenie. Odśwież stan po kilkunastu sekundach.';
      } catch(e) { note.textContent=e.message; }
    }));
    recovery.append(row('Zapisana sieć',uplink.ssid),row('Blokada BSSID',uplink.bssid || 'Brak'),
      node('p','Automatyczny wybór zachowuje nazwę i hasło. Pozwala połączyć się z innym punktem tej sieci po zmianie kanału.'),
      action('Wybieraj kanał i punkt automatycznie','auto'),
      node('p','Gdy skan dalej jest pusty, wstrzymaj klienta Wi-Fi, zastosuj zmiany i ponów skan. Internet z Wi-Fi będzie wtedy niedostępny.'),
      uplink.disabled==='1'?action('Wznów połączenie','resume'):action('Wstrzymaj klienta Wi-Fi','pause'));
  }
  if (conf.disabled==='1') recovery.append(action('Włącz radio','enable'));
  recovery.append(note,link('Sieci i skanowanie ↗','network/wireless'));
  try {
    await network.flushCache();
    const radio=(await network.getWifiDevices()).find(r=>r.getName()==='radio0');
    const up=radio?.isUp();
    detail.append(node('strong',conf.disabled==='1'?'Radio wyłączone':up?'Radio aktywne':'Radio niedostępne',up?'mrGood':'mrWait'),
      row('Ustawiony kanał',conf.channel==='auto'?'Automatyczny':conf.channel));
    if (radio) for (const n of await radio.getWifiNetworks()) {
      if (n.getMode()==='sta') {
        const bssid=n.getActiveBSSID();
        const connected=n.isUp() && n.getSignal()<0 && bssid && bssid!=='00:00:00:00:00:00';
        detail.append(row('Połączenie z routerem',connected?n.getActiveSSID():'Brak połączenia'));
        if (connected) detail.append(row('Sygnał',n.getSignal()+' dBm'),row('Kanał',n.getChannel()));
      } else if (n.getMode()==='ap') detail.append(row('Sieć lokalna',n.isUp()?n.getActiveSSID():'Nieaktywna'));
    }
  } catch(e) { detail.append(node('p','Nie można odczytać stanu radia. '+e.message)); }
  return grid(info,mapping,card('Sieci w pobliżu',scan,link('Konfiguruj połączenie ↗','status/mrsetup'),nearby),recovery);
}

function lanHost() {
  const value=uci.get('network','lan','ipaddr');
  return String(Array.isArray(value)?value[0]:value || '').split('/')[0];
}

function panelAddress(ip) {
  if (!/^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.|169\.254\.)/.test(ip) ||
      !/^\d{1,3}(\.\d{1,3}){3}$/.test(ip) || ip.split('.').some(x=>Number(x)>255)) return null;
  const url=new URL(L.url('admin','status','easy'),window.location.href);
  if (!['http:','https:'].includes(url.protocol)) return null;
  url.hostname=ip;
  return url;
}

let stopHandoff=()=>{};
function followAddress(ip,rescue) {
  stopHandoff();
  const target=panelAddress(ip);
  if (!target || target.hostname===window.location.hostname) return;
  // LuCI starts its rollback timer only after a checked apply. Never forward a session or token.
  let applied=false;
  const observe=response=>{
    if (response.status===200 && response.url &&
        new URL(response.url,window.location.href).pathname===L.url('admin','uci','apply_rollback')) applied=true;
  };
  request.addInterceptor(observe);
  let deadline=Date.now()+300000, started=false, stopped=false, timer;
  function cancel() {
    if (stopped) return;
    stopped=true;
    request.removeInterceptor(observe);
    clearTimeout(timer);
    document.removeEventListener('uci-reverted',cancel);
    window.removeEventListener('pagehide',cancel);
  }
  stopHandoff=cancel;
  document.addEventListener('uci-reverted',cancel);
  window.addEventListener('pagehide',cancel);
  function poll() {
    if (stopped || Date.now()>deadline) return cancel();
    if (!started) {
      if (applied) {
        started=true;
        deadline=Date.now()+1000*(L.env.apply_rollback || 90);
        const banner=node('aside',null,'mrMove');
        banner.setAttribute('role','status');
        const a=node('a','Otwórz '+ip);
        a.href=target.href;
        banner.append(node('strong','Szukam panelu pod nowym adresem… '),a);
        if (rescue) banner.append(node('div','Bez DHCP podłącz LAN i ustaw na komputerze 169.254.64.2 / 255.255.0.0.'));
        document.body.append(banner);
        const clean=cancel;
        banner.addEventListener('click',()=>clean());
        setTimeout(()=>banner.remove(),1000*(L.env.apply_rollback || 90));
      }
    } else {
      for (const url of [target,...(rescue && Date.now()>deadline-1000*((L.env.apply_rollback||90)-12)?[panelAddress('169.254.64.1')]:[])]) {
        const image=new Image();
        image.referrerPolicy='no-referrer';
        image.onload=()=>{
          if (!stopped && Date.now()<deadline && image.naturalWidth===64 && image.naturalHeight===7) {
            cancel();
            window.location.replace(url.href);
          }
        };
        image.src=url.origin+'/mr6400-online.svg?t='+Date.now();
      }
    }
    timer=setTimeout(poll,started?1800:350);
  }
  poll();
}

function apnSettings() {
  const net=uci.sections('network','interface').find(s=>s.proto==='qmi');
  const label=node('label','APN operatora'), value=node('input'), type=node('select');
  value.placeholder='np. internet';
  value.value=net?.apn || '';
  value.maxLength=100;
  value.autocomplete='off';
  label.append(value);
  type.setAttribute('aria-label','Typ połączenia LTE');
  for (const [k,v] of [['ipv4','IPv4'],['ipv4v6','IPv4 + IPv6'],['ipv6','IPv6']]) type.add(new Option(v,k));
  type.value=net?.pdptype || 'ipv4';
  const status=node('p',net?'Zmiana może na chwilę przerwać połączenie LTE.':'Nowy profil pozostanie wyłączony do wyboru trybu SIM w Setup.');
  const save=button('Zapisz APN',async()=>{
    try {
      if (Object.keys(await uci.changes()).length) throw Error('Najpierw zatwierdź lub wycofaj oczekujące zmiany.');
      mrsetup.apn(value.value.trim(),type.value);
      await uci.save();
      await ui.changes.init();
      status.textContent='Sprawdź i zatwierdź zmiany w LuCI.';
      ui.changes.displayChanges();
    } catch(e) { status.textContent=e.message; }
  });
  return card('Internet mobilny',label,type,status,save,node('br'),link('PIN i uwierzytelnianie ↗','network/network'));
}

async function settings(tab) {
  const dns = tab==='DNS';
  const configs = dns ? ['dhcp','mrsetup'] : ['network','dhcp','firewall','mwan3','mrsetup','wireless'];
  await loadConfigs(configs);
  const choices = dns ? {
    auto:'Automatycznie od dostawcy',cloudflare:'Cloudflare · 1.1.1.1',quad9:'Quad9 · 9.9.9.9',google:'Google · 8.8.8.8'
  } : {
    router:'Router • WAN kablowy',sim:'Router • tylko SIM / LTE',ap:'AP • kabel LAN do LAN',wds:'AP • Wi-Fi WDS, jedna sieć',wisp:'Router • internet z Wi-Fi (WISP)',backup:'Router • awaryjna SIM',balance:'Router • pomocnicza SIM'
  };
  const hints = {
    router:'Włącza WAN i wyłącza automatyczne łączenie QMI. Ustawienia operatora zostają zapisane.',
    sim:'Internet przez kartę SIM. Wyłącza automatyczny start kablowego WAN i WAN6.',
    ap:'Połącz urządzenia LAN do LAN dopiero po zmianie adresu i wyłączeniu DHCP. Klienci otrzymają ustawienia od głównego routera. Jeśli chcesz połączyć routery przez Wi-Fi, wybierz AP • Wi-Fi WDS.',
    wds:'Most WDS wymaga obsługi trybu czteroadresowego po obu stronach. Wybierz sieć głównego routera. Nie łącz równocześnie routerów kablem. DHCP zapewnia główny router. W razie braku WDS użyj kabla lub WISP.',
    wisp:'Klient Wi-Fi z NAT i własnym DHCP. Podłącz komputer kablem LAN, odłącz kabel do głównego routera i wybierz osobną podsieć LAN. Kreator włączy DHCP dla klientów LAN i lokalnego Wi-Fi. Zasięg i przepustowość zależą od wspólnego kanału radia.',
    backup:'WAN ma priorytet. Po trzech nieudanych testach mwan3 kieruje nowe połączenia IPv4 na LTE. Po powrocie WAN wraca do kabla. Testy zużywają dane SIM.',
    balance:'Nowe połączenia IPv4 są rozdzielane w proporcji około 3 do 1 na korzyść WAN. SIM zużywa dane także przy sprawnym WAN. Pojedynczy transfer nie sumuje prędkości.'
  };
  const select = node('select'), hint = node('p'), status = node('p'), apn = node('input');
  select.setAttribute('aria-label',dns?'Serwery DNS':'Tryb pracy');
  select.add(new Option(dns?'Wybierz dostawcę DNS':'Wybierz tryb pracy',''));
  for (const [k,v] of Object.entries(choices)) select.add(new Option(v,k));
  const saved = uci.get('mrsetup','main',dns?'dns':'mode');
  const current = node('p','Ostatni wybór w kreatorze • '+(choices[saved] || 'brak'));
  const field = node('label','APN operatora SIM');
  field.append(apn);
  apn.placeholder = 'np. internet';
  if (!dns) apn.value = uci.sections('network','interface').find(s=>s.proto==='qmi')?.apn || '';
  function input(label,value,type='text') {
    const field=node('label',label), control=node('input');
    control.type=type;
    control.value=value;
    field.append(control);
    return {field,control};
  }
  const ip=input('Adres tego MR6400 • /24','192.168.1.220');
  const gateway=input('Adres głównego routera','192.168.1.1');
  const password=input('Hasło Wi-Fi głównego routera','','password');
  password.control.autocomplete='new-password';
  if (!dns && ['ap','wds'].includes(saved)) {
    ip.control.value=lanHost() || ip.control.value;
    gateway.control.value=uci.get('network','lan','gateway') || gateway.control.value;
  }
  const address=node('div'), wifi=node('div'), found=node('select'), scanStatus=node('p');
  const rescue=node('input'), safety=node('label',' Awaryjny adres LAN • 169.254.64.1');
  rescue.type='checkbox';
  rescue.checked=true;
  safety.prepend(rescue);
  const plan=node('div',null,'mrPlan');
  function previewAddress() {
    const isAP=['ap','wds'].includes(select.value);
    safety.hidden=!isAP;
    plan.replaceChildren(node('strong','Panel po zmianie • '+ip.control.value),
      node('p',isAP?'DHCP zapewnia główny router. Pracuj po kablu LAN. Po zastosowaniu zaloguj się ponownie pod nowym adresem.':'MR6400 przydzieli adres z nowej sieci. Odnów połączenie Ethernet i zaloguj się ponownie.'));
    if (select.value==='ap') plan.append(node('p','Po wyłączeniu DHCP połącz LAN głównego routera z LAN tego urządzenia. Port WAN pozostaje oddzielny.'));
    if (isAP && rescue.checked) plan.append(node('p','Bez DHCP ustaw ręcznie na komputerze 169.254.64.2 z maską 255.255.0.0. Panel awaryjny działa w sieci LAN pod 169.254.64.1.'));
  }
  ip.control.oninput=previewAddress;
  rescue.onchange=previewAddress;
  address.append(ip.field,gateway.field,safety,plan);
  found.setAttribute('aria-label','Znalezione sieci');
  const savedSta=dns?null:mrsetup.station();
  const reuse=node('input'), reuseLabel=node('label',' Użyj zapisanej sieci • '+(savedSta?.ssid || ''));
  reuse.type='checkbox';
  if (savedSta && savedSta['.name']!=='mr_uplink')
    reuseLabel.append(node('p','Kreator wyłączy dotychczasowy profil klienta i skopiuje jego dane do mrwifi. Oryginał pozostanie w Wireless.'));
  reuseLabel.prepend(reuse);
  const credentials=node('div');
  reuse.onchange=()=>{credentials.hidden=reuse.checked;};
  let results=[];
  const scan=button('Skanuj Wi-Fi',async()=>{
    results=[];
    found.replaceChildren(new Option('Wybierz sieć WPA2',''));
    scanStatus.textContent='Skanowanie 2,4 GHz…';
    try {
      results=await scanWifi(scanStatus);
      results.forEach((b,i)=>{
        const ok=b.encryption?.wpa?.includes(2) && b.encryption.authentication?.includes('psk');
        const option=new Option(b.ssid+' • '+b.signal+' dBm • kanał '+b.channel+' • '+b.bssid+(ok?'':' • poza WPA2-PSK'),String(i));
        option.disabled=!ok;
        found.add(option);
      });
      scanStatus.textContent='Znaleziono sieci: '+results.length+'. Skan nie sprawdza obsługi WDS.';
    } catch(e) { scanStatus.textContent=e.message; }
  });
  const lock=node('input'), lockLabel=node('label','Połącz tylko z tym punktem (BSSID)');
  lock.type='checkbox';
  lockLabel.prepend(lock);
  wifi.append(reuseLabel,credentials);
  credentials.append(scan,scanStatus,found,password.field,lockLabel,node('p','Domyślnie router szuka zapisanej sieci na wszystkich dostępnych kanałach. Blokadę zaznacz tylko wtedy, gdy chcesz używać konkretnego punktu.'));

  const bridgeIP=ip.control.value;
  let previous='';
  select.onchange = () => {
    const m=select.value;
    address.hidden=!['ap','wds','wisp'].includes(m);
    wifi.hidden=!['wds','wisp'].includes(m);
    if (m==='wisp' && previous!=='wisp') ip.control.value='192.168.2.1';
    if (previous==='wisp' && m!=='wisp') ip.control.value=bridgeIP;
    previous=m;
    previewAddress();
    reuseLabel.hidden=!(m==='wisp' && savedSta?.ssid);
    reuse.checked=!reuseLabel.hidden;
    reuse.onchange();
    if (!wifi.hidden && !reuse.checked && results.length===0 && !scan.disabled) scan.click();
    field.hidden = !['backup','balance','sim'].includes(select.value);
    hint.textContent = dns ? 'Zmienia przekazywanie zapytań DNS przez dnsmasq dla klientów korzystających z routera. Nie aktualizuje nazwy DDNS.' : hints[select.value] || 'Połącz się przez LAN i wykonaj kopię ustawień przed zmianą trybu.';
  };
  select.onchange();
  const review = button('Przejrzyj zmiany',async()=>{
    try {
      if (!select.value) throw Error('Najpierw wybierz opcję.');
      if (Object.keys(await uci.changes()).length) throw Error('Najpierw zastosuj lub wycofaj oczekujące zmiany w LuCI.');
      stopHandoff();
      const oldIP=dns?'':lanHost();
      if (dns) mrsetup.dns(select.value);
      else {
        if (!address.hidden && !window.confirm('Zmiana adresu LAN na '+ip.control.value+'. Sprawdź adres i połączenie kablowe. Przejść do podglądu?')) return;
        mrsetup.mode(select.value,apn.value.trim(),{ip:ip.control.value.trim(),gateway:gateway.control.value.trim(),
          rescue:!safety.hidden && rescue.checked,reuse:reuse.checked,bss:results[found.value],lock:lock.checked,key:password.control.value});
        password.control.value='';
      }
      const nextIP=dns?'':lanHost();
      await uci.save();
      await ui.changes.init();
      if (oldIP && nextIP && oldIP!==nextIP) followAddress(nextIP,!safety.hidden && rescue.checked);
      else if (oldIP && nextIP && !safety.hidden && rescue.checked) {
        const recovery=panelAddress('169.254.64.1');
        if (recovery) {
          const notice=node('aside',null,'mrMove');
          const anchor=node('a','Panel awaryjny 169.254.64.1');
          anchor.href=recovery.href;
          notice.append(node('div','Po zastosowaniu ustawień, jeśli panel nie odpowiada, podłącz komputer bezpośrednio do LAN i ustaw 169.254.64.2/16.'),anchor);
          document.body.append(notice);
          setTimeout(()=>notice.remove(),300000);
        }
      }
      status.textContent='Sprawdź listę i wybierz Zapisz i zastosuj lub Wycofaj.';
      ui.changes.displayChanges();
    } catch(e) { status.textContent=e.message; }
  });
  const detail = dns ? card('DNS i nazwy hostów',
    row('Serwery ręczne',L.toArray(uci.sections('dhcp','dnsmasq')[0]?.server).join(', ') || 'brak'),
    link('Zaawansowane ustawienia DNS ↗','network/dns')) :
    card('Przed zmianą',row('Adres LAN',lanHost()),
      link('Ustawienia LAN, WAN i PIN SIM ↗','network/network'),node('br'),
      link('Kopia konfiguracji ↗','system/flash'),node('br'),link('Stan MultiWAN ↗','status/mwan3/overview'),
      node('p','Kreator obsługuje jeden modem QMI i standardową strefę WAN. Monitorowanie łączy używa ICMP do 1.1.1.1 i 9.9.9.9.'));
  if (dns) {
    const result=node('p');
    detail.append(node('p','Test porównuje odpowiedzi dla example.org z tego routera i z 1.1.1.1. W trybie AP urządzenia zwykle korzystają z DNS głównego routera.'),
      button('Sprawdź DNS',async()=>{
        result.textContent='Sprawdzanie…';
        try {
          const local=await callRouter('dnsLocal'), direct=await callRouter('dnsPublic');
          result.textContent='DNS routera '+(local.ok?'działa':'nie odpowiedział')+' • 1.1.1.1 '+(direct.ok?'działa':'nie odpowiedział')+'. '+
            (local.ok?'Jeśli problem trwa, sprawdź adres DNS na komputerze i ustawienie bezpiecznego DNS w przeglądarce.':
              direct.ok?'Wybierz Cloudflare i przejrzyj zmiany. Sprawdź ponownie po zastosowaniu.':
              'Sprawdź bramę, połączenie z internetem i dostęp do portu 53.');
        } catch(e) { result.textContent='Nie udało się wykonać testu. '+e.message; }
      }),result);
  }
  return grid(card(dns?'Serwery DNS':'Jak ma działać router?',current,select,hint,field,address,wifi,review,status),detail);
}

return baseclass.extend({
  render: function(start) {
    const root = node('div'), head = node('div',null,'mrhead'), nav = node('nav'), page = node('div');
    root.id = 'mrpanel';
    const css = node('style',`
      #mrpanel{background:#edf5f6;color:#123748;border-radius:14px;overflow:hidden;font:15px/1.5 system-ui}
      #mrpanel .mrhead,#mrpanel nav,#mrpanel .mrrow{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
      #mrpanel .mrGood,#mrpanel .mrWait{display:inline-block;padding:6px 12px;border-radius:20px;margin:0 0 14px}
      #mrpanel .mrGood{background:#d5f5e8;color:#10583d}
      #mrpanel .mrWait{background:#ffedc5;color:#734300}
      #mrpanel input[type=checkbox]{display:inline-block;width:auto;margin-right:8px}
      #mrpanel button:focus-visible{outline:3px solid #d98400;outline-offset:2px}
      #mrpanel .mrPlan{padding:14px;background:#e6f5f2;border-left:4px solid #00766d;border-radius:8px;margin:12px 0}
      #mrpanel .mrPlan p{margin:6px 0}
      .mrMove{position:fixed;inset:auto 4% 5%;z-index:2147483647;background:#063f4c;color:white;border-radius:12px;padding:18px;text-align:center;overflow-wrap:anywhere}
      .mrMove a{color:white;text-decoration:underline}
      #mrpanel .mrhead{background:#075566;color:white;padding:22px;font-size:19px}
      #mrpanel a{color:#006e68;font-weight:600;display:inline-block;padding:8px 0}
      #mrpanel .mrhead a{color:white;font-size:14px;padding:7px 12px;border:1px solid #ffffff80;border-radius:9px}
      #mrpanel nav{justify-content:flex-start;background:white;padding:12px;gap:6px;position:static;width:auto;height:auto}
      #mrpanel button{border:0;background:#00766d;color:white;border-radius:9px;font:600 14px system-ui;padding:11px 16px;cursor:pointer;margin:3px}
      #mrpanel nav button[aria-pressed=false]{background:#edf5f6;color:#214452}
      #mrpanel button:disabled{opacity:.55;cursor:wait}
      #mrpanel .mrgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,285px),1fr));gap:14px;padding:16px}
      #mrpanel section{padding:20px;background:white;border-radius:12px;min-width:0;overflow-wrap:anywhere}
      #mrpanel h3{margin:0 0 14px;color:#10384a;font-size:19px;background:none;border:0;padding:0}
      #mrpanel .mrrow{border-top:1px solid #e3edef;padding:10px 0}
      #mrpanel p{white-space:pre-wrap;margin:10px 0;color:#415c68}
      #mrpanel [hidden]{display:none}
      #mrpanel select{max-width:100%;min-width:0;height:auto}
      #mrpanel select,#mrpanel input,#mrpanel textarea{display:block;margin:6px 0 12px;width:100%;padding:10px;border:1px solid #9bb7be;border-radius:8px;background:white;color:#123748;box-sizing:border-box}
      #mrpanel label{display:block;color:#123748;float:none;width:auto;text-align:left}
    `);
    head.append(node('strong','TL-MR6400 V7'),link('Panel OpenWrt ↗','status/overview'));
    root.append(css,head,nav,page);
    page.setAttribute('aria-live','polite');
    let revision = 0, sending = false;
    const number = node('input'), body = node('textarea'), receipt = node('p');
    number.type = 'tel';
    number.placeholder = '+48…';
    number.maxLength = 16;
    body.rows = 4;
    body.maxLength = 159;

    async function show(tab) {
      const current = ++revision;
      for (const b of nav.children) b.setAttribute('aria-pressed',String(b.textContent === tab));
      const refresh = button('Odśwież',()=>show(tab));
      if (tab === 'Setup' || tab === 'DNS') {
        page.replaceChildren(grid(card('Wczytywanie konfiguracji…')));
        try {
          const content = await settings(tab);
          if (current === revision) page.replaceChildren(content);
        } catch(e) {
          if (current === revision) page.replaceChildren(grid(card('Sprawdź uprawnienia administratora',node('p',e.message))));
        }
        return;
      }
      if (tab === 'Wi-Fi') {
        page.replaceChildren(grid(card('Sprawdzam radio…')));
        try {
          const content=await wifiPage(show);
          if (current===revision) page.replaceChildren(content);
        } catch(e) {
          if (current===revision) page.replaceChildren(grid(card('Wi-Fi',node('p',e.message),link('Sieci i skanowanie ↗','network/wireless'))));
        }
        return;
      }
      if (tab === 'SMS') {
        const list = node('div'), modemList=node('div'), sentList=node('div'), detail=node('div'), preview = node('p');
        const to = node('label','Numer odbiorcy'), content = node('label','Wiadomość');
        to.append(number);
        content.append(body);
        body.oninput = () => {
          const msg = simplify(body.value);
          preview.textContent = msg.length+'/159 • Bez polskich znaków\n'+msg;
        };
        body.oninput();
        const send = button('Wyślij SMS',async()=>{
          const target = number.value.trim(), msg = simplify(body.value);
          if (sending) return;
          if (!/^\+?[0-9]{3,15}$/.test(target) || !/^[a-zA-Z0-9 !"#%&'()*+,./:;<=>?-]{1,159}$/.test(msg)) {
            receipt.textContent = 'Sprawdź numer i tekst. Użyj liter, cyfr i podstawowej interpunkcji w jednym wierszu.';
            return;
          }
          if (!window.confirm('Wysłać płatny według taryfy SMS do '+target+'?\n\n'+msg)) return;
          sending = true;
          receipt.textContent = 'Wysyłanie…';
          try {
            const result = await callRouter('send',target,msg);
            if (!result.ok) throw new Error();
            receipt.textContent = 'Modem przyjął SMS. Doręczenie nie jest potwierdzone.';
            if (simplify(body.value) === msg) body.value = '';
            body.oninput();
            if (result.saved===false) receipt.textContent+=' Nie zapisano kopii.';
            await historyList();
            if (revision===current) await refreshInbox();
          } catch (e) {
            receipt.textContent = 'Brak potwierdzenia. Przed kolejną próbą sprawdź stan wysyłki. '+e.message;
          } finally { sending = false; }
        });
        let generation=0, selected=0;
        async function historyList() {
          try {
            const {records}=await callRouter('sent');
            const entries=(records || '').split('\n').filter(Boolean).reverse();
            sentList.replaceChildren(node('p',entries.length?'Ostatnie odpowiedzi i nowe SMS-y':'Brak wysłanych wiadomości.'));
            for (const line of entries) {
              const [time,to,text]=line.split('|');
              sentList.append(row('Do',to),node('small',new Date(Number(time)*1000).toLocaleString('pl-PL')),node('p',text));
            }
          } catch(e) { sentList.textContent='Nie można odczytać historii. '+e.message; }
        }
        async function refreshInbox() {
          const ticket=++generation;
          await inbox('sim',list,ticket);
          if (ticket===generation && revision===current) await inbox('me',modemList,ticket);
        }
        async function inbox(store,list,ticket) {
          const label=store==='sim'?'SIM':'Modem';
          list.replaceChildren(node('p',label+' • pobieranie…'));
          try {
            const ids = await callRouter('inbox',store);
            if (!Array.isArray(ids)) throw new Error('Brak listy SMS.');
            if (generation !== ticket) return;
            list.replaceChildren(node('p',(store==='sim'?'SIM':'Modem')+' • Wiadomości: '+ids.length));
            for (const id of ids.reverse()) list.append(button(label+' • SMS #'+id,async()=>{
              const token = ++selected;
              detail.replaceChildren(node('p','Odczyt…'));
              try {
                const m = await callRouter('message',store,String(id));
                if (token !== selected) return;
                detail.replaceChildren(row(m.sender?'Od':'Do',m.sender || m.receiver),
                  node('p',m.timestamp),node('p',m.text ?? 'Nieobsługiwany format SMS'));
                if (m.concat_parts) detail.append(node('p','Część '+m.concat_part+' z '+m.concat_parts));
                if (m.sender) detail.append(button('Odpowiedz',()=>{ number.value=m.sender; body.focus(); }));
              } catch(e) { if (token===selected) detail.textContent=e.message; }
            }));
          } catch(e) { if (generation===ticket) list.textContent=label+' • '+e.message; }
        }
        page.replaceChildren(grid(card('Odebrane',button('Odśwież obie pamięci',refreshInbox),detail,list,modemList),
          card('Nowy SMS',to,content,preview,send,receipt),
          card('Wysłane',node('p','Do 20 wiadomości wysłanych przez panel. Historia znika po restarcie routera.'),sentList,
            button('Wyczyść wysłane',async()=>{
              if (!window.confirm('Usunąć lokalne kopie wysłanych SMS-ów?')) return;
              try { await callRouter('clearSent'); await historyList(); }
              catch(e) { sentList.textContent=e.message; }
            }))));
        await Promise.all([historyList(),refreshInbox()]);
        return;
      }
      page.replaceChildren(grid(card('Odczyt danych…')));
      try {
        await network.flushCache();
        if (current !== revision) return;
        if (tab === 'SIM') {
          await loadConfigs(['network']);
          const nets = (await network.getNetworks()).filter(n=>n.getProtocol()==='qmi');
          const info = card('Karta SIM i LTE',refresh,button('Skrzynka SMS',()=>show('SMS')));
          if (current !== revision) return;
          const chip=node('p','Wymaga zgodnej karty eUICC w slocie Nano-SIM oraz obsługi przez modem.');
          const esim=card('eSIM',chip,button('Sprawdź eUICC',async()=>{
            chip.textContent='Sprawdzam dostęp do karty…';
            try {
              const r=await callRouter('euicc');
              chip.textContent=r.ready?'Wykryto eUICC. Połącz się przez SSH z routerem i uruchom mr6400-esim install. Wprowadź kod LPA od operatora w terminalu.':'Brak potwierdzenia eUICC. Sprawdź kartę, PIN oraz obsługę QMI. Jeśli modem był zajęty, ponów test.';
            } catch(e) { chip.textContent=e.message; }
          }),node('p','Instalacja wymaga internetu. Kod aktywacyjny podaj wyłącznie w sesji SSH.'));
          page.replaceChildren(grid(info,apnSettings(),...nets.map(traffic),esim));
          try {
            const c = await callRouter('carrier');
            info.append(row('Operator',carrierLabel(c)),row('Rejestracja',c.registration==='registered'?'Zarejestrowano':c.registration),
              row('Roaming',c.roaming == null ? null : c.roaming?'Tak':'Nie'));
          } catch(e) { info.append(node('p',e.message)); }
          if (current !== revision) return;
          try {
            const s = await callRouter('signal');
            info.append(row('Technologia',s.type));
            for (const key of ['rsrp','rsrq','rssi','snr'])
              if (s[key]!=null) info.append(row(key.toUpperCase(),Number(s[key].toFixed(1))+(['rsrp','rssi'].includes(key)?' dBm':' dB')));
          } catch(e) { info.append(node('p',e.message)); }
        } else {
          await loadConfigs(['mrsetup','network','wireless','dhcp','firewall']);
          if (current!==revision) return;
          const mode=uci.get('mrsetup','main','mode');
          const bridge=['ap','wds'].includes(mode);
          const nets=bridge?[]:[...new Set([...(await network.getWANNetworks()),...(await network.getWAN6Networks())])];
          if (current!==revision) return;
          const test=node('p','Test z routera sprawdza adres IP i rozwiązywanie nazw.');
          const checks=card('Połączenie urządzeń',row('Tryb z kreatora',({wds:'Most WDS',wisp:'Router Wi-Fi (WISP)',ap:'AP kablowy',sim:'LTE',router:'Router WAN',backup:'WAN + awaryjna SIM',balance:'WAN + SIM'})[mode] || 'Nie wybrano'),
            row('Adres LAN',lanHost()),
            row('DHCP dla klientów',uci.get('dhcp','lan','ignore')==='1'?'Wyłączony na MR6400':'Włączony w konfiguracji'));
          const local=uci.sections('wireless','wifi-iface').filter(i=>i.mode==='ap' && i.disabled!=='1');
          const names=v=>Array.isArray(v)?v:String(v||'').split(/\s+/);
          if (!local.some(i=>names(i.network).includes('lan')))
            checks.append(node('p','Brak aktywnego punktu Wi-Fi przypisanego do LAN. Sprawdź ustawienia sieci lokalnej.'),link('Ustawienia Wi-Fi ↗','network/wireless'));
          if (mode==='wds' || mode==='ap') {
            checks.append(row('Brama',uci.get('network','lan','gateway')),
              node('p','Adresy klientów przydziela główny router. Sprawdź, czy komputer dostał adres i bramę z jego sieci.'));
            if(mode==='wds') checks.append(node('p','Samo połączenie z Wi-Fi nie potwierdza działania mostu WDS. Gdy LAN i Wi-Fi nie mają internetu, wybierz WISP z zapisaną siecią w osobnej podsieci.'),link('Zmień tryb pracy ↗','status/mrsetup'));
          }
          if (mode==='wisp') {
            const uplink=(await network.getNetworks()).find(n=>n.getName()==='mrwifi');
            const ip=uplink?.getIPAddr();
            checks.append(row('Adres z głównego routera',ip || 'Brak dzierżawy DHCP'),row('Brama Wi-Fi',uplink?.getGatewayAddr()));
            const localIP=String(uci.get('network','lan','ipaddr')||'');
            if (ip && ip.split('.').slice(0,3).join('.')===localIP.split('.').slice(0,3).join('.'))
              checks.append(node('p','Konflikt podsieci /24. Wybierz inny adres LAN w Setup.'));
            const wan=uci.sections('firewall','zone').find(z=>z.name==='wan');
            const forward=uci.sections('firewall','forwarding').some(f=>f.src==='lan' && f.dest==='wan' && f.enabled!=='0');
            if (!forward || wan?.masq!=='1' || !names(wan?.network).includes('mrwifi'))
              checks.append(node('p','Sprawdź przekazywanie LAN → WAN, NAT i przypisanie mrwifi do WAN.'),link('Zapora ↗','network/firewall'));
          }
          if (current!==revision) return;
          page.replaceChildren(grid(card('Internet',(bridge?row('Uplink',mode==='ap'?'LAN • most':'Wi-Fi • WDS'):row('Trasa WAN',nets.some(n=>n.isUp())?'Aktywna':'Brak aktywnej trasy')),
            test,button('Sprawdź internet',async()=>{
              test.textContent='Sprawdzanie…';
              try {
                const ip=await callRouter('probe'), dns=await callRouter('dnsLocal');
                test.textContent='Ping 1.1.1.1 • '+(ip.ok?'OK':'brak odpowiedzi')+'\nDNS example.org • '+(dns.ok?'OK':'brak odpowiedzi')+'\n'+
                  (ip.ok && dns.ok?'Router ma łączność. Jeśli klienci nie działają, sprawdź ich DHCP, bramę i zaporę.':ip.ok?'Sprawdź ustawienia DNS.':dns.ok?'DNS działa. Ping może być blokowany.':'Sprawdź uplink i bramę przed zmianą DNS.');
              }
              catch(e) { test.textContent=e.message; }
            }),refresh),checks,...nets.map(traffic),card('Szybki start',
              link('Ustaw hasło administratora ↗','system/admin'),node('br'),
              link('Ustawienia WAN i LTE ↗','network/network'))));
        }
      } catch(e) { if (current===revision) page.replaceChildren(grid(card('Błąd odczytu',node('p',e.message),refresh))); }
    }
    if (start==='Internet') {
      for (const tab of ['Internet','Wi-Fi','SIM','SMS']) nav.append(button(tab,()=>show(tab)));
      nav.append(link('Tryb pracy','status/mrsetup'),link('DNS','status/mrdns'));
    } else {
      nav.append(link('← Prosty panel','status/easy'),node('strong',start==='Setup'?'Tryb pracy':'DNS'));
    }
    show(start);
    return root;
  }
});
