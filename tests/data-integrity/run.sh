#!/usr/bin/env bash
# Independent data-integrity review suite, also run in CI as `npm run test:data-integrity`.
# It lives outside tests/review so it loads the root firebase-admin, the same copy the code under test uses.
# Pure tests run anywhere; the emulator file needs a demo-* project.
set -u
cd "$(dirname "$0")/../.."
node --test tests/data-integrity/sheet_rules.test.mjs tests/data-integrity/workbook_rules.test.mjs
node --import ./tests/data-integrity/harness/register.mjs --test tests/data-integrity/use_sheet_race.test.mjs
./node_modules/.bin/firebase emulators:exec --project demo-watershed-collector --only firestore,auth \
  "node --test tests/data-integrity/emulator_data.test.mjs"
