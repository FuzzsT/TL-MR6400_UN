# FastBoot Auto WiFi Failover — nadzorowana automatyka WISP

**Status: eksperymentalny.** Mechanizm wykonuje rzeczywistą próbę zmiany
profilu i zawiera opcjonalną usługę procd (domyślnie bez automatycznych
zmian). Testy na fizycznym
TL-MR6400 V7 pozostają wymagane. Nie używać jako jedynego zdalnego dostępu
do routera; test przeprowadzać przez przewodowy LAN, mając kopię konfiguracji.

## Zakres

- WISP z jednym zarządzanym klientem Wi-Fi radio0; AP/WDS/LTE bez zmian.
- Ręczna próba: trzy kolejne nieudane próbki ICMP, co 15 sekund.
  Usługa automatyczna wymaga dodatkowo dwóch nieudanych próbek co 30 s
  (co najmniej 90 s między pierwszą i ostatnią próbką). Wybór pierwszego
  kwalifikującego się profilu według priorytetu 1–999 (domyślnie 100).
- Oba interfejsy muszą należeć wyłącznie do istniejącej strefy WAN;
  profil zapasowy musi być DHCP, nieaktywny i mieć jednoznaczny SSID.
- Prywatna sesja UCI rpcd, bez przekazywania hasła w argumentach procesu.
- Zmiana wyłącznie zarządzanego STA i flag auto dwóch interfejsów.
  Nie tworzy stref WAN, nie edytuje LAN, firewall, gości, DHCP LAN,
  NAT ani konfiguracji lokalnego AP.
- Potwierdzenie dopiero po dwóch kolejnych próbach, w których
  docelowy profil jest aktywny, ma adres IPv4, trasę domyślną przez jego
  urządzenie i odpowiada co najmniej jeden z dwóch adresów ICMP.
- Brak potwierdzenia oznacza żądanie rollback rpcd. Niezależny od skryptu
  timer rpcd (120 s) ma cofnąć konfigurację po utracie procesu, pod
  warunkiem że działa rpcd i system nie stracił zasilania.

## Tryb testowy (po weryfikacji obrazu oraz kopii konfiguracji)
Nie edytować równolegle ustawień w LuCI ani przez SSH; skrypt sprawdza
globalne i sesyjne zmiany, stan snapshotów oraz sumy konfiguracji,
ale nie oferuje globalnego blokowania wszystkich administratorów.

1. Za pomocą panelu zapisać co najmniej dwa poprawnie działające profile
   Wi-Fi WISP. Jeden aktywny, drugi nieaktywny, oba w wyłącznej strefie WAN.
2. Przez przewodowy LAN połączyć się z SSH jako administrator.
3. Jawnie włączyć mechanizm (domyślnie wyłączony):
   ```sh
   uci set mrsetup.main.failover=1
   uci commit mrsetup
   ```
4. Polecenia bez zmiany konfiguracji:
   ```sh
   mr6400-failover-candidates
   mr6400-failover-stage wifi2
   ```
   Zastąpić wifi2 rzeczywistą nazwą kandydata. Staging tylko podgląda
   prywatne zmiany.
5. Kontrolowana, jednorazowa próba automatycznego wyboru:
   ```sh
   mr6400-failover-run --once
   ```
   Jeżeli trzy pomiary wykażą awarię, skrypt wybierze najlepszego
   kwalifikującego się kandydata. Nie próbuje kolejnych profili po błędzie.
   `confirmed` oznacza potwierdzoną transakcję rpcd, `rolled-back` oznacza
   zweryfikowany powrót nazwy profilu w UCI. Stan internetu i klientów LAN
   należy osobno sprawdzić. `rollback unconfirmed` wymaga kontroli przez LAN.
6. Wyłączenie po zakończeniu testów:
   ```sh
   uci set mrsetup.main.failover=0
   uci commit mrsetup
   ```

## Eksperymentalna usługa automatyczna — dopiero po teście jednorazowym

Dwa niezależne przełączniki UCI muszą mieć wartość 1 i tryb musi być WISP.
Włączenie usługi przy starcie jest osobną, jawną decyzją administratora.
Po udanej próbie ręcznej, mając przewodowy dostęp LAN oraz kopię ustawień:

```sh
uci set mrsetup.main.failover=1
uci set mrsetup.main.autofailover=1
uci commit mrsetup
/etc/init.d/mr6400-failover start
```

Dopiero po sprawdzeniu działania usługi na urządzeniu można wybrać autostart:

```sh
/etc/init.d/mr6400-failover enable
```

Sprawdzenie stanu budżetu i logów (bez hasła i bez zapisywania do flash):

```sh
mr6400-failover-budget state
logread -e mr6400-failover
```

- `ready`: można rozpocząć okno obserwacji.
- `cooldown`: od ostatniej automatycznej transakcji minęło mniej niż 900 s.
- `exhausted`: trzy automatyczne próby wykorzystane w bieżącym rozruchu.
- Uszkodzony stan budżetu i niepewny wynik rollback zatrzymują pracownika.
- W tej samej sesji rozruchowej ponowny start usługi nie zeruje budżetu.
  Nie usuwać ręcznie pliku budżetu podczas pracy.
- Priorytet wybiera najlepszy niepróbowany kierunek profil aktywny → zapasowy.
  Na ten sam kierunek nie przełącza ponownie w ramach jednego rozruchu.
- Brak kwalifikującego się kandydata nie zapisuje konfiguracji; odczekuje 60 s.
- W trybie zdrowym pomiary wykonywane są w oknach co około 15 s.
- Nie ma respawn ani automatycznego powrotu do sieci preferowanej.
  Po zmianie trybu lub wyłączeniu flag pracownik kończy działanie.
  Po ponownym włączeniu uruchomić usługę ręcznie.

Wyłączenie i zatrzymanie (również przed edycją konfiguracji):

```sh
uci set mrsetup.main.autofailover=0
uci set mrsetup.main.failover=0
uci commit mrsetup
/etc/init.d/mr6400-failover stop
/etc/init.d/mr6400-failover disable
```

Jeżeli transakcja trwa, zatrzymanie przekazuje sygnał do skryptu próbnego;
ten żąda rollback, gdy transakcja jest uzbrojona. Natywny timer rpcd
pozostaje zabezpieczeniem awaryjnym. Nie odłączać zasilania w trakcie.
Ustawienie flag lub włączenie autostartu nie zastępuje testu fizycznego.

## Ograniczenia
Rpcd apply zapisuje konfigurację do flash; rollback również może dokonać
zapisu. Automatyczna usługa ma stały limit 3 podejść na rozruch oraz
minimum 900 s między podejściami. Budżet to rezerwacje prób, nie licznik
fizycznych zapisów NAND/NOR; resetuje się po restarcie urządzenia.
Ręczny tryb --once nadal wykonuje maksymalnie jedną transakcję na
wywołanie i ma ogólny odstęp co najmniej 60 s między podejściami. Po niekontrolowanym przerwaniu skryptu jego
blokada może wymagać restartu routera. Nie usuwać jej w trakcie
aktywnego rollbacku. Jeden moduł radiowy STA/AP oznacza możliwość
krótkiej przerwy Wi-Fi. ICMP nie dowodzi pełnej dostępności DNS/HTTPS,
ani osiągalności internetu przez LAN. Nie ma gwarancji rollback po
awarii rpcd, zaniku zasilania lub równoległym zatwierdzeniu zmian przez
innego administratora.

## Testy odbiorcze na urządzeniu
1. Rozruch bez dostępnego Wi-Fi: panel LAN pozostaje dostępny.
2. Hotspot z poprawnym DHCP, lecz bez internetu: nie oznaczać jako sprawny.
3. Utrata preferowanej sieci: przejście do kolejnej, bez restartu.
4. Brak wszystkich sieci: rollback, odstęp 900 s, maks. trzy automatyczne próby.
5. Utrata procesu podczas próby: obserwować niezależny timer rpcd.
6. Sprawdzić internet z klienta LAN i lokalnego AP, nie tylko z routera.
7. Wyłączenie failover oraz tryby AP/WDS: brak automatycznych zmian.
8. Zatrzymanie usługi i ponowne uruchomienie: budżet pozostaje w RAM,
   a zatrzymanie w trakcie próby inicjuje rollback.

Testy hosta symulują UCI, rpcd i stan interfejsów; kontrakt ucode
jest testowany przez mock modułów, nie przez natywny interpreter.
Automatyczny powrót do preferowanej sieci, przełącznik w LuCI i opcjonalne
LTE pozostają poza tym etapem. Nie zweryfikowano natywnego rpcd/procd
na routerze.
