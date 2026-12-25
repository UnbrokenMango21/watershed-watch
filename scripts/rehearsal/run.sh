#!/usr/bin/env bash
# Journey rehearsal on local emulators only (steps 2 to 7 of docs/REHEARSAL.md).
# Usage: bash scripts/rehearsal/run.sh [--with-web]
#   --with-web  build web/ and send review decisions through the real Next.js review route.
# Without it, review decisions use the same domain module and access check in-process.
# Requires Node 24, Java 21 and npm ci in the root (and in web/ for --with-web).
# Never uses production: a demo- project, loopback emulators, no credentials, a stub ArcGIS client.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
PROJECT=demo-watershed-rehearsal
export GCLOUD_PROJECT=$PROJECT GOOGLE_CLOUD_PROJECT=$PROJECT
unset GOOGLE_APPLICATION_CREDENTIALS FIREBASE_TOKEN ARCGIS_OAUTH_CLIENT_ID ARCGIS_OAUTH_CLIENT_SECRET \
  ARCGIS_PUBLICATION_FEATURE_SERVICE_URL ENABLE_ARCGIS_PUBLICATION_FUNCTION
export REHEARSAL_OUT="${REHEARSAL_OUT:-${TMPDIR:-/tmp}/watershed-rehearsal}"

if [[ "${1:-}" != --inside ]]; then
  with_web="${1:-}"
  if [[ "$with_web" == --with-web && ! -f web/.next/BUILD_ID ]]; then
    NEXT_PUBLIC_FIREBASE_API_KEY=demo-only-key NEXT_PUBLIC_FIREBASE_PROJECT_ID=$PROJECT \
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=$PROJECT.firebaseapp.com NEXT_PUBLIC_FIREBASE_APP_ID=demo-rehearsal \
    NEXT_PUBLIC_USE_FIREBASE_EMULATORS=true npm run build --prefix web
  fi
  rm -rf "$REHEARSAL_OUT"
  # Everything below talks only to loopback emulators. Drop outbound proxy settings so no request can
  # leave the machine (some firebase-tools versions also send loopback calls through an HTTPS proxy).
  unset HTTPS_PROXY https_proxy HTTP_PROXY http_proxy GLOBAL_AGENT_HTTPS_PROXY GLOBAL_AGENT_HTTP_PROXY \
    npm_config_https_proxy npm_config_proxy YARN_HTTPS_PROXY
  exec ./node_modules/.bin/firebase emulators:exec --project "$PROJECT" --only auth,firestore,functions,storage \
    "bash scripts/rehearsal/run.sh --inside $with_web"
fi

[[ "$GCLOUD_PROJECT" == demo-* ]]
[[ "$FIRESTORE_EMULATOR_HOST" =~ ^(127\.0\.0\.1|localhost):[0-9]+$ ]]
[[ "$FIREBASE_AUTH_EMULATOR_HOST" =~ ^(127\.0\.0\.1|localhost):[0-9]+$ ]]
[[ "$FIREBASE_STORAGE_EMULATOR_HOST" =~ ^(127\.0\.0\.1|localhost):[0-9]+$ ]]

server_pid=''
# An `if` (not `[[ ]] &&`) so that an empty server_pid does not turn the script's exit status into 1.
cleanup() { if [[ -n "$server_pid" ]]; then kill "$server_pid" 2>/dev/null || true; wait "$server_pid" 2>/dev/null || true; fi; }
trap cleanup EXIT
if [[ "${2:-}" == --with-web ]]; then
  (cd web && exec node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3107) > "${TMPDIR:-/tmp}/rehearsal-web.log" 2>&1 &
  server_pid=$!
  for _ in {1..60}; do
    curl -fs -o /dev/null http://127.0.0.1:3107/collect && break
    sleep 1
  done
  export REHEARSAL_REVIEW_URL=http://127.0.0.1:3107
fi

status=0
node scripts/rehearsal/journey.mjs || status=1
node --experimental-strip-types --no-warnings scripts/rehearsal/dashboard.mjs || status=1
node scripts/rehearsal/report.mjs || true
exit $status
