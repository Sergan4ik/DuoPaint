#!/bin/bash
set -eu
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
umask 077
case "$(uname -m)" in
    arm64) arch=arm64 ;;
    x86_64) arch=x64 ;;
    *) echo "Unsupported Mac architecture."; exit 1 ;;
esac
runtime="./runtime/node-$arch"
if [[ ! -f "$runtime" ]]; then
    # Developer checkout without the bundled runtimes.
    if ! command -v node >/dev/null; then
        echo "Use the packaged DuoPaint Mac download or install Node.js and run npm ci."
        exit 1
    fi
    runtime=node
fi
case "$1" in
    start)
        "$runtime" launch.js start
        url="http://127.0.0.1:${DUOPAINT_PORT:-4317}/"
        echo "DuoPaint is running at $url"
        echo "You can close Terminal. Use Stop DuoPaint.command when finished."
        /usr/bin/open "$url"
        ;;
    stop)
        "$runtime" launch.js stop
        echo "DuoPaint stopped."
        ;;
    *) echo "Expected start or stop."; exit 1 ;;
esac
