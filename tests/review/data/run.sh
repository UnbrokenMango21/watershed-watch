#!/usr/bin/env bash
# Independent data-integrity review suite, also run in CI as `npm run test:review-data`.
# Pure tests run anywhere; the emulator file needs a demo-* project.
set -u
cd "$(dirname "$0")/../../.."
node --test tests/review/data/sheet_rules.test.mjs tests/review/data/workbook_rules.test.mjs
node --import ./tests/review/data/harness/register.mjs --test tests/review/data/use_sheet_race.test.mjs
./node_modules/.bin/firebase emulators:exec --project demo-watershed-collector --only firestore,auth \
  "node --test tests/review/data/emulator_data.test.mjs"
