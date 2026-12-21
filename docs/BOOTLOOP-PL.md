# TL-MR6400 V7 — incydent bootloop

Zgłoszono cykliczny restart po TFTP Recovery z kompilacji 50924128685 (commit 697d74bc89e928454a7cc0ddb6a56c177ab56fe2). Nie zaleca się ponownego flashowania tych obrazów. Poprawna suma SHA-256 nie potwierdza rozruchu sprzętowego.

## Diagnostyka bez zapisu

Uruchom Tftpd64 z pustym katalogiem i dotychczasowym adresem Ethernet. Zapisz RRQ, nazwę pliku, adres klienta oraz czas między restartami. Nie udostępniaj pliku recovery do czasu potwierdzenia zgodności sprzętu i procedury.

## Kryteria obrazu kontrolnego SafeBoot

- Oficjalny profil tplink_tl-mr6400-v7, ramips/mt76x8.
- Zweryfikowany ImageBuilder, bez własnego FILES/overlay i bez dodatkowych pakietów.
- Bez zmian bootloadera, partycji i konfiguracji startowej.
- Porównanie z oficjalnym obrazem dla tej samej rewizji.
- Oddzielna walidacja formatu TFTP oraz test rozruchu na sprzęcie przed rekomendacją.

Przyczyna awarii pozostaje niepotwierdzona. Nie traktować sukcesu CI jako potwierdzenia działania na routerze.
