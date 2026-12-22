# Diagnostyka wydajności AP LAN

Dotyczy TL-MR6400 V7 w trybie AP z uplinkiem LAN. Testy nie zmieniają konfiguracji.

## Porównanie A/B

1. Podłącz komputer bezpośrednio do głównego routera. Wyłącz Wi-Fi komputera na czas pomiaru przewodowego.
2. W PowerShell wykonaj `Get-NetAdapter | Format-Table Name, Status, LinkSpeed`, `ping 192.168.1.1 -n 30` oraz `Get-NetAdapterStatistics`. Zastąp adres rzeczywistą bramą.
3. Powtórz pomiary przez MR6400, używając tych samych kabli i komputera. Sprawdź również drugi kabel.
4. Na MR6400 wykonaj `boot-health --lan-test` oraz `ip -s link` przed i po pomiarze.
5. Opcjonalnie użyj iperf3 między dwoma własnymi komputerami w LAN: `iperf3 -s` na serwerze, `iperf3 -c ADRES_SERWERA -t 15` i `iperf3 -c ADRES_SERWERA -t 15 -R` na kliencie. Nie wystawiaj serwera do internetu.

## Interpretacja

- Port 100 Mb/s ogranicza TCP zwykle do około 90–95 Mb/s w dobrych warunkach.
- 10 Mb/s, half duplex lub rosnące liczniki błędów wymagają sprawdzenia kabla i portów.
- Utrata pakietów lub duży wzrost opóźnienia do bramy wskazują na problem lokalny, niekoniecznie DNS.
- Sprawdź członkostwo portów w mostku i stan STP. Nie wyłączaj STP bez sprawdzenia topologii i ryzyka pętli.
- W trybie AP serwer DHCP powinien działać na głównym routerze, a adres zarządzania AP musi być unikalny.
- Wynik DNS z samego AP nie jest pomiarem DNS klienta.

Nie wymuszaj prędkości portów ani nie zmieniaj VLAN w ciemno. Pomyślna kompilacja CI nie potwierdza wydajności fizycznego urządzenia.
