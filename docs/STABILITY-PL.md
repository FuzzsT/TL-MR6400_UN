# Stabilność przepustowości TL-MR6400 V7
Zmiany oprogramowania ograniczają kilka możliwych źródeł krótkich przerw,
ale bez pomiarów fizycznego sprzętu nie można potwierdzić przyczyny spadków.

- Kreator dla Wi-Fi Relay, WDS i WISP jawnie ustawia powersave=0 na
  zarządzanym STA, a na wybranym zabezpieczonym AP LAN włącza WMM.
- W Wi-Fi → Stabilność i przepustowość można przygotować te ustawienia
  dla istniejącej konfiguracji. Opcjonalne HT20 może ograniczyć zakłócenia,
  lecz również obniżyć maksymalną prędkość. Zapisuj i stosuj z LAN;
  nie zmieniamy kanału, mocy, kraju, modemu ani szyfrowania.
- Gdy STA jest połączony, kreator nie skanuje automatycznie.
  Ręczny skan aktywnego STA ma jedną próbę i 45 s odstępu w danej
  sesji panelu; to nie blokuje skanów wykonywanych przez inne aplikacje
  ani przez sterownik/supplicant. Bez aktywnego STA nadal do 3 prób.
- Diagnostyka hotplug jest ograniczona do raz na 90 s w tym samym
  trybie i interfejsie; testy WISP i WWW są wykonywane kolejno.
  Nie nadpisuje firewalla, nie przerywa połączenia i nie zapisuje flash.
- Rozruchowy reconnect nie ponawia skanowania, kiedy klient jest w
  stanie SCANNING lub uwierzytelnia się. Automatyczny failover WISP
  (tylko gdy jawnie włączony) czeka na 5 nieudanych próbek (minimum
  90 s między pierwszą i ostatnią); powrót ICMP anuluje próbę.
  Ręczny failover bez zmian.

## Pasywny pomiar
Kliknij Wi-Fi → Stabilność i przepustowość → Sprawdź stabilność łącza
lub przez SSH uruchom:
    mr6400-perf-check

Test pobiera dwa odczyty liczników w odstępie około dwóch sekund.
Nie generuje transferu testowego, nie skanuje, nie przełącza sieci.
Podaje aktualny ruch RX/TX, odrzucone pakiety, sygnał i prędkość PHY,
retransmisje i błędy TX, wykorzystanie CPU oraz dostępną pamięć.
Null oznacza brak licznika, rozłączenie lub jego reset, a nie zero.
Negocjowana szybkość PHY nie jest przepustowością użytkową.

Dla porównania powtórz pomiar podczas spadku i podczas normalnego
transferu. Sprawdź połączenie z głównym routerem osobno przez LAN i
lokalny AP. Na komputerze dodatkowo wykonaj ping do 192.168.1.1 oraz
192.168.1.220 (w trybie Relay z tymi adresami). Jeśli spada szybkość PHY
lub rosną retransmisje, sprawdź zasięg i zakłócenia; jeśli CPU jest
blisko pełnego wykorzystania, sprawdź obciążenie i pracę pseudo-mostu.
Pomiary nie zastępują iperf między własnymi urządzeniami.

MR6400 V7 ma jedno radio 2,4 GHz; w Relay/WDS/WISP uplink i lokalny AP
dzielą czas radiowy. Lokalny klient Ethernet nie potrzebuje drugiej
transmisji przez radio. Pseudo-most relayd realizuje funkcje IPv4,
nie jest sprzętowym mostem; nie włączamy wymuszonego offloadu,
HT40, SQM ani restartów sieci w celu ukrycia problemu.
Nie łącz tego samego głównego routera kablem i bezprzewodowym pseudo-mostem.
Sprzętowy test w danej sieci pozostaje konieczny.
