#!/usr/bin/env bash
# Releases one web app from one reviewed commit on main, then proves visitors are getting it.
#   bash scripts/ops/release_app.sh <full commit> <web|public-dashboard>
# Needs the owner's approval for production and a signed-in Firebase CLI. Changes nothing else.
set -euo pipefail
SHA="${1:?full commit required}"; APP="${2:?web or public-dashboard}"
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
PROJECT=central-pa-watershed-dev
case "$APP" in
  web) BACKEND=qc-console-dev; SITE=https://review.watershedwatch.app ;;
  public-dashboard) BACKEND=public-dashboard-dev; SITE=https://watershedwatch.app ;;
  *) echo 'Choose web or public-dashboard.' >&2; exit 2 ;;
esac
git fetch -q origin main
test "$(git rev-parse "$SHA^{commit}")" = "$SHA"
git merge-base --is-ancestor "$SHA" origin/main
mkdir -p .firebase
STAGE="$(mktemp -d "$PWD/.firebase/release.XXXXXX")"
git archive --output="$STAGE/source.tar" "$SHA" .firebaserc .gitignore firebase.json "$APP"
mkdir "$STAGE/app"
tar -xf "$STAGE/source.tar" -C "$STAGE/app"
mkdir -p "$STAGE/app/$APP/public"
printf '{"app":"%s","commit":"%s"}\n' "$APP" "$SHA" > "$STAGE/app/$APP/public/release.json"
(cd "$STAGE/app" && "$OLDPWD/node_modules/.bin/firebase" deploy --non-interactive --only "apphosting:$BACKEND" --project "$PROJECT")
for _ in $(seq 1 30); do
  if curl -fsS --max-time 20 "$SITE/release.json" 2>/dev/null | grep -q "$SHA"; then echo "Live: $SITE serves $SHA"; exit 0; fi
  sleep 10
done
echo "The rollout finished, but $SITE does not state $SHA. Run node scripts/ops/live_state.mjs." >&2
exit 1
