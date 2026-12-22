'use strict';
'require baseclass';
'require network';
'require rpc';
'require uci';
'require ui';
'require mrsetup';

const methods = {};
for (const [method, params] of Object.entries({
  carrier: [], signal: [], probe: [], reconnect: [], dnsLocal: [], dnsPublic: [], wifiCheck: [], accessCheck: [], perfCheck: [], inbox: ['store'], message: ['store','id'], send: ['number','body']
})) methods[method] = rpc.declare({ object: 'mr6400', method, params, reject: true });

async function request(method, ...args) {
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
let scanning, lastLiveScan=0;
async function scanWifi(progress,manual=false) {
  if (scanning) return scanning;
  scanning=(async()=>{
    let completed=false;
    const initial=(await network.getWifiDevices()).find(r=>r.getName()==='radio0');
    // Do not assume the radio is free if the live-state lookup fails.
    const networks=initial ? await initial.getWifiNetworks() : [];
    const linked=networks.some(n=>n.getMode()==='sta' && n.isUp() &&
      n.getActiveBSSID() && n.getActiveBSSID()!=='00:00:00:00:00:00');
    if(linked && !manual) throw Error('Aktywne połączenie Wi-Fi. Skan automatyczny wstrzymany, aby nie przerywać transmisji. Skanuj ręcznie tylko w razie potrzeby.');
    if(linked && lastLiveScan && Date.now()-lastLiveScan<45000)
      throw Error('Skan aktywnego łącza ograniczony do jednej próby na 45 s.');
    if(linked) lastLiveScan=Date.now();
    const attempts=linked?1:3;
    for (let attempt=0;attempt<attempts;attempt++) {
      progress.textContent='Szukam sieci 2,4 GHz • próba '+(attempt+1)+' z '+attempts;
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
      } catch(e) { if (attempt===attempts-1 && !completed) throw e; }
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
  await loadConfigs(['wireless','network','mrsetup']);
  const conf=uci.get('wireless','radio0') || {};
  const uplink=mrsetup.station();
  const managed=uplink?.mode==='sta';
  const detail=node('div'), nearby=node('div'), note=node('p');
  const info=card('Wi-Fi 2,4 GHz',detail,button('Odśwież stan',()=>show('Wi-Fi')));
  const scan=button('Skanuj sieci',async()=>{
    const progress=node('p');
    nearby.replaceChildren(progress);
    try {
      const results=await scanWifi(progress,true);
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
        const r=await request('reconnect');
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
  return grid(info,mapping,card('Sieci w pobliżu',node('p','Skan może chwilowo przerwać ruch. Na połączonym STA: jedna próba na 45 s w tym panelu.'),scan,link('Konfiguruj połączenie ↗','status/mrsetup'),nearby),recovery,performancePanel(),...(uci.get('mrsetup','main','mode')==='wisp'?[wispDiagnostics(false)]:[]));
}

function performancePanel() {
  const values=node('div'), status=node('p','Pasywny pomiar przez 2 s. Nie obciąża połączenia dodatkowym transferem.');
  const sample=button('Sprawdź stabilność łącza',async()=>{
    status.textContent='Odczyt liczników…';
    try {
      const r=await request('perfCheck'), val=(n,unit='')=>n==null?'Brak danych':n+unit;
      values.replaceChildren(row('Interfejs',r.device||'Brak aktywnego uplinku'),
        row('Bieżący ruch RX / TX',val(r.rx_mbps,' Mb/s')+' / '+val(r.tx_mbps,' Mb/s')),
        row('Sygnał STA',val(r.signal_dbm,' dBm')),
        row('Szybkość PHY RX / TX',val(r.rx_phy_mbps,' Mb/s')+' / '+val(r.tx_phy_mbps,' Mb/s')),
        row('Retransmisje / błędy TX (próbka)',val(r.retries)+' / '+val(r.tx_failed)),
        row('Odrzucone RX / TX (próbka)',val(r.rx_dropped)+' / '+val(r.tx_dropped)),
        row('Obciążenie CPU',val(r.cpu_percent,'%')),
        row('Dostępna pamięć',r.mem_kib==null?'Brak danych':(r.mem_kib/1024).toFixed(1)+' MiB'),
        row('Oszczędzanie energii STA',r.power_save==='on'?'Włączone':r.power_save==='off'?'Wyłączone':'Nieznane'));
      status.textContent='Szybkość PHY nie jest szybkością internetu. Próbka mierzy aktualny ruch, a nie maksimum przepustowości. Porównaj wyniki podczas spadku i normalnej pracy.';
    } catch(e) {status.textContent=e.message;}
  });
  const narrow=node('input'); narrow.type='checkbox';
  const narrowLabel=node('label',' HT20 — stabilniejszy kanał 20 MHz (może obniżyć maksymalną szybkość PHY)');
  narrowLabel.prepend(narrow);
  const review=button('Przygotuj ustawienia stabilności',async()=>{
    try {
      if(Object.keys(await uci.changes()).length) throw Error('Najpierw zastosuj lub wycofaj oczekujące zmiany.');
      if(!window.confirm('WMM dla zabezpieczonych AP LAN, wyłączenie oszczędzania energii zarządzanego STA. Zastosowanie może chwilowo przerwać Wi-Fi. Kontynuować?'))return;
      mrsetup.stability(narrow.checked);
      await uci.save(); await ui.changes.init(); ui.changes.displayChanges();
      status.textContent='Przejrzyj ustawienia i zastosuj przez LAN.';
    } catch(e) {status.textContent=e.message;}
  });
  return card('Stabilność i przepustowość',sample,values,narrowLabel,review,status);
}

function accessDiagnostics(auto) {
  const result=node('div'), status=node('p');
  const check=async()=>{
    status.textContent='Sprawdzanie adresów i dostępu WWW…';
    try {
      const r=await request('accessCheck'), ok=v=>v===true?'OK':'Niepotwierdzone';
      result.replaceChildren(row('Tryb',r.mode||'router'),row('Adres LAN / awaryjny',r.lan_ip||'brak'),row('Adres zarządzania',r.management_ip||'brak'),row('Brama głównego routera',r.gateway||'brak'),row('Odpowiedź bramy (ICMP)',ok(r.gateway_ok)),row('WWW lokalnie na adresie zarządzania',ok(r.web_ok)),row('WWW na adresie LAN',ok(r.lan_web_ok)),row('Firewall LAN / Relay',ok(r.firewall_ok)),row('Proces Relay (tylko tryb Relay)',r.mode==='relay'?ok(r.relay_ok):'nie dotyczy'));
      status.textContent='Test z samego MR6400, nie z komputera. Brak ping nie zawsze oznacza awarię. Adres LAN można sprawdzić kablem ze statycznym IP komputera.';
    } catch(e) {status.textContent='Błąd diagnostyki: '+e.message;}
  };
  const box=card('Dostęp do głównego routera i WWW',button('Sprawdź adresy i dostęp',check),result,status);
  if(auto) check();
  return box;
}
function wispDiagnostics(auto) {
  const report=node('div'), note=node('p','Test dotyczy zastosowanej konfiguracji, nie niezapisanych haseł.');
  const resultLabel=v=>v===true?'OK':v===false?'Niepotwierdzone':'Oczekuje';
  let running=false;
  async function check() {
    if(running) return;
    running=true;
    try {
      for(let attempt=0;attempt<3;attempt++) {
        note.textContent='Sprawdzanie połączenia WISP • próba '+(attempt+1)+' z 3';
        const r=await request('wifiCheck');
        report.replaceChildren(row('Hasło / uwierzytelnienie WPA',({
          confirmed:'Potwierdzone połączenie WPA',pending:'Trwa łączenie',unconfirmed:'Niepotwierdzone — sprawdź hasło i zasięg',
          mismatch:'Połączono z innym AP',not_ready:'Interfejs niegotowy',not_configured:'Najpierw zastosuj WISP'
        })[r.auth] || 'Brak potwierdzenia'),
          row('Adres IPv4 uplinku',resultLabel(r.dhcp)),row('Brama / trasa domyślna',resultLabel(r.route)),
          row('Internet przez Wi-Fi (ICMP)',resultLabel(r.internet)),
          row('Lokalny AP',resultLabel(r.local_ap)),row('LAN IPv4',resultLabel(r.lan)),row('Konfiguracja DHCP LAN',resultLabel(r.dhcp_lan)),
          row('Firewall • strefy, NAT i forwarding',resultLabel(r.firewall_config)),
          row('Reguły nftables • ścieżka WAN',r.firewall_runtime==='verified'?'Ścieżka wykryta':r.firewall_runtime==='waiting'?'Oczekuje na uplink':'Niepotwierdzona'));
        if(r.auth==='not_configured' || r.auth==='mismatch' || (r.auth==='confirmed' && r.dhcp && r.route)) break;
        if(attempt<2) await new Promise(resolve=>setTimeout(resolve,3000));
      }
      note.textContent='Brak uwierzytelnienia nie rozstrzyga, czy hasło jest błędne. Sprawdź klientów LAN/AP osobno; test reguł nie gwarantuje przepływu całego ruchu.';
    } catch(e) { note.textContent='Nie można odczytać diagnostyki: '+e.message; }
    finally { running=false; }
  }
  const box=card('Test Wi-Fi → AP + LAN',button('Sprawdź połączenie i firewall',check),report,note);
  if(auto) check();
  return box;
}

async function settings(tab) {
  const dns = tab==='DNS';
  const configs = dns ? ['dhcp','mrsetup'] : ['network','dhcp','firewall','mwan3','mrsetup','wireless'];
  await loadConfigs(configs);
  const choices = dns ? {
    auto:'Automatycznie od dostawcy',cloudflare:'Cloudflare · 1.1.1.1',quad9:'Quad9 · 9.9.9.9',google:'Google · 8.8.8.8'
  } : {
    router:'Router • WAN kablowy',sim:'Router • tylko SIM / LTE',ap:'AP • kabel LAN do LAN',wds:'AP • Wi-Fi WDS, jedna sieć',relay:'AP • Wi-Fi Relay, jedna sieć (bez WDS)',wisp:'Wi-Fi → AP + LAN • internet z innego AP (WISP)',backup:'Router • awaryjna SIM',balance:'Router • pomocnicza SIM'
  };
  const hints = {
    router:'Włącza WAN i wyłącza automatyczne łączenie QMI. Ustawienia operatora zostają zapisane.',
    sim:'Internet przez kartę SIM. Wyłącza automatyczny start kablowego WAN i WAN6.',
    ap:'Połącz kabel głównego routera dopiero po zastosowaniu ustawień. Klienci otrzymają DHCP od głównego routera. Port WAN zostanie dołączony do LAN, jeśli jest osobnym bezpiecznym urządzeniem.',
    wds:'Most WDS wymaga obsługi trybu czteroadresowego po obu stronach. Wybierz sieć głównego routera. Nie łącz równocześnie routerów kablem. DHCP zapewnia główny router. W razie braku WDS wybierz Wi-Fi Relay (IPv4).',
    relay:'Zwykły klient Wi-Fi + relayd IPv4, bez WDS. Klienci AP/LAN otrzymują DHCP od głównego routera. MR6400 ma adres w jego sieci i awaryjny adres LAN w osobnej podsieci. Używaj tylko z zaufanym głównym routerem. Odłącz kabel do głównego routera.',
    wisp:'Pobiera internet z głównego AP przez Wi-Fi, udostępnia go własnym klientom Wi-Fi i LAN. NAT i DHCP LAN są konfigurowane automatycznie. Podłącz komputer kablem LAN, odłącz kabel do głównego routera i wybierz osobną podsieć LAN. Kreator włączy DHCP dla klientów LAN i lokalnego Wi-Fi. Zasięg i przepustowość zależą od wspólnego kanału radia.',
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
  const ip=input('Adres zarządzania MR6400 • /24','192.168.1.220');
  const gateway=input('Adres głównego routera','192.168.1.1');
  const password=input('Hasło Wi-Fi głównego routera','','password');
  password.control.autocomplete='new-password';
  const address=node('div'), wifi=node('div'), found=node('select'), scanStatus=node('p');
  const fallback=node('p');
  const updateFallback=()=>{fallback.textContent=select.value==='relay'?'Awaryjny LAN (statyczny adres komputera z tej podsieci): '+(gateway.control.value.startsWith('192.168.2.')?'192.168.3.1':'192.168.2.1'):' ';};
  gateway.control.oninput=updateFallback;
  address.append(ip.field,gateway.field,fallback,node('p','To przykładowe adresy. Sprawdź, czy adres jest wolny i poza pulą DHCP. Po zmianie otwórz nowy adres routera i potwierdź ustawienia. Pracuj po kablu LAN.'));
  found.setAttribute('aria-label','Znalezione sieci');
  const savedSta=dns?null:mrsetup.station();
  const reuse=node('input'), reuseLabel=node('label',' Użyj zapisanej sieci • '+(savedSta?.ssid || ''));
  reuse.type='checkbox';
  if (savedSta && savedSta['.name']!=='mr_uplink')
    reuseLabel.append(node('p','Kreator wyłączy dotychczasowy profil klienta i skopiuje jego dane do numerowanego profilu Wi-Fi. Oryginał pozostanie w Wireless.'));
  reuseLabel.prepend(reuse);
  const credentials=node('div');
  const profile=node('select'), profileLabel=node('label','Zapisane profile Wi-Fi');
  profile.setAttribute('aria-label','Zapisane profile Wi-Fi');
  profile.add(new Option('Wybierz zapisany profil lub skanuj',''));
  if (!dns) for (const p of uci.sections('wireless','mrprofile'))
    if (/^wifi[1-9][0-9]*$/.test(p.network) && p.ssid)
      profile.add(new Option(p.network+' • '+p.ssid,p.network));
  profileLabel.append(profile);
  const local=node('div'), apChoice=node('select'), apLabel=node('label','Lokalny punkt dostępowy AP');
  apChoice.setAttribute('aria-label','Lokalny AP LAN');
  const aps=dns?[]:mrsetup.localAPs();
  for(const a of aps) apChoice.add(new Option(a.ssid || a.section,a.section));
  if(!aps.length) apChoice.add(new Option('Utwórz nowy lokalny AP',''));
  const selectedAP=aps.find(a=>a.secure) || aps[0];
  if(selectedAP) apChoice.value=selectedAP.section;
  apLabel.append(apChoice);
  const changeAP=node('input'), changeLabel=node('label',' Ustaw nazwę i hasło lokalnej sieci');
  changeAP.type='checkbox'; changeLabel.prepend(changeAP);
  const apFields=node('div'), apSsid=input('Nazwa lokalnej Wi-Fi','MR6400-AP'), apKey=input('Hasło lokalnej Wi-Fi','','password');
  apKey.control.autocomplete='new-password';
  apFields.append(apSsid.field,apKey.field,node('p','Zabezpieczenie WPA2. Hasło lokalne jest niezależne od hasła głównego AP.'));
  function apSelection(){
    const a=aps.find(p=>p.section===apChoice.value);
    changeAP.checked=!a?.secure;
    changeAP.disabled=!a?.secure;
    apSsid.control.value=a?.ssid || 'MR6400-AP';
    apKey.control.value='';
    apFields.hidden=!changeAP.checked;
  }
  apChoice.onchange=apSelection;
  changeAP.onchange=()=>{apFields.hidden=!changeAP.checked;};
  apSelection();
  local.append(node('h3','Twoja sieć Wi-Fi + LAN'),apLabel,changeLabel,apFields);
  
  reuse.onchange=()=>{if(reuse.checked) profile.value=''; credentials.hidden=reuse.checked || !!profile.value; if(credentials.hidden) password.control.value='';};
  profile.onchange=()=>{if(profile.value) reuse.checked=false; credentials.hidden=reuse.checked || !!profile.value; if(credentials.hidden) password.control.value='';};
  let results=[];
  const runScan=async(manual)=>{
    results=[];
    found.replaceChildren(new Option('Wybierz sieć WPA2',''));
    scanStatus.textContent='Skanowanie 2,4 GHz…';
    try {
      results=await scanWifi(scanStatus,manual);
      results.forEach((b,i)=>{
        const ok=b.encryption?.wpa?.includes(2) && b.encryption.authentication?.includes('psk');
        const option=new Option(b.ssid+' • '+b.signal+' dBm • kanał '+b.channel+' • '+b.bssid+(ok?'':' • poza WPA2-PSK'),String(i));
        option.disabled=!ok;
        found.add(option);
      });
      scanStatus.textContent='Znaleziono sieci: '+results.length+'. Skan nie sprawdza hasła ani obsługi WDS.';
    } catch(e) { scanStatus.textContent=e.message; }
  };
  const scan=button('Skanuj Wi-Fi',()=>runScan(true));
  const lock=node('input'), lockLabel=node('label','Połącz tylko z tym punktem (BSSID)');
  lock.type='checkbox';
  lockLabel.prepend(lock);
  wifi.append(profileLabel,reuseLabel,credentials,local);
  credentials.append(scan,scanStatus,found,password.field,lockLabel,node('p','Hasło sprawdzane jest faktycznie po zastosowaniu konfiguracji. Aby poprawić zapisane hasło, wybierz nową sieć ze skanu i wpisz nowe hasło. Domyślnie router szuka zapisanej sieci na wszystkich dostępnych kanałach. Blokadę zaznacz tylko wtedy, gdy chcesz używać konkretnego punktu.'));

  let previous='';
  select.onchange = () => {
    const m=select.value;
    address.hidden=!['ap','wds','wisp','relay'].includes(m);
    wifi.hidden=!['wds','wisp','relay'].includes(m);
    updateFallback();
    if (m==='wisp' && previous!=='wisp') ip.control.value='192.168.2.1';
    if (previous==='wisp' && m!=='wisp') ip.control.value='192.168.1.220';
    previous=m;
    profileLabel.hidden=wifi.hidden || profile.options.length<=1;
    if(wifi.hidden) profile.value='';
    reuseLabel.hidden=!(!wifi.hidden && savedSta?.ssid);
    reuse.checked=!reuseLabel.hidden && profile.options.length<=1;
    local.hidden=wifi.hidden;
    reuse.onchange();
    if (!wifi.hidden && !reuse.checked && results.length===0 && !scan.disabled &&
        profile.options.length<=1) {
      scan.disabled=true;
      runScan(false).finally(()=>{scan.disabled=false;});
    }
    field.hidden = !['backup','balance','sim'].includes(select.value);
    hint.textContent = dns ? 'Zmienia przekazywanie zapytań DNS przez dnsmasq dla klientów korzystających z routera. Nie aktualizuje nazwy DDNS.' : hints[select.value] || 'Połącz się przez LAN i wykonaj kopię ustawień przed zmianą trybu.';
  };
  select.onchange();
  const review = button('Przejrzyj zmiany',async()=>{
    try {
      if (!select.value) throw Error('Najpierw wybierz opcję.');
      if (Object.keys(await uci.changes()).length) throw Error('Najpierw zastosuj lub wycofaj oczekujące zmiany w LuCI.');
      if (dns) mrsetup.dns(select.value);
      else {
        if (!address.hidden && !window.confirm('Adres zarządzania: '+ip.control.value+'. '+(select.value==='relay'?'Awaryjny LAN: '+(gateway.control.value.startsWith('192.168.2.')?'192.168.3.1':'192.168.2.1')+'. Zaufana sieć IPv4, bez WDS. ':'')+'Sprawdź, czy adres jest wolny. Przejść do podglądu?')) return;
        mrsetup.mode(select.value,apn.value.trim(),{ip:ip.control.value.trim(),gateway:gateway.control.value.trim(),
          profile:!wifi.hidden ? profile.value : '',reuse:reuse.checked,bss:results[found.value],lock:lock.checked,key:password.control.value,
          localAp:!wifi.hidden ? {section:apChoice.value,change:changeAP.checked,ssid:apSsid.control.value,key:apKey.control.value} : undefined});
        password.control.value=''; apKey.control.value='';
      }
      await uci.save();
      await ui.changes.init();
      status.textContent='Sprawdź listę i wybierz Zapisz i zastosuj lub Wycofaj.';
      ui.changes.displayChanges();
    } catch(e) { status.textContent=e.message; }
  });
  const priorities=node('div');
  if (!dns) {
    const saved=uci.sections('wireless','mrprofile').filter(p=>/^wifi[1-9][0-9]*$/.test(p.network));
    if (saved.length) {
      priorities.append(node('h3','Priorytety zapisanych sieci'),node('p','Niższa liczba = wyższy priorytet. Automatyczne przełączanie wymaga jawnego włączenia usługi.'));
      for (const p of saved) {
        const f=input(p.network+' • '+p.ssid,p.priority || '100','number');
        f.control.min='1'; f.control.max='999'; f.control.step='1';
        priorities.append(f.field,button('Zapisz priorytet '+p.network,async()=>{
          try {
            if (Object.keys(await uci.changes()).length) throw Error('Najpierw zastosuj lub wycofaj oczekujące zmiany.');
            mrsetup.priority(p.network,Number(f.control.value));
            await uci.save(); await ui.changes.init(); ui.changes.displayChanges();
            status.textContent='Sprawdź i zastosuj zmiany priorytetu.';
          } catch(e) { status.textContent=e.message; }
        }));
      }
    }
  }
  const detail = dns ? card('DNS i nazwy hostów',
    row('Serwery ręczne',L.toArray(uci.sections('dhcp','dnsmasq')[0]?.server).join(', ') || 'brak'),
    link('Zaawansowane ustawienia DNS ↗','network/dns')) :
    card('Przed zmianą',row('Adres LAN',uci.get('network','lan','ipaddr')),
      link('Ustawienia LAN, WAN i PIN SIM ↗','network/network'),node('br'),
      link('Kopia konfiguracji ↗','system/flash'),node('br'),link('Stan MultiWAN ↗','status/mwan3/overview'),
      node('p','Kreator obsługuje jeden modem QMI i standardową strefę WAN. Monitorowanie łączy używa ICMP do 1.1.1.1 i 9.9.9.9.'));
  if (dns) {
    const result=node('p');
    detail.append(node('p','Test porównuje odpowiedzi dla example.org z tego routera i z 1.1.1.1. W trybie AP urządzenia zwykle korzystają z DNS głównego routera.'),
      button('Sprawdź DNS',async()=>{
        result.textContent='Sprawdzanie…';
        try {
          const local=await request('dnsLocal'), direct=await request('dnsPublic');
          result.textContent='DNS routera '+(local.ok?'działa':'nie odpowiedział')+' • 1.1.1.1 '+(direct.ok?'działa':'nie odpowiedział')+'. '+
            (local.ok?'Jeśli problem trwa, sprawdź adres DNS na komputerze i ustawienie bezpiecznego DNS w przeglądarce.':
              direct.ok?'Wybierz Cloudflare i przejrzyj zmiany. Sprawdź ponownie po zastosowaniu.':
              'Sprawdź bramę, połączenie z internetem i dostęp do portu 53.');
        } catch(e) { result.textContent='Nie udało się wykonać testu. '+e.message; }
      }),result);
  }
  return grid(card(dns?'Serwery DNS':'Jak ma działać router?',current,select,hint,field,address,wifi,review,priorities,status),detail,...(!dns?[accessDiagnostics(['ap','wds','relay'].includes(saved)),wispDiagnostics(saved==='wisp')]:[]));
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
        const list = node('div'), preview = node('p');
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
            const result = await request('send',target,msg);
            if (!result.ok) throw new Error();
            receipt.textContent = 'Modem przyjął SMS. Doręczenie nie jest potwierdzone.';
            if (simplify(body.value) === msg) body.value = '';
            body.oninput();
          } catch (e) {
            receipt.textContent = 'Brak potwierdzenia. Przed kolejną próbą sprawdź stan wysyłki. '+e.message;
          } finally { sending = false; }
        });
        let generation = 0;
        async function inbox(store) {
          const ticket = ++generation;
          list.replaceChildren(node('p','Pobieranie…'));
          try {
            const ids = await request('inbox',store);
            if (!Array.isArray(ids)) throw new Error('Brak listy SMS.');
            if (generation !== ticket) return;
            list.replaceChildren(node('p',(store==='sim'?'SIM':'Modem')+' • Wiadomości: '+ids.length));
            const detail = node('div');
            list.append(detail);
            let selected = 0;
            for (const id of ids.reverse()) list.append(button('SMS #'+id,async()=>{
              const token = ++selected;
              detail.replaceChildren(node('p','Odczyt…'));
              try {
                const m = await request('message',store,String(id));
                if (token !== selected) return;
                detail.replaceChildren(row(m.sender?'Od':'Do',m.sender || m.receiver),
                  node('p',m.timestamp),node('p',m.text ?? 'Nieobsługiwany format SMS'));
                if (m.concat_parts) detail.append(node('p','Część '+m.concat_part+' z '+m.concat_parts));
                if (m.sender) detail.append(button('Odpowiedz',()=>{ number.value=m.sender; body.focus(); }));
              } catch(e) { if (token===selected) detail.textContent=e.message; }
            }));
          } catch(e) { if (generation===ticket) list.textContent=e.message; }
        }
        page.replaceChildren(grid(card('Skrzynka SMS',node('p','Wybierz pamięć, aby odświeżyć wiadomości.'),
          button('Karta SIM',()=>inbox('sim')),button('Modem',()=>inbox('me')),list),
          card('Nowy SMS',to,content,preview,send,receipt)));
        await inbox('sim');
        return;
      }
      page.replaceChildren(grid(card('Odczyt danych…')));
      try {
        await network.flushCache();
        if (current !== revision) return;
        if (tab === 'SIM') {
          const nets = (await network.getNetworks()).filter(n=>n.getProtocol()==='qmi');
          const info = card('Karta SIM i LTE',refresh,button('Skrzynka SMS',()=>show('SMS')));
          if (current !== revision) return;
          page.replaceChildren(grid(info,...nets.map(traffic),card('Dane komórkowe',
            node('p','Liczniki dotyczą interfejsu od uruchomienia. Skonfiguruj QMI i APN swojego operatora.'),
            link('Ustawienia interfejsów ↗','network/network'))));
          try {
            const c = await request('carrier');
            info.append(row('Operator',carrierLabel(c)),row('Rejestracja',c.registration==='registered'?'Zarejestrowano':c.registration),
              row('Roaming',c.roaming == null ? null : c.roaming?'Tak':'Nie'));
          } catch(e) { info.append(node('p',e.message)); }
          if (current !== revision) return;
          try {
            const s = await request('signal');
            info.append(row('Technologia',s.type));
            for (const key of ['rsrp','rsrq','rssi','snr'])
              if (s[key]!=null) info.append(row(key.toUpperCase(),Number(s[key].toFixed(1))+(['rsrp','rssi'].includes(key)?' dBm':' dB')));
          } catch(e) { info.append(node('p',e.message)); }
        } else {
          const nets = [...new Set([...(await network.getWANNetworks()),...(await network.getWAN6Networks())])];
          if (current !== revision) return;
          await loadConfigs(['mrsetup','network','wireless','dhcp','firewall']);
          if (current!==revision) return;
          const mode=uci.get('mrsetup','main','mode');
          const test=node('p','Test z routera sprawdza adres IP i rozwiązywanie nazw.');
          const checks=card('Połączenie urządzeń',row('Tryb z kreatora',({wds:'Most WDS',wisp:'Router Wi-Fi (WISP)',ap:'AP kablowy',sim:'LTE',router:'Router WAN',backup:'WAN + awaryjna SIM',balance:'WAN + SIM'})[mode] || 'Nie wybrano'),
            row('Adres LAN',uci.get('network','lan','ipaddr')),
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
            const activeWifi=uci.get('wireless','mr_uplink','network') || 'mrwifi';
            const uplink=(await network.getNetworks()).find(n=>n.getName()===activeWifi);
            const ip=uplink?.getIPAddr();
            checks.append(row('Adres z głównego routera',ip || 'Brak dzierżawy DHCP'),row('Brama Wi-Fi',uplink?.getGatewayAddr()));
            const localIP=String(uci.get('network','lan','ipaddr')||'');
            if (ip && ip.split('.').slice(0,3).join('.')===localIP.split('.').slice(0,3).join('.'))
              checks.append(node('p','Konflikt podsieci /24. Wybierz inny adres LAN w Setup.'));
            const wan=uci.sections('firewall','zone').find(z=>z.name==='wan');
            const forward=uci.sections('firewall','forwarding').some(f=>f.src==='lan' && f.dest==='wan' && f.enabled!=='0');
            if (!forward || wan?.masq!=='1' || !names(wan?.network).includes(activeWifi))
              checks.append(node('p','Sprawdź przekazywanie LAN → WAN, NAT i przypisanie aktywnego Wi-Fi do WAN.'),link('Zapora ↗','network/firewall'));
          }
          if (current!==revision) return;
          page.replaceChildren(grid(card('Internet',row('Trasa WAN',nets.some(n=>n.isUp())?'Aktywna':'Brak aktywnej trasy'),
            test,button('Sprawdź internet',async()=>{
              test.textContent='Sprawdzanie…';
              try {
                const ip=await request('probe'), dns=await request('dnsLocal');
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
