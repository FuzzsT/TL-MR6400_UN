# Wi-Fi Relay/AP + LAN — jedna podsieć
Dla głównego routera 192.168.1.1/24 i MR6400 pod 192.168.1.220 wybierz
Status → Setup → **AP • Wi-Fi Relay, jedna sieć (bez WDS)**.
Zwykły klient STA korzysta z relayd: pseudo-most IPv4, a nie transparentny
most Ethernet/WDS. Pakiety IPv6, część multicastu, protokoły nie-IP i
sieci z izolacją klientów mogą nie działać. Używaj z zaufanym AP, bo
uplink jest członkiem strefy LAN (dostęp do usług LAN, także SSH).
Nie dodajemy reguł otwierających klasyczny WAN ani nie wyłączamy firewalla.

1. Zabezpiecz kopię ustawień, odłącz kabel do głównego routera, połącz PC
   bezpośrednio kablem LAN z MR6400. Ustaw hasło administratora.
2. Upewnij się, że 192.168.1.220 jest wolny i wyłączony z puli DHCP głównego
   routera. Nie używaj adresu bramy 192.168.1.1 dla MR6400.
3. Wybierz zapisany profil lub zeskanuj główne Wi-Fi 2,4 GHz. Wpisz jego
   hasło i wybierz/utwórz zabezpieczony lokalny AP.
4. Adres zarządzania: 192.168.1.220; brama: 192.168.1.1. Kreator tworzy
   statyczny interfejs mr_relay_wan i mr_relay. Awaryjny LAN pozostaje
   w osobnej podsieci 192.168.2.1/24 (192.168.3.1 przy bramie 192.168.2.x).
   Lokalny DHCP/RA jest wyłączony, DHCP IPv4 zapewnia główny router.
5. Przejrzyj zmiany i wybierz standardowe Zapisz i zastosuj. Renew DHCP
   na PC, następnie otwórz http://192.168.1.220 i potwierdź zmianę LuCI.
   Jeśli główna sieć jeszcze nie działa, użyj awaryjnego LAN poniżej.
   Nie stosuj wymuszonego zapisu bez działającej ścieżki administracyjnej.
6. Sprawdź http://192.168.1.1 z rzeczywistego klienta LAN i AP, dzierżawę
   DHCP, dostęp do internetu i http://192.168.1.220 z obu stron.
   Jeśli główny AP blokuje komunikację klientów, samo relayd tego nie ominie.

## Brak WWW — dostęp awaryjny
Odłącz pozostałe kable i Wi-Fi komputera. Podłącz LAN, ustaw ręcznie IPv4
192.168.2.10, maskę 255.255.255.0, bramę i DNS pozostaw puste.
Otwórz http://192.168.2.1 (dla LAN 192.168.3.1 użyj 192.168.3.10).
Po odzyskaniu połączenia przywróć automatyczny DHCP na komputerze.

Jeżeli nie wybrano Relay: w AP/WDS użyj statycznego 192.168.1.10 i
http://192.168.1.220; w WISP użyj aktualnego oddzielnego adresu LAN,
domyślnie 192.168.2.1. Po czystej instalacji (tryb router) standardowy
adres OpenWrt to 192.168.1.1 — konfiguruj na izolowanym LAN.

Przez SSH pod *aktualnym adresem LAN*, jako administrator:
    mr6400-access-check
    logread -e mr6400-access-check
    /etc/init.d/uhttpd enabled
    /etc/init.d/uhttpd restart
    /etc/init.d/rpcd restart

Test WWW sprawdza odpowiedź HTTP na rzeczywiście przypisanym lokalnym IP,
nie potwierdza dostępności z innego urządzenia ani poprawnego logowania.
Test ICMP do bramy może nie dostać odpowiedzi, jeśli brama blokuje ping.
Firewall sprawdzany jest na poziomie konfiguracji UCI. WISP nadal ma
oddzielny test aktywnych reguł nftables. Nie ma automatycznego nadpisywania
niestandardowych reguł ani wyłączania firewalla. Tryb AP dołącza osobny
port WAN do LAN tylko przy jednoznacznym urządzeniu i istniejącym moście.

## Aktualizacja
Zachowanie starych ustawień podczas sysupgrade zachowuje stary tryb.
Nowy Relay trzeba wybrać w kreatorze. Czysta instalacja resetuje ustawienia
i używa domyślnego IP OpenWrt. Nigdy nie flashuj przed potwierdzeniem
zgodności sprzętu V7 i sysupgrade -T. Obraz eksperymentalny, testy hosta
nie zastępują fizycznego sprawdzenia sprzętu i głównego punktu Wi-Fi.
