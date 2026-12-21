# TL-MR6400 V7 — instalacja i testy

**EKSPERYMENTALNE. Brak testu na fizycznym egzemplarzu.** Nie używaj na V1–V6, innych modelach ani innej rewizji sprzętowej. Dane kalibracji, bootloader i modem pozostają poza zakresem projektu. Zachowaj stock oraz kopię konfiguracji i możliwość fizycznego recovery.

## Artefakty
W GitHub Actions wybierz zakończony sukcesem build i wariant lowram-fastboot, luci-lite albo lowram-headless. Każdy ma osobny katalog, manifest pakietów, SHA256SUMS, PROVENANCE i raport walidacji.
- squashfs-tftp-recovery.bin: obraz wygenerowany przez oficjalny profil V7, z 128 KiB wstępu. Tylko właściwy tryb U-Boot TFTP. Nie podawaj sysupgrade jako recovery.
- squashfs-sysupgrade.bin: tylko istniejący zgodny OpenWrt, po weryfikacji modelu, kopii, sumy SHA-256 i sysupgrade -T. Nie używaj opcji Force.
- Nie instaluj przez fabryczny WWW bez potwierdzenia obsługi formatu.

Pierwszy transfer TFTP: sprawdź zachowanie U-Boot konkretnej rewizji, izolowany Ethernet, dokładną nazwę RRQ, IP serwera i klienta w logu Tftpd64/wireshark lub UART 3.3V / 115200 8N1. Nie przyjmuj w ciemno adresu lub nazwy z V1/V4/V5. Nie podłączaj VCC adaptera. Patrz [OpenWrt TFTP](https://openwrt.org/docs/guide-user/installation/installation_methods/u-boot_tftp_recovery) i [firmware TP-Link V7](https://www.tp-link.com/baltic/support/download/tl-mr6400/v7/).

## GUI
Warianty lowram-fastboot i luci-lite zawierają LuCI oraz włączają uhttpd i rpcd. Dostęp przez adres LAN routera, niezależnie od gotowości LTE. Czas rozruchu wymaga pomiaru sprzętowego.

## LTE
W LuCI Network > Interfaces dodaj QMI Cellular, wybierz rzeczywiście wykryty /dev/cdc-wdmX, APN operatora oraz właściwy PDP. Nie ustawiaj PIN w logach. Testuj automatyczny dobór sieci i LTE-only osobno. Moduł QMI upstream obsługuje tryby RAT; nie jest to selekcja poszczególnych pasm LTE. CA zależy od fizycznego modemu i sieci. Nie wymuszamy masek pasm ani nie zmieniamy firmware modemu.

## Diagnostyka RAM i LTE
- SSH: mr6400-health
- SSH: mr6400-modem (nie uruchamiaj podczas ponownego łączenia modemu)
- SSH: mr6400-memwatch 120 30 — 120 próbek co 30 s, CSV na standardowym wyjściu, bez zapisów flash.
- LuCI: Status > MR6400 Health & LTE. Brak automatycznego odpytywania.
- Kontroluj MemAvailable, Slab/SUnreclaim, liczbę procesów, obciążenie i OOM w spoczynku oraz pod obciążeniem. Cache może rosnąć legalnie; sam wzrost zużycia nie potwierdza wycieku.
- Testy sprzętowe: 24 h i 72 h, ruch LAN/Wi-Fi/LTE, utrata i powrót zasięgu, restart, odłączenie Ethernet, IPv4/IPv6, DHCP, konfiguracja QMI i dostęp do panelu. Porównuj LOWRAM z LuCI-Lite. Zapisz wyniki i logi bez IMSI/IMEI/ICCID/PIN.

Zachowaj standardowe zabezpieczenia firewall/SSH/WWW i ustaw hasło. Wi-Fi 2.4 GHz; nie ma programowej możliwości dodania 5 GHz. Wersja snapshot wymaga pakietów dokładnie z danego builda; nie aktualizuj losowo pojedynczych kmodów.

## Prosty panel i Wi-Fi

Wybierz luci-lite dla polskich tłumaczeń LuCI i DDNS albo lowram-fastboot dla mniejszego obrazu. Oba zawierają prosty panel po polsku. Połącz się przez LAN, wpisz adres routera w przeglądarce i wybierz „Otwórz prosty panel”. Najpierw ustaw hasło administratora. Powrót z LuCI przez Status → Prosty panel. W prawym górnym rogu jest skrót do pełnego OpenWrt.

- Przy standardowej wyłączonej konfiguracji OpenWrt 2,4 GHz instalator GUI uruchamia MR6400-V7 z losowym kluczem WPA2. Odczytaj go przez LAN w Wi-Fi → Sieci i skanowanie → Edytuj → Zabezpieczenia sieci. Zmienione SSID i szyfrowanie pozostają bez zmian. Zachowana konfiguracja identyczna z fabrycznym szablonem OpenWrt też spełni warunki aktywacji.
- Internet pokazuje stan trasy WAN i liczniki. Opcjonalny test wysyła jeden ping do 1.1.1.1. Brak odpowiedzi nie przesądza o awarii.
- SIM pokazuje dane sieci, sygnał i liczniki interfejsów QMI. Nie są to dane rozliczeniowe operatora. LTE wymaga właściwego APN i konfiguracji interfejsu. Panel nie próbuje odgadywać PIN.
- SMS wymaga ustawionego hasła root i obsługi WMS w modemie. Wybierz Kartę SIM lub Modem ponownie, aby sprawdzić nowe wiadomości. Części długich SMS są wyświetlane osobno. Przy wysyłaniu sprawdź podgląd po zamianie polskich liter. Limit wynosi 159 znaków z ograniczonego alfabetu GSM. Koszt zależy od taryfy. Po utracie potwierdzenia nie ponawiaj w ciemno. Dane SMS trafiają do procesu uqmi i mogą być chwilowo widoczne administratorowi systemu.
- DDNS otwiera konfigurator LuCI. Wybierz no-ip.com, wpisz dane DDNS, włącz HTTPS z weryfikacją certyfikatu, wybierz interfejs i włącz usługę. Sprawdź wynik aktualizacji w LuCI. CGNAT może uniemożliwić połączenia przychodzące. Nie wystawiaj panelu na WAN.

Przed normalnym użyciem sprawdź na V7 skanowanie, odczyt SMS, wysyłkę na własny numer, zachowanie po restarcie i aktualizację DDNS. Wersja headless pomija panel i inicjalizację Wi-Fi.

## Setup, DNS i dwa łącza

W LuCI otwórz Status → Setup • Tryb pracy lub Status → DNS. No-IP jest wyłącznie w Usługi → Dynamic DNS. Jeśli przeglądarka nadal pokazuje dawny widok, odśwież stronę przez Ctrl+F5 i sprawdź wersję obrazu. Przed zmianami zrób kopię konfiguracji. Kreator przygotowuje zmiany UCI do przeglądu w LuCI. Wybierz zwykłe „Zapisz i zastosuj” z kontrolą połączenia lub wycofaj zmiany. Nie stosuj bez sprawdzenia.

- Router używa WAN i wyłącza automatyczny start QMI.
- AP korzysta z adresu LAN podanego w kreatorze. Wybierz wolny adres LAN w podsieci głównego routera poza jego pulą DHCP. Połącz LAN z LAN po wyłączeniu serwera DHCP. Port WAN pozostaje oddzielny. Powrót do routera przywraca ustawienia DHCP i RA zapamiętane przez kreator.
- Awaryjna SIM używa mwan3 dla IPv4. Przy standardowej konfiguracji WAN kreator ustawia metryki tras 10 i 20, włącza QMI w strefie WAN i tworzy regułę preferującą kabel. Wpisz właściwy APN. PIN ustaw wcześniej w LuCI. Utrata połączenia może przerwać trwające sesje.
- Pomocnicza SIM rozdziela nowe połączenia IPv4 między WAN i LTE z wagami 3 i 1. Nie sumuje przepustowości jednego pobierania. Oba tryby testują dostęp do 1.1.1.1 i 9.9.9.9. Mogą naliczać opłaty za transmisję. Sprawdź status mwan3, odłącz i ponownie podłącz kabel WAN. IPv6 pozostaje poza polityką przełączania.
- DNS zmienia przekazywanie zapytań w dnsmasq. Własne reguły wymagają edycji w LuCI. DDNS służy do aktualizacji nazwy hosta, np. No-IP.

## Połączenie z głównym routerem i diagnostyka DNS

W Setup można też wybrać router z samą SIM, AP przez Wi-Fi WDS oraz WISP. Po wybraniu WDS lub WISP uruchamia się skan 2,4 GHz. Wybierz sieć WPA2-Personal, sprawdź BSSID i podaj hasło. Skan może na moment przerwać transmisję. Zachowaj kabel LAN do konfiguracji. Nie podłączaj jednocześnie mostu WDS i łącza LAN do głównego routera.

- Jedna podsieć przez kabel lub WDS. Przykład dla maski /24 to brama 192.168.1.1 i MR6400 pod 192.168.1.220. Najpierw sprawdź, czy adres jest wolny, i wyłącz go z puli DHCP głównego routera. Adres wpiszesz w kreatorze. Po zmianie otwórz nowy adres, potwierdź zmianę w LuCI i odnów dzierżawę DHCP. DHCP klientów i DNS pochodzą z głównego routera. WDS wymaga współpracy obu urządzeń w trybie czteroadresowym. AP i klient współdzielą kanał, więc kabel zwykle da lepszą przepustowość.
- WISP nie wymaga WDS. MR6400 pobiera adres z Wi-Fi głównego routera i routuje ruch z osobnej sieci, np. 192.168.2.1/24. Przejście z AP lub WISP do zwykłego routera przywraca poprzednią adresację LAN. Odłącz uplink LAN przed ponownym włączeniem serwera DHCP.
- Tryb SIM wyłącza autostart WAN i WAN6. W trybach z SIM i WISP kreator włącza dostosowanie MSS dla TCP w strefie WAN. Nie wymusza stałej wartości MTU.
- W zakładce DNS przycisk „Sprawdź DNS” wykonuje dwa zapytania o example.org, lokalnie i do 1.1.1.1. Jeśli działa tylko drugi test, sprawdź konfigurację dnsmasq i wybierz ręczny serwer DNS. Jeśli nie działa żaden, sprawdź bramę, aktywną trasę WAN i łączność IP. Test nie mierzy szybkości ani nie wyklucza problemu z DNS w systemie klienta.

## Brak Wi-Fi po restarcie

Podłącz komputer kablem do LAN. Otwórz aktualny adres zarządzania, następnie Prosty panel → Wi-Fi. Sprawdź stan radia, zapisaną sieć i kanał. Skan ponawia próbę do trzech razy. Zachowane ustawienia starszej wersji nie zmienią się samoczynnie.

1. W przypadku połączenia WDS lub WISP z kreatora wybierz „Wybieraj kanał i punkt automatycznie”. Zapisz i zastosuj. Usunięta zostanie blokada BSSID. Nazwa i hasło pozostaną.
2. Jeśli nadal brak sieci, wstrzymaj klienta Wi-Fi, zastosuj i ponów skan przez LAN. Na czas wstrzymania nie działa internet z Wi-Fi. Wznów klienta albo wybierz nową sieć w Setup. Przy zmianie sieci upewnij się, że adresy w kreatorze są poprawne.
3. Dla interfejsów utworzonych ręcznie użyj „Sieci i skanowanie” w LuCI. Nie wyłączaj lokalnego AP podczas diagnozowania klienta.

Nowe profile szukają sieci po SSID na automatycznym kanale. W przypadku wielu punktów o tej samej nazwie można wybrać blokadę konkretnego BSSID.

## Zapisane Wi-Fi łączy się, lecz klienci nie mają internetu

W Prostym panelu sprawdź „Połączenie urządzeń” i uruchom „Sprawdź internet”. Wyniki dotyczą samego MR6400. Na komputerze sprawdź też adres, bramę i DNS poleceniem ipconfig /all.

Jeśli WDS nie przepuszcza ruchu, połącz komputer kablem z LAN MR6400, odłącz ewentualny kabel między routerami i wybierz Setup → Router • internet z Wi-Fi (WISP). Przy profilu utworzonym przez kreator zaznaczone będzie użycie zapisanej sieci. Dla głównego routera 192.168.1.1/24 możesz użyć 192.168.2.1/24 na MR6400. WISP uruchamia własny DHCP i NAT. Wybierz zwykłe Zapisz i zastosuj, odnów połączenie komputera i potwierdź zmianę pod nowym adresem. Sprawdź dzierżawę mrwifi i bramę. Jeżeli potrzebujesz jednej podsieci bez WDS, użyj AP LAN do LAN.

## SMS i instalacja eSIM

SMS pokazuje obie pamięci kolejno. Po zaakceptowaniu odpowiedzi przez modem panel zachowuje otwartą wiadomość, aktualizuje listy i pokazuje lokalną kopię w sekcji Wysłane. Kolejne przychodzące SMS-y sprawdzisz przez Odśwież obie pamięci. Do 20 kopii z panelu jest przechowywanych w RAM routera do restartu lub wyczyszczenia przez administratora. Nie stanowią potwierdzenia doręczenia.

TL-MR6400 V7 ma slot Nano-SIM. Instalacja wymaga zgodnej wymiennej eUICC, modemu udostępniającego operacje eUICC przez QMI, połączenia z internetem i kodu od operatora. Zwykła karta SIM nie wystarczy. Funkcja eksperymentalna.

1. W SIM wybierz Sprawdź eUICC. Jeśli test nie wykrywa karty, nie zużywaj kodu aktywacyjnego.
2. Połącz się przez SSH z aktualnym adresem LAN routera. Uruchom mr6400-esim check, następnie mr6400-esim install.
3. Podaj pełny ciąg LPA z kodu QR w ukrytym polu terminala. Potwierdź przez TAK. Nie przesyłaj kodu w logach. Podczas pobierania administratorzy z dostępem do listy procesów mogą zobaczyć argumenty lpac.
4. Sprawdź lpac profile list. Instalator nie przełącza profili. Aktywacja przez lpac profile enable ICCID może odłączyć dotychczasowe LTE, więc pracuj przez LAN. Jeśli operator wymaga dodatkowego kodu potwierdzenia, skorzystaj z narzędzia operatora.

## Zmiana adresu panelu i powrót przez LAN

Przy zmianie adresu w Setup wybierz zwykłe „Zapisz i zastosuj”. Zostaw kartę otwartą. Panel po potwierdzeniu przyjęcia zmian przez LuCI sprawdza nowy prywatny adres na dotychczasowym porcie i protokole. Po wykryciu obrazu MR6400 otwiera prosty panel. Zaloguj się od razu. Sesja i token nie są przenoszone. Jeżeli przeglądarka zablokuje połączenie lub stosujesz inny certyfikat, otwórz nowy adres ręcznie przed upływem czasu wycofania.

AP i WDS opcjonalnie dodają drugi adres LAN 169.254.64.1/16. Opcja domyślnie zaznaczona w kreatorze nie zmienia wcześniejszych instalacji. Wyłącz ją, jeśli ten adres jest już zajęty. Przy braku DHCP podłącz komputer bezpośrednio do LAN, wyłącz Wi-Fi komputera i ustaw Ethernet na 169.254.64.2 z maską 255.255.0.0 bez bramy. Otwórz http://169.254.64.1/ i po zakończeniu przywróć DHCP komputera. To dodatkowy adres LAN, nie oddzielna sieć zarządzania.

W Prosty panel → SIM → Internet mobilny wpisz APN operatora i wybierz IPv4, IPv4 + IPv6 lub IPv6. Zapisz APN i zatwierdź w LuCI. Dla nowego profilu wybierz następnie tryb z SIM w Setup. Zmiana APN aktywnego profilu QMI może chwilowo przerwać połączenie.
