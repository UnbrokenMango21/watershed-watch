# One command for the Wix machine: build this commit, check it, keep the preview current.
set -e; bash /tmp/machine.sh $1 >/dev/null; npx wix origami upload-media --json 2>&1 | tail -1 | cut -c1-900
grep -rhoE "name\"?: ?\"[a-z_0-9]+\.jpg\"" /dev/null || true
yarn lint 2>&1 | grep -E " error |rules failed" | cut -c1-330 | head -20; yarn tsc 2>&1 | grep -E "error" | head; site-preview | tail -1
