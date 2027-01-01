#!/bin/sh
set -eu
DEUSEDIX_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec python3 "$DEUSEDIX_DIR/linux/deusedix_linux.py" configure --desktop "$@"
