# FastBoot Auto WiFi Failover — kontrolowana próba WISP

**Status: eksperymentalny.** Mechanizm wykonuje rzeczywistą próbę zmiany
profilu, lecz nie jest usługą uruchamianą przy starcie. Testy na fizycznym
TL-MR6400 V7 pozostają wymagane. Nie używać jako jedynego zdalnego dostępu
do routera; test przeprowadzać przez przewodowy LAN, mając kopię konfiguracji.

## Zakres

- WISP z jednym zarządzanym klientem Wi-Fi radio0; AP/WDS/LTE bez zmian.
- Trzy kolejne nieudane próbki ICMP, co 15 sekund; wybór pierwszego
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

## Ograniczenia
Rpcd apply zapisuje konfigurację do flash; rollback również może dokonać
zapisu. Dlatego nie ma pętli automatycznych prób ani autostartu, jest
maksymalnie jedna transakcja na wywołanie oraz minimum 60 s między
podejściami (stan w RAM). Po niekontrolowanym przerwaniu skryptu jego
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
4. Brak wszystkich sieci: jedna próba, rollback bez pętli restartów.
5. Utrata procesu podczas próby: obserwować niezależny timer rpcd.
6. Sprawdzić internet z klienta LAN i lokalnego AP, nie tylko z routera.
7. Wyłączenie failover oraz tryby AP/WDS: brak automatycznych zmian.

Testy hosta symulują UCI, rpcd i stan interfejsów; kontrakt ucode
jest testowany przez mock modułów, nie przez natywny interpreter.
Automatyczny powrót do preferowanej sieci, ciągły daemon i opcjonalne
LTE pozostają poza tym etapem.
