# Wi-Fi → AP + LAN (WISP)

Tryb routowany: główny punkt dostępowy Wi-Fi → klient STA radio0 →
WAN DHCP i NAT/firewall → lokalny AP radio0 oraz Ethernet LAN.
Nie jest to przezroczysty most WDS. Lokalna sieć ma własne DHCP i musi
mieć inną podsieć niż główny router. Jeden moduł radiowy 2,4 GHz
współdzieli kanał z uplinkiem; chwilowe przerwy i niższa przepustowość
są możliwe.

## Kreator
1. Wykonaj kopię konfiguracji i korzystaj z przewodowego LAN; odłącz
   kabel łączący z głównym routerem. W panelu wybierz tryb
   **Wi-Fi → AP + LAN • internet z innego AP (WISP)**.
2. Jeśli masz zapisane profile, wybierz jeden z listy albo skanuj
   nową sieć. Jeśli nie ma profilu ani istniejącego klienta, skan
   2,4 GHz uruchamia się automatycznie. Skan obsługuje WPA2-Personal.
   Jeżeli radio jest wyłączone, włącz je w zakładce Wi-Fi przez LAN.
3. Dla nowej sieci wpisz klucz WPA2 (8–63 znaki ASCII lub 64 znaki hex).
   Poprawność formatu nie potwierdza hasła. Aby poprawić zapisane
   hasło, wybierz sieć ze skanu i wpisz nowe.
4. Wybierz zabezpieczony lokalny AP lub ustaw jego osobną nazwę i hasło.
   Jeżeli nie ma AP LAN, kreator utworzy jeden. Nie zmienia sieci
   gościnnych. Lokalny SSID powinien być inny niż głównego AP.
5. Ustal adres LAN w innej podsieci /24 (np. 192.168.2.1, gdy główny
   router ma 192.168.1.1). Kreator sprawdza konflikty stref/firewalla,
   zachowuje istniejące profile, aktywuje DHCP, NAT i forwarding LAN→WAN.
   Własne nietypowe reguły lub ograniczenia NAT wymagają osobnej kontroli.
6. Użyj **Przejrzyj zmiany** i standardowego Zapisz i zastosuj LuCI.
   Po zmianie adresu połącz się z nowym adresem routera przewodowo.
7. Otwórz ponownie Setup lub Wi-Fi. Diagnostyka zastosowanego WISP
   uruchamia się automatycznie; jest też przycisk ręcznego testu.

## Diagnostyka
- Uwierzytelnienie: WPA COMPLETED i rzeczywisty SSID zgodny z profilem.
  Brak połączenia nie dowodzi błędnego hasła: możliwe są zasięg, kanał,
  niezgodne zabezpieczenia lub niedostępny AP. Nie ma testu hasła offline.
  Potwierdzenie dotyczy bieżącej sesji WPA po zastosowaniu ustawień.
- DHCP i trasa: IPv4 oraz domyślna trasa na urządzeniu uplinku; ICMP
  jest wysyłany z tego urządzenia, a nie z innego WAN.
- LAN i AP: stan IPv4 LAN, konfiguracja DHCP LAN, stan lokalnego hostapd.
- Firewall: kontrola wyłącznego przypisania do LAN/WAN, maskarady,
  forwarding LAN→WAN, a po zestawieniu łącza również strukturalna
  kontrola ścieżki nftables z rzeczywistym urządzeniem WAN.
- Po zdarzeniu ifup zarządzanego WISP test uruchamia się w tle
  i zapisuje zwięzły wynik bez SSID i haseł do logu systemowego.
  `logread -e mr6400-wisp-check`, `mr6400-wisp-check` (SSH).

Diagnostyka jest tylko do odczytu. Nie wyłącza firewalla, nie nadpisuje
reguł, nie przeprowadza rozłączającego testu hasła przed zastosowaniem
i nie obiecuje automatycznego rollback na podstawie samego wyniku.
Standardowy rollback LuCI zabezpiecza dostęp administracyjny.
Kontrola nftables jest ograniczona do typowej ścieżki fw4 i nie dowodzi
przejścia pakietu przez wszystkie niestandardowe reguły. Sprawdź dostęp
do internetu na rzeczywistym kliencie Ethernet i lokalnego AP.
ICMP nie potwierdza DNS, HTTPS ani braku captive portalu.

Firmware eksperymentalny: testy hosta symulują stan sprzętu, RPC,
nftables i hotplug. Testy fizyczne TL-MR6400 V7 pozostają wymagane.
