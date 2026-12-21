'use strict';
'require view';
'require network';
'require rpc';
'require uci';
'require ui';
'require mrsetup';

const methods = {};
for (const [method, params] of Object.entries({
  carrier: [], signal: [], probe: [], dnsLocal: [], dnsPublic: [], inbox: ['store'], message: ['store','id'], send: ['number','body']
})) methods[method] = rpc.declare({ object: 'mr6400', method, params, reject: true });

async function request(method, ...args) {
  const result = await methods[method](...args);
  if (result.error) throw new Error({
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

async function settings(tab) {
  const dns = tab==='DNS';
  const configs = dns ? ['dhcp','mrsetup'] : ['network','dhcp','firewall','mwan3','mrsetup','wireless'];
  await uci.load(configs);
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
    wisp:'Klient Wi-Fi z NAT i własnym DHCP. Wymaga osobnej podsieci LAN. Zasięg i przepustowość zależą od wspólnego kanału radia.',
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
  const address=node('div'), wifi=node('div'), found=node('select'), scanStatus=node('p');
  address.append(ip.field,gateway.field,node('p','To przykładowe adresy. Sprawdź, czy adres jest wolny i poza pulą DHCP. Po zmianie otwórz nowy adres routera i potwierdź ustawienia. Pracuj po kablu LAN.'));
  found.setAttribute('aria-label','Znalezione sieci');
  let results=[];
  const scan=button('Skanuj Wi-Fi',async()=>{
    results=[];
    found.replaceChildren(new Option('Wybierz sieć WPA2',''));
    scanStatus.textContent='Skanowanie 2,4 GHz…';
    try {
      const radio=(await network.getWifiDevices()).find(r=>r.getName()==='radio0');
      if (!radio) throw Error('Nie znaleziono radio0.');
      results=(await radio.getScanList()).filter(b=>b.ssid).sort((a,b)=>b.signal-a.signal);
      results.forEach((b,i)=>{
        const ok=b.encryption?.wpa?.includes(2) && b.encryption.authentication?.includes('psk');
        const option=new Option(b.ssid+' • '+b.signal+' dBm • kanał '+b.channel+' • '+b.bssid+(ok?'':' • poza WPA2-PSK'),String(i));
        option.disabled=!ok;
        found.add(option);
      });
      scanStatus.textContent='Znaleziono sieci: '+results.length+'. Skan nie sprawdza obsługi WDS.';
    } catch(e) { scanStatus.textContent=e.message; }
  });
  wifi.append(scan,scanStatus,found,password.field);
  let previous='';
  select.onchange = () => {
    const m=select.value;
    address.hidden=!['ap','wds','wisp'].includes(m);
    wifi.hidden=!['wds','wisp'].includes(m);
    if (m==='wisp' && previous!=='wisp') ip.control.value='192.168.2.1';
    if (previous==='wisp' && m!=='wisp') ip.control.value='192.168.1.220';
    previous=m;
    if (!wifi.hidden && results.length===0 && !scan.disabled) scan.click();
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
        if (!address.hidden && !window.confirm('Zmiana adresu LAN na '+ip.control.value+'. Sprawdź adres i połączenie kablowe. Przejść do podglądu?')) return;
        mrsetup.mode(select.value,apn.value.trim(),{ip:ip.control.value.trim(),gateway:gateway.control.value.trim(),
          bss:results[found.value],key:password.control.value});
        password.control.value='';
      }
      await uci.save();
      await ui.changes.init();
      status.textContent='Sprawdź listę i wybierz Zapisz i zastosuj lub Wycofaj.';
      ui.changes.displayChanges();
    } catch(e) { status.textContent=e.message; }
  });
  const detail = dns ? card('DNS i nazwy hostów',
    row('Serwery ręczne',L.toArray(uci.sections('dhcp','dnsmasq')[0]?.server).join(', ') || 'brak'),
    link('Zaawansowane ustawienia DNS ↗','network/dns'),node('br'),link('Dynamic DNS i No-IP ↗','services/ddns')) :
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
  return grid(card(dns?'Serwery DNS':'Jak ma działać router?',current,select,hint,field,address,wifi,review,status),detail);
}

return view.extend({
  render: function() {
    const root = node('div'), head = node('div',null,'mrhead'), nav = node('nav'), page = node('div');
    root.id = 'mrpanel';
    const css = node('style',`
      #mrpanel{background:#edf5f6;color:#123748;border-radius:14px;overflow:hidden;font:15px/1.5 system-ui}
      #mrpanel .mrhead,#mrpanel nav,#mrpanel .mrrow{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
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
        page.replaceChildren(grid(card('Wi-Fi 2,4 GHz',
          node('p','Po instalacji połącz się kablem LAN. W ustawieniach wybierz Edytuj → Zabezpieczenia sieci, aby odczytać lub zmienić klucz WPA2. Użyj Skanuj, aby znaleźć pobliskie sieci.'),
          link('Sieci i skanowanie ↗','network/wireless'))));
        return;
      }
      if (tab === 'DDNS') {
        page.replaceChildren(grid(card('No-IP i inne usługi',
          node('p','Dodaj usługę, wybierz no-ip.com i podaj nazwę hosta oraz dane DDNS. Włącz HTTPS, wybierz interfejs z internetem i zapisz zmiany.'),
          node('p','Przy CGNAT u operatora LTE sama nazwa DDNS nie zapewnia dostępu z zewnątrz.'),
          link('Konfiguruj Dynamic DNS ↗','services/ddns'))));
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
          const test = node('p','Test ICMP do 1.1.1.1 jest opcjonalny.');
          page.replaceChildren(grid(card('Internet',row('Trasa WAN',nets.some(n=>n.isUp())?'Aktywna':'Brak aktywnej trasy'),
            test,button('Sprawdź internet',async()=>{
              test.textContent='Sprawdzanie…';
              try { test.textContent=(await request('probe')).ok?'Internet odpowiada.':'Brak odpowiedzi. Operator może blokować ICMP.'; }
              catch(e) { test.textContent=e.message; }
            }),refresh),...nets.map(traffic),card('Szybki start',
              link('Ustaw hasło administratora ↗','system/admin'),node('p','Najpierw zabezpiecz panel. Następnie wybierz Wi-Fi lub skonfiguruj LTE.'),
              link('Ustawienia WAN i LTE ↗','network/network'))));
        }
      } catch(e) { if (current===revision) page.replaceChildren(grid(card('Błąd odczytu',node('p',e.message),refresh))); }
    }
    for (const tab of ['Internet','Setup','Wi-Fi','SIM','SMS','DNS','DDNS']) nav.append(button(tab,()=>show(tab)));
    show(({mrsetup:'Setup',mrdns:'DNS',mrddns:'DDNS'})[L.env.requestpath.at(-1)] || 'Internet');
    return root;
  },
  handleSaveApply: null, handleSave: null, handleReset: null
});
