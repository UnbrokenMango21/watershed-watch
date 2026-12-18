#!/usr/bin/env bash
# Backup and restore drill on the Firebase emulators only. Never touches a real project.
#
#   bash scripts/backup/drill.sh [work-dir]
#
# Session 1: fresh emulators, seed invented data, back up, bad edit, wipe.
# Session 2: new emulators started from the session 1 export, verify, then damage checks.
# Prints DRILL PASS or DRILL FAIL and leaves drill-results.json in the work dir.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PROJECT="${DRILL_PROJECT:-demo-watershed-backup}"
case "$PROJECT" in demo-*) ;; *) echo "Refusing project $PROJECT. Use a demo-* project." >&2; exit 2 ;; esac
WORK="${1:-$(mktemp -d "${TMPDIR:-/tmp}/watershed-backup-drill.XXXXXX")}"
mkdir -p "$WORK"
rm -f "$WORK/drill-results.json"
FIREBASE="$ROOT/node_modules/.bin/firebase"
cd "$ROOT"
export DRILL_PROJECT="$PROJECT"

# Free ports, so the drill never collides with other emulator runs on the same machine.
read -r P_FS P_WS P_AUTH P_HUB P_LOG < <(node -e '
const net = require("net");
const take = () => new Promise((ok) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); });
(async () => { const ps = []; while (ps.length < 5) { const p = await take(); if (!ps.includes(p)) ps.push(p); } console.log(ps.join(" ")); })();')
CONFIG="$WORK/firebase.drill.json"
cat > "$CONFIG" <<JSON
{
  "emulators": {
    "firestore": { "host": "127.0.0.1", "port": $P_FS, "websocketPort": $P_WS },
    "auth": { "host": "127.0.0.1", "port": $P_AUTH },
    "hub": { "host": "127.0.0.1", "port": $P_HUB },
    "logging": { "host": "127.0.0.1", "port": $P_LOG },
    "ui": { "enabled": false }
  }
}
JSON
echo "Emulator ports: firestore $P_FS, auth $P_AUTH, hub $P_HUB"

status=0
echo "== Session 1: seed, back up, bad edit, wipe ($WORK)"
"$FIREBASE" emulators:exec --config "$CONFIG" --project "$PROJECT" --only firestore,auth \
  "node scripts/backup/drill.mjs phase1 '$WORK'" || status=1

if [ -d "$WORK/emulator-export" ]; then
  echo "== Session 2: restore from the export into new emulators and verify"
  "$FIREBASE" emulators:exec --config "$CONFIG" --project "$PROJECT" --only firestore,auth --import "$WORK/emulator-export" \
    "node scripts/backup/drill.mjs phase2 '$WORK'" || status=1
else
  echo "No export was written, so restore could not be tested." >&2
  status=1
fi

node -e '
const fs = require("fs");
if (!fs.existsSync(process.argv[1])) { console.log("No drill results were written."); process.exit(1); }
const r = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
for (const s of r.steps) console.log(`${s.result}  ${s.phase}  ${s.name}`);
const failed = r.steps.filter((s) => s.result !== "PASS").length;
console.log(`${r.steps.length - failed} of ${r.steps.length} steps passed`);
process.exit(failed || r.steps.length < 16 ? 1 : 0);
' "$WORK/drill-results.json" || status=1

if [ "$status" -eq 0 ]; then echo "DRILL PASS"; else echo "DRILL FAIL"; fi
exit "$status"
