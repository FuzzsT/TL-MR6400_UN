"""Adjust generated ImageBuilder inputs only for this remote-feed build."""
from pathlib import Path
import sys

root = Path(sys.argv[1])
packages = root / 'packages'
if not any(packages.glob('*.apk')) and not (packages/'packages.adb').exists():
    path = root/'Makefile'
    lines = path.read_text().splitlines(keepends=True)
    path.write_text(''.join(line for line in lines if line.strip().rstrip('\\').strip() != '--repository $(PACKAGE_DIR)/packages.adb'))

# Rootfs staging already supplies /dev. Keep the console pseudo-device.
path = root/'include/image.mk'
source = path.read_text()
path.write_text(source.replace("-p '/dev d 755 0 0' ", ''))
