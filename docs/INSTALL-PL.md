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
