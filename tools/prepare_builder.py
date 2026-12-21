"""Prepare the official snapshot ImageBuilder for a clean CI workspace."""
from pathlib import Path
import sys

root = Path(sys.argv[1])
# The bundled LibreSSL cannot load Ubuntu's OpenSSL 3 provider modules.
# Supply standard tool defaults only to the ImageBuilder subprocess.
(root/'host-openssl.cnf').write_text('[req]\ndistinguished_name = req_dn\n[req_dn]\n')

# ImageBuilder runs "apk add --initdb" BEFORE generating packages.adb.
# package_install runs in a new make process which sees the signed index.
path = root/'Makefile'
source = path.read_text()
repo = '--repository $(PACKAGE_DIR)/packages.adb'
if repo not in source:
    raise RuntimeError('Review ImageBuilder local repository declaration')
source = source.replace(repo, '$(if $(wildcard $(PACKAGE_DIR)/packages.adb),'+repo+')')
path.write_text(source)

# Only provide the pseudo-directory when staging has not created /dev.
path = root/'include/image.mk'
source = path.read_text()
dev = "-p '/dev d 755 0 0'"
path.write_text(source.replace(dev, '$(if $(wildcard $(TARGET_DIR)/dev),,'+dev+')'))
