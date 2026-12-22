# FastBoot Auto WiFi Failover

Status: implementacja częściowa. Nie uruchamiać automatycznej zmiany sieci na podstawie samego wyniku ping routera.

## Warunki aktywacji
- Wyłącznie jawnie włączony WISP, bez oczekujących zmian UCI.
- Jeden zarządzany klient radio0; nie zmieniać konfiguracji lokalnego AP.
- Sprawdzić adres DHCP, bramę, trasę i test internetu związany z aktywnym uplinkiem.
- Trzy kolejne błędy, odstęp 15 s, minimum 60 s między próbami zmiany.
- Nie nadpisywać stref gościnnych ani ręcznych reguł.
- Nie zapisywać cyklicznie konfiguracji do flash; nie zapisywać haseł w logach.
- Zachować dostęp LAN i możliwość ręcznego wyłączenia automatyki.
- LTE tylko po jawnej konfiguracji APN i zgodzie na użycie danych mobilnych.

## Testy odbiorcze na urządzeniu
1. Rozruch bez dostępnego Wi-Fi: panel LAN pozostaje dostępny.
2. Hotspot z poprawnym DHCP, lecz bez internetu: nie oznaczać jako sprawny.
3. Utrata preferowanej sieci: przejście do kolejnej, bez restartu.
4. Brak wszystkich sieci: ograniczone próby, bez pętli restartów.
5. Powrót preferowanej sieci: kontrolowany powrót bez ciągłego przełączania.
6. Sprawdzić internet z klienta LAN i lokalnego AP, nie tylko z routera.
7. Wyłączenie failover oraz tryby AP/WDS: brak automatycznych zmian.

Nie potwierdzono powyższych testów sprzętowych. Obecny helper decyzji nie przełącza interfejsów.
