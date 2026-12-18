# Release runbook for the research workspace

For the owner, the lab and one engineer. Every step here changes production, so each one waits for a plain yes from the owner. Nothing in this file has been run. Read [HANDOFF](HANDOFF.md) and [the December 17 checkpoint](DECEMBER_17_RELEASE_CHECKPOINT.md) first.

Never write real UIDs, email addresses, names or account lists into Git, a pull request or a CI log. Keep them in the private operator notes. Placeholders below look like `<STAFF_A_UID>`.

Project: `central-pa-watershed-dev` (the alias `dev` in `.firebaserc`). Despite the name, it holds the live research data.

## Order

| Step | Action | Depends on |
| --- | --- | --- |
| 1 | B. DNS: remove the null MX record and test verification mail | Owner yes |
| 2 | A. Confirm the two lab staff accounts and give them lab access | B, if they sign in with email and password |
| 3 | C. Give every current lab member lab access | Must finish before D |
| 4 | E. Merge #94 into #93, then #93 into main | Green CI, deploy gate checked (see E) |
| 5 | D. Deploy the four functions, then the `qc-console-dev` backend | C and E |
| 6 | A, optional part. Make STAFF_A a supervisor | D |

## What each level opens

| Level | Stored as | Opens on review.watershedwatch.app |
| --- | --- | --- |
| Volunteer | `COLLECTOR` without `lab_access` | Sites, Messages, Help. Phone app as before |
| Lab member | `COLLECTOR` with `lab_access: true` and a verified email | Data (`/collect`) |
| Supervisor | `QC_REVIEWER` (claim and profile agree) | Data, Review, Calendar |
| Administrator | `ADMIN` (claim and profile agree) | Data, Review, Calendar, People |

The server decides the level (`profile/roles.mjs`, `accountLevel`). Hiding a link is not the control. `collectorWorkspace` refuses anyone below Lab member, and the review API refuses anyone below Supervisor. Nobody can raise their own level from the browser or the phone.

Test rule for every step: look, do not write. Open pages and lists. Do not create, edit, submit, approve or publish a visit in production to test a release.

---

## A. Confirm two lab staff accounts and give lab access

**Exact change.** Two staff members, STAFF_A and STAFF_B, become Lab members. Optionally, STAFF_A later becomes a Supervisor.

1. Each person signs in once at https://review.watershedwatch.app with their university address, verifies the email and saves the profile form. A profile must exist before a level can be set.
2. The owner confirms the address belongs to that person, out of band:
   - Ask the person, in person or by a phone number the lab already has (not a number from an email), to read their address aloud. Compare it character by character with the address shown for their account.
   - Ask them to say which sign-in they used (Google, Apple or email and password). It must match the sign-in method shown for the account.
   - Check that the account shows Verified. Lab access is refused for an unverified address.
   - Check that there is only one account for that person. Two accounts with similar addresses is a stop.
   - Do not trust a forwarded email or a chat message as proof.
3. Grant lab access.
   - **Before step D (today's site):** sign in as an administrator, open https://review.watershedwatch.app/admin/access, section **Shared lab access**, find the account and press **Grant lab access**. This calls `collectorWorkspace` with `action: 'membership'`, which checks for an active administrator and a verified address, sets `lab_access: true` and writes an `identityAudit` record `LAB_GRANTED`.
   - **After step D (new People page):** open **People** (`/admin/access`), find the account under **Accounts** and set its role to **Lab member**. This calls `managePeopleAccess` with `{ action: 'level', uid: <STAFF_A_UID>, level: 'LAB' }`. The server rechecks the administrator, the verified address and the active profile, then writes `lab_access` and an `identityAudit` record `LEVEL_CHANGED`.
   - If the person has not signed in yet, add their address under **Add someone by email** with role Lab member. It applies only after they verify that exact address, and only while the inviter is still an administrator. No email is sent by this step.
   - There is no script for this. Do not edit `users/<STAFF_A_UID>` by hand in the Firestore console; the audit record and the checks would be skipped.
4. Optional, after step D only: set STAFF_A's role to **Supervisor** on the People page. The server approves a reviewer request, sets the `QC_REVIEWER` claim and profile together and clears `lab_access` (Supervisors open Data through their role). Whether the lab wants a second reviewer is an open scientific decision.

**Who approves.** The owner, for each person. The supervisor grant also needs the lab director's agreement because it makes STAFF_A an independent reviewer.

**Impact.** STAFF_A and STAFF_B can read, edit and submit every private visit in the lab. A Supervisor can also approve or return visits, but never a visit they edited. Nobody else is affected.

**Verify.**
- Lab member (STAFF_A, STAFF_B): sign out and in, or wait a few seconds. **Data** appears. Open one visit without saving. **Review** and **People** do not appear, and typing `/review` or `/admin/access` shows a refusal.
- Supervisor (STAFF_A, if granted): **Data**, **Review** and **Calendar** appear. **People** does not.
- Administrator: the person shows the new level on the People page. The audit record exists in `identityAudit` (check in the console, do not copy it out).
- Volunteer: an unrelated volunteer account still sees no Data.

**Roll back.** Set the person back to **Volunteer** on the People page (after D) or press **Remove lab access** (before D). Their own visits stay theirs. A removed supervisor keeps no review rights.

**Question for the owner.** "Have you confirmed in person or by phone that the addresses on the STAFF_A and STAFF_B accounts are theirs, and should both get lab access now?" Separately: "Should STAFF_A also become a supervisor after the workspace release?"

---

## B. DNS for watershedwatch.app: delete only the null MX record

**Lookup from this session, 2026-12-18 04:25 UTC (December 17, 23:25 Eastern): BLOCKED.** `dig` is not installed here and the DNS-over-HTTPS host was refused by this session's network. No record values were seen, so nothing here confirms that the null MX is still published. Run these yourself before and after the change and keep the output in the private notes:

```sh
date -u
dig MX watershedwatch.app +short
dig TXT watershedwatch.app +short
dig TXT _dmarc.watershedwatch.app +short
dig NS watershedwatch.app +short
```

Without `dig`: `curl -s -H 'accept: application/dns-json' 'https://cloudflare-dns.com/dns-query?name=watershedwatch.app&type=MX'`.

Expected today, per HANDOFF: MX shows `0 .`.

**Why it matters, and when it does not.** A null MX (`0 .`, RFC 7505) says "this domain never receives mail". Many receiving servers, possibly including the one that handles psu.edu mail, may reject or junk mail whose sender domain publishes a null MX, because a reply or bounce could never be delivered (error 5.7.27 or similar). This only applies if Firebase sends verification mail **from** `watershedwatch.app`.

The sender is set in the Firebase console, not in this repository. The repo only shows the custom action page at `web/app/auth/action/page.tsx`. Check first:

1. Firebase console, project `central-pa-watershed-dev`, Authentication, Templates, Email address verification.
2. Read the **From** address and whether a custom domain is set.
   - If the sender is `noreply@watershedwatch.app` (or any address at that domain), the null MX is a likely cause. Continue.
   - If the sender is `noreply@central-pa-watershed-dev.firebaseapp.com`, the null MX does not affect sending. Do not change DNS for this reason. Look instead at the psu.edu quarantine and spam folder.
3. While there, confirm the SPF and DKIM records Firebase asked for when the custom domain was set up are present in the TXT lookup above, and note the DMARC policy.

**Exact change.** In the authoritative Cloudflare zone for `watershedwatch.app`, DNS, Records: delete the one MX record whose mail server is `.` with priority `0`. Do not add a new MX. Do not touch A, AAAA, CNAME, TXT (SPF, DKIM, DMARC, ownership), the apex, `www` or `review` records. Take a screenshot of the record list before and after and keep it private.

**Who approves.** The owner, as the domain holder.

**Impact.** The domain stops saying "no mail here". With no MX at all, other servers fall back to the A record for any reply, which is normal for a send-only domain. Nobody's sign-in or website changes. Mail to `@watershedwatch.app` still goes nowhere useful.

**Verify, each step on its own.** Use a test psu.edu inbox the owner controls. Write each result in the private notes as PASS or FAIL.

1. DNS: after the record's TTL, `dig MX watershedwatch.app +short` prints nothing. Check from two networks.
2. Account created: create a new account on https://review.watershedwatch.app with the test address. The account appears in Firebase Authentication, not verified.
3. Send accepted: on the verify screen press the button to send the email. The page shows no error. A send that was accepted is not a delivered email.
4. Mail arrives: the message reaches the psu.edu inbox (not quarantine) within 10 minutes. Note the sender address and check the message headers for `spf=pass`, `dkim=pass` and `dmarc=pass`.
5. Link works: the link opens the Watershed Watch action page and says the address is verified. The account now shows verified in Firebase.
6. Access granted: an administrator sets the test account to Lab member, then Volunteer again. Confirm Data appears, then disappears. Then delete the test account through the app's own account deletion, so no test identity stays in production.

If step 4 fails with the null MX gone, the cause is something else. Stop and bring the headers or bounce text to the engineer.

**Roll back.** Add back one MX record: name `@`, mail server `.`, priority `0`. Verification mail returns to how it is today.

**Question for the owner.** "The verification email sender in Firebase is `<SENDER_ADDRESS>`. May I delete only the null MX record (`0 .`) on watershedwatch.app and then run the six delivery checks with a test psu.edu address?"

---

## C. Give current lab members lab access before the deploy

**Why first.** Today `collectorWorkspace` lets a signed-in collector open their own visits on the web without lab access. The new `collectorWorkspace` refuses any account below Lab member with "The Collector is for lab members. Ask an administrator for lab access." Anyone who works in the lab and lacks `lab_access` loses the web Data page the moment step D deploys the function. Phones are not affected: they write visits through Firestore rules and call only `initializeMyAccount`.

Also, between the function deploy and the backend deploy, the old **Shared lab access** buttons stop working, because the new `collectorWorkspace` no longer has the `membership` action. So grant everything now.

**How to list who needs it, without putting names in Git.**
1. Sign in as an administrator and open https://review.watershedwatch.app/admin/access, section **Shared lab access**. It lists every `COLLECTOR` and `QC_REVIEWER` profile. A button reading **Grant lab access** means the account lacks it.
2. Compare that list with the lab roster the owner keeps privately. Mark who is lab staff and who is a volunteer. Do this on paper or in the private notes only.
3. Optional count check in the Firestore console (read only): collection `users`, filter `role == COLLECTOR`, then count rows where `lab_access` is not `true`.
4. Run the read-only reviewer preflight. It prints no names, emails or UIDs:

   ```sh
   node scripts/verify_reviewer_access.mjs
   ```

   It must exit 0. Supervisors (`QC_REVIEWER`) do not need `lab_access` after the release, but only if their claim, profile and access version agree. A mismatch makes them count as volunteers.

**Exact change.** For each confirmed lab person who shows **Grant lab access**, press it and confirm. Same check as in A: their address must be verified and must be theirs. Volunteers who are not lab staff stay as they are.

**Who approves.** The owner, for the list as a whole. Each name is checked against the private roster.

**Impact.** Each granted person can read and edit every private visit in the lab. Volunteers who only use the phone are unaffected. Any volunteer who used the web Collector for their own visits will lose that after D, by design; tell them to use the phone app.

**Verify.**
- Lab member: each granted person still opens **Collector** now, and after D opens **Data**.
- Administrator: every lab name on the private roster shows **Remove lab access** (meaning granted). No volunteer was granted by mistake.
- Supervisor: preflight exited 0.
- Volunteer: nothing changes today.

**Roll back.** Press **Remove lab access** for anyone granted by mistake, before D. After D, set them to Volunteer on People.

**Question for the owner.** "I compared the Shared lab access list with your private lab roster. May I grant lab access to the `<N>` people marked as lab staff, and leave everyone else as a volunteer?"

---

## D. Deploy the workspace: four functions, then the backend

**Pre-checks.** Stop if any fails.

1. E is done: #93 is merged and `main` contains the reviewed SHA. Set `RELEASE_SHA` to the full merge commit on `main`.
2. C is done and the preflight exits 0.
3. The deploy-web workflow did not deploy on the merge (see E). Check https://github.com/UnbrokenMango21/watershed-watch/actions/workflows/deploy-web.yml: the run for the merge shows **skipped**.
4. App Hosting automatic rollouts: in the Firebase console, App Hosting, `qc-console-dev`, Settings, Deployment, note the live branch and whether automatic rollouts are on. If it follows `main` with automatic rollouts, the merge already deployed the new web app; skip to verification and deploy the functions at once.
5. Record what is live now, in the private notes: in App Hosting, `qc-console-dev`, Rollouts, the current build ID and commit. Run `firebase functions:list --project central-pa-watershed-dev` and note the four functions and `publishApprovedObservation`.
6. Use the approved private release environment, with the same publisher parameters as the current deployment. `functions/index.mjs` only registers `publishApprovedObservation` when `ENABLE_ARCGIS_PUBLICATION_FUNCTION=true` and `ARCGIS_PUBLICATION_FEATURE_SERVICE_URL` are set at deploy time. Naming only the four functions means the publisher is neither changed nor deleted, but the CLI may still need to read its secrets.
7. Clean checkout of exactly `RELEASE_SHA`, then:

   ```sh
   bash scripts/dev.sh doctor
   npm ci
   npm run test:contracts
   npm run test:publication
   git status --short   # must print nothing
   ```

**Exact change, step 1: functions.**

```sh
FB="$PWD/node_modules/.bin/firebase"
"$FB" deploy --project central-pa-watershed-dev \
  --only functions:validation:collectorWorkspace,functions:validation:initializeMyAccount,functions:validation:managePeopleAccess,functions:validation:importWorkbook
```

Do not add `--force`. Do not use `--only functions` or `--only functions:validation`; that would redeploy every function and could remove the publisher. If the CLI asks to delete any function, answer No and stop. `managePeopleAccess` is new; the other three are updates.

**Exact change, step 2: backend.** Right after step 1, because the old People page cannot change access in between. Use the archive method in [RUNBOOK, App Hosting](RUNBOOK.md#app-hosting) with `APP_DIR=web` and `BACKEND=qc-console-dev`, which ends in:

```sh
(cd "$STAGE/app" && "$FB" deploy --only apphosting:qc-console-dev --project central-pa-watershed-dev)
```

If the backend is connected to GitHub, this is the alternative:

```sh
firebase apphosting:rollouts:create qc-console-dev --project central-pa-watershed-dev --git-commit "$RELEASE_SHA"
```

Never deploy `--only apphosting` without a backend name; that also rebuilds the public dashboard.

**Who approves.** The owner, once for both steps, after pre-checks pass.

**Impact.** Every web user of review.watershedwatch.app. Lab members get the new Data spreadsheet. Volunteers lose the web Collector. Administrators get the new People page. The public website, the dashboard, the phone apps, the publisher and all stored visits are untouched.

**Verify, with one real account per level, without saving anything.**
- Volunteer: web shows Sites, Messages and Help only. Typing `/collect` shows a refusal that asks for lab access. The phone app signs in and lists the person's own visits.
- Lab member: **Data** opens and lists lab visits. Open one, change nothing, close it. **Review** and **People** are absent and refused by direct URL.
- Supervisor: **Data**, **Review** and **Calendar** open. The review queue loads. **People** is refused.
- Administrator: all of the above, plus **People** lists accounts with their levels. Change nothing unless step A or C needs it.
- Live role change: an administrator moves a test account from Volunteer to Lab member and back; Data appears and disappears without a new sign-in.
- Run `node scripts/ops/public_monitor.mjs` and confirm the public site is unchanged.
- In Cloud Logging, filter the four functions for errors for 30 minutes.

**Roll back.** Do both, together, if access or data integrity looks wrong:
1. App Hosting, `qc-console-dev`, Rollouts: roll back to the build recorded in pre-check 5 (or `firebase apphosting:rollouts:create qc-console-dev --project central-pa-watershed-dev --git-commit <PREVIOUS_SHA>` if connected to GitHub).
2. Check out `<PREVIOUS_SHA>` and deploy `collectorWorkspace`, `initializeMyAccount` and `importWorkbook` with the same `--only` command. `managePeopleAccess` can stay; nothing old calls it. Lab access grants stay as they are and are harmless.
Do not revert or delete any visit, revision, review decision or audit record.

**Question for the owner.** "Pre-checks passed. May I deploy the four workspace functions and then the `qc-console-dev` backend from commit `<RELEASE_SHA>` now, leaving the publisher and public site as they are?"

### Does merging #93 to main deploy anything by itself?

Through `deploy-web.yml`: **not today, but it would if the two repository variables were set.**

- It runs on every push to `main` that touches `web/**`, `profile/**`, `functions/**`, `workbook/**`, `public-dashboard/**`, `firebase.json` or the workflow. #93 touches several of these, so the merge starts the workflow.
- Both jobs are skipped unless `GCP_WORKLOAD_IDENTITY_PROVIDER` and `GCP_DEPLOY_SERVICE_ACCOUNT` exist. The last five runs on `main` (December 15 and 16) were all **skipped**, so they did not exist then. This session cannot read repository variables, so check Settings, Secrets and variables, Actions, Variables before merging.
- If they exist, the merge would run checks and then `firebase deploy --only apphosting,functions:validation:importWorkbook,functions:validation:decideSiteCoordinates,functions:validation:lookupSiteGeography`. That rebuilds **both** backends (`qc-console-dev` and `public-dashboard-dev`) and three functions, but **not** `collectorWorkspace`, `initializeMyAccount` or `managePeopleAccess`. The result would be the new web app talking to old functions: the People page would fail, lab access could not be changed, and the public dashboard would be rebuilt without review. It would also skip step C.
- Separately, if either App Hosting backend follows `main` with automatic rollouts (pre-check 4), the merge deploys that backend no matter what the workflow does.

**Recommendation.** Before merging, confirm both variables are absent and that neither backend auto-deploys from `main`. If either is not true, the owner first removes a variable or turns off automatic rollouts, or merges only at the moment step D will run anyway, with C already done. Fixing the workflow's target list to match HANDOFF is a separate reviewed change.

---

## E. Merge order: #94 into #93, then #93 into main

**State on 2026-12-18 04:25 UTC.** #93 (`claude/research-workspace` into `main`) is an open draft; every check on head `f93d2fd` passed. #94 (`chatgpt/workspace-release-hardening` into `claude/research-workspace`) is an open draft; on head `50b2a4a` ArcGIS Publication CI passed and PA Watershed Watch CI was still queued. CodeQL does not run on #94 because its base is not `main`.

**Exact change.**
1. Wait until every check on #94's latest head is green: PA Watershed Watch CI (backend contracts and security rules, QC reviewer web app, collector and independent review in Chrome, repository hygiene, iOS native) and ArcGIS Publication CI.
2. Read the #94 diff once more. Mark it ready for review, then merge #94 into `claude/research-workspace`. Use a merge commit, not a squash, so the independent review history stays readable.
3. #93 now contains #94. Wait for every check on #93's new head to be green, including CodeQL (JavaScript/TypeScript, Python, Swift, Java/Kotlin, Actions), both Xcode jobs, the Chrome journey, contracts, publication and hygiene. A pass on an older head does not count.
4. Do the deploy gate checks in D ("Does merging #93 to main deploy anything by itself?").
5. Mark #93 ready and merge it into `main`. Record the merge SHA as `RELEASE_SHA`.
6. Do not merge #95, #96 or #97 as part of this release.

**Who approves.** The owner merges. A merge is not a deploy and not scientific approval.

**Impact.** None on production while the deploy gate holds. `main` moves forward; anyone building from `main` gets the new workspace.

**Verify.**
- After step 2, #93's head SHA equals the merge commit and its checks rerun.
- After step 5, `git log origin/main -1` shows the merge, the deploy-web run for it shows **skipped**, and the live web app is unchanged (Volunteer, Lab member, Supervisor and Administrator see what they saw yesterday).

**Roll back.** Before D, revert the merge on `main` with a new commit (`git revert -m 1 <RELEASE_SHA>`) through a pull request. Never force-push `main`.

**Question for the owner.** "All checks are green on #94 and then on #93 at `<HEAD_SHA>`, and the deploy workflow is confirmed switched off. May I merge #94 into #93 and then #93 into main?"
