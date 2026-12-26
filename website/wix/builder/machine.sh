# Runs on the site's Wix machine: fetches the builder at one commit, builds and applies it. Usage: machine.sh <commit>
set -e
R=https://raw.githubusercontent.com/UnbrokenMango21/watershed-watch/$1/website/wix/builder
mkdir -p /tmp/ww && for f in lib.py build.py apply.mjs logo.svg media.json; do curl -sf -m 30 "$R/$f" -o /tmp/ww/$f || { [ $f = media.json ] && rm -f /tmp/ww/$f; }; done
python3 /tmp/ww/build.py /tmp/wwout && node /tmp/wwout/apply.mjs /tmp/wwout
