Round-2 independent review tests (not wired into CI). Run inside the emulators with a demo project:

    firebase emulators:exec --project demo-watershed-collector --only firestore "node --test tests/review-round2/*.test.mjs"

Tests whose names start with FINDING pass while the gap exists; account_deletion.test.mjs fails until the redaction gaps are fixed.
