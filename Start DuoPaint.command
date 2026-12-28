#!/bin/bash
set -e
cd "$(dirname "$0")"
if [[ -f app/mac-launch.sh ]]; then cd app; fi
exec /bin/bash ./mac-launch.sh start
