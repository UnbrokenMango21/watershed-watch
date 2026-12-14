#!/usr/bin/env bash
# Disposable, loopback-only Chrome acceptance test. Requires Node 24, Java 21+, Chrome,
# and npm ci in the root, web and tests/collector directories. No cloud credentials.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
export GCLOUD_PROJECT=demo-watershed-collector GOOGLE_CLOUD_PROJECT=demo-watershed-collector
unset GOOGLE_APPLICATION_CREDENTIALS FIREBASE_TOKEN
export NEXT_PUBLIC_FIREBASE_API_KEY=demo-only-key
export NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=demo-watershed-collector.firebaseapp.com
export NEXT_PUBLIC_FIREBASE_PROJECT_ID="$GCLOUD_PROJECT" NEXT_PUBLIC_FIREBASE_APP_ID=demo-collector
export NEXT_PUBLIC_USE_FIREBASE_EMULATORS=true COLLECTOR_AXE=1
export NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=demo-watershed-collector.appspot.com
export NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=000000000000
if [[ "${1:-}" != --browser ]]; then
  npm run build --prefix web
  exec ./node_modules/.bin/firebase emulators:exec --project "$GCLOUD_PROJECT" \
    --only firestore,auth,functions 'bash scripts/verify_collector.sh --browser'
fi
[[ "$FIRESTORE_EMULATOR_HOST" == '127.0.0.1:8080' && "$FIREBASE_AUTH_EMULATOR_HOST" == '127.0.0.1:9099' ]]
(
  cd web
  exec node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3100
) &
server_pid=$!
trap 'kill "$server_pid" 2>/dev/null || true; wait "$server_pid" 2>/dev/null || true' EXIT
for attempt in {1..60}; do
  kill -0 "$server_pid"
  if curl -fs -o /dev/null http://127.0.0.1:3100/collect; then
    kill -0 "$server_pid"
    node tests/collector/browser.cjs
    exit 0
  fi
  sleep 1
done
echo "Collector server unavailable on port 3100" >&2
exit 1
