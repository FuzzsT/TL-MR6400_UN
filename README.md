# TL-MR6400 V7 UN — OpenWrt LowRAM / LTE Lab

Experimental firmware for **TP-Link TL-MR6400 V7 only**, MT7628N, 64 MiB RAM, 16 MiB SPI NOR, ramips/mt76x8, mipsel_24kc.

The upstream V7 profile is [introduced here](https://github.com/openwrt/openwrt/commit/8ae035c1ab4e18bf7151644777939d3d9735f9d1), not in the checked 25.12.7 tag. This project uses official OpenWrt snapshot ImageBuilder, never patches the bootloader, radio calibration or modem firmware, and publishes **Actions artifacts only**. All builds are experimental until tested on actual V7 hardware.

- **LOWRAM FastBoot**: minimal LuCI, QMI and explicit web service enablement; boot speed not yet measured.
- **LOWRAM Headless**: upstream default packages and QMI/LTE stack, no extra web UI.
- **LITE-LuCI**: adds luci-light, luci-proto-qmi and a read-only health/modem dashboard, without package-manager UI.
- Bounded in-memory logging (64 KiB on default 128 KiB configuration), on-demand diagnostics and leak-trend sampling; no unattended restart, swap, or drop-caches.
- QMI modem capabilities, signal, serving system, LTE CA and cell information are queried only on demand. No arbitrary AT/QMI band-mask writes. Hardware and carrier determine permitted LTE bands and aggregation; Wi-Fi remains 2.4 GHz.
- SHA-256, profile, TP-Link header/size, package manifests, source provenance and overlay checks gate output.

See [Actions](https://github.com/FuzzsT/TL-MR6400_UN/actions) and [docs/INSTALL-PL.md](docs/INSTALL-PL.md). Never use a V4/V5 image or force an upgrade. Do not mix snapshot packages from different builds.
